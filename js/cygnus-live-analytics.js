const SVG = 'http://www.w3.org/2000/svg';
const TIERS = ['T0', 'T1', 'T2', 'T3', 'closed', 'incomplete'];
const FINDINGS = ['T1', 'T2', 'T3'];
const LANE_ORDER = ['sweep', 't1_recovery', 't2_triage'];
const LANE_BADGES = { sweep: 'SWEEP', t1_recovery: 'R1', t2_triage: 'T2→T3' };
const LANE_LABELS = {
  cloud: 'Sweep (Cloud)', colab: 'Sweep (Colab)', t1_recovery: 'T1 Recovery', t2_triage: 'T2→T3 Triage',
};
const OUTCOMES = {
  t1_recovery: { T0: 't1_to_t0', T2: 't1_to_t2', T3: 't1_to_t3', closed: 't1_to_closed' },
  t2_triage: { T3: 't2_to_t3', closed: 't2_to_closed', T2: 't2_held' },
};
const SOURCES = { t1_recovery: 'T1', t2_triage: 'T2' };
const TIER_COLORS = {
  T0: '#a7b5bf', T1: '#4ee6b0', T2: '#e8a23b', T3: '#3cc8e8', closed: '#e85d5d', incomplete: '#8395a8',
};
const cycleOrder = new Intl.Collator('en', { numeric: true });
const countFormat = new Intl.NumberFormat('en');
const percentFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
const hour = 3_600_000;
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const count = value => Number.isSafeInteger(value) && value > 0 ? value : 0;
const countsFor = values => Object.fromEntries(TIERS.map(tier => [tier, count(values?.[tier])]));
const sum = values => values.reduce((total, value) => total + value, 0);
const screened = values => sum(TIERS.slice(0, -1).map(tier => values[tier]));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const percent = (value, total) => total ? 100 * value / total : 0;
const share = (value, total) => `${percentFormat.format(percent(value, total))}%`;
const tierColor = tier => `var(--cl-${tier === 'incomplete' ? 'inc' : tier.toLowerCase()}, ${TIER_COLORS[tier]})`;

function laneFor(cycle, hint) {
  if (LANE_ORDER.includes(hint)) return hint;
  if (cycle.startsWith('t1-recovery-')) return 't1_recovery';
  if (cycle.startsWith('t2-triage-')) return 't2_triage';
  return 'sweep';
}

function hostFor(batch, cycle) {
  const host = String(batch.hostKind ?? batch.host_kind ?? batch.shard ?? batch.host ?? '').toLowerCase();
  if (host.includes('colab')) return 'colab';
  if (host.includes('cloud') || host === 'gcp') return 'cloud';
  return Number(/-b(\d+)$/.exec(cycle)?.[1]) >= 100 ? 'colab' : 'cloud';
}

function normalizeBatches(batches) {
  const unique = new Map();
  for (const batch of batches ?? []) {
    if (typeof batch?.cycle !== 'string' || !batch.cycle) continue;
    const cycle = batch.cycle;
    const run = typeof batch.run === 'string' ? batch.run : '';
    const timestamp = batch.finished_utc ?? batch.finishedUtc ?? batch.utc;
    const utc = typeof timestamp === 'string' ? timestamp : null;
    const ms = finite(batch.ms ?? batch.finishedMs, typeof utc === 'string' ? Date.parse(utc) : NaN);
    const elapsed_s = Math.max(0, finite(batch.elapsed_s ?? batch.elapsedS));
    const laneKind = laneFor(cycle, batch.laneKind ?? batch.lane_kind);
    const key = JSON.stringify([run, cycle]);
    const previous = unique.get(key);
    if (previous && (Number.isFinite(previous.ms) && (!Number.isFinite(ms) || previous.ms > ms))) continue;
    unique.set(key, { cycle, run, utc, ms, elapsed_s, laneKind, hostKind: hostFor(batch, cycle), counts: countsFor(batch.counts) });
  }
  return [...unique.values()].sort((a, b) => finite(a.ms, Infinity) - finite(b.ms, Infinity) ||
    LANE_ORDER.indexOf(a.laneKind) - LANE_ORDER.indexOf(b.laneKind) ||
    cycleOrder.compare(a.cycle, b.cycle) || a.cycle.localeCompare(b.cycle, 'en') || a.run.localeCompare(b.run, 'en'));
}

// A window selects completion times relative to the latest batch in the supplied history.
// Lane filters choose visible batches while their cumulative balances retain every prior transfer.
export function buildTierSeries(batches, { window = 'all', laneFilter = 'all' } = {}) {
  const rows = normalizeBatches(batches).filter(row => Number.isFinite(row.ms));
  const end = rows.at(-1)?.ms;
  const duration = { '24h': 24 * hour, '7d': 168 * hour }[String(window).toLowerCase()] ?? Infinity;
  const cumulative = countsFor();
  return rows.flatMap((row, index) => {
    const { cycle, run, utc, ms, elapsed_s, laneKind, hostKind, counts } = row;
    const source = SOURCES[laneKind];
    if (source) {
      for (const tier of Object.keys(OUTCOMES[laneKind])) {
        if (tier === source) continue;
        const moved = Math.min(cumulative[source], counts[tier]);
        cumulative[source] -= moved;
        cumulative[tier] += moved;
      }
    } else {
      for (const tier of TIERS) cumulative[tier] += counts[tier];
    }
    if (ms < end - duration || (laneFilter !== 'all' && laneFilter !== laneKind)) return [];
    const findings = sum(FINDINGS.map(tier => counts[tier]));
    return [{
      index, cycle, run, laneKind, hostKind, utc, ms, elapsed_s, counts,
      cumulative: { ...cumulative, total: screened(cumulative) },
      deltaTotal: source ? 0 : screened(counts),
      findingsRateHr: elapsed_s ? findings * 3600 / elapsed_s : null,
    }];
  });
}

function targetGroups(targets, batchOrder) {
  const groups = new Map();
  const slugs = new Map();
  for (const row of targets ?? []) {
    if (!row?.slug || !row.tic) continue;
    if (!slugs.has(row.slug)) slugs.set(row.slug, new Set());
    slugs.get(row.slug).add(String(row.tic));
  }
  for (const row of targets ?? []) {
    if (!row || !TIERS.includes(row.tier)) continue;
    const matches = slugs.get(row.slug);
    const tic = row.tic || (matches?.size === 1 ? [...matches][0] : null);
    const id = tic ? `tic:${tic}` : row.slug ? `slug:${row.slug}` : Symbol();
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(row);
  }
  const order = (a, b) => {
    const timeA = finite(Date.parse(a.utc), batchOrder.get(a.batch)?.ms);
    const timeB = finite(Date.parse(b.utc), batchOrder.get(b.batch)?.ms);
    return (Number.isFinite(timeA) && Number.isFinite(timeB) ? timeA - timeB : 0) ||
      LANE_ORDER.indexOf(laneFor(a.batch ?? '', a.lane_kind)) - LANE_ORDER.indexOf(laneFor(b.batch ?? '', b.lane_kind)) ||
      cycleOrder.compare(a.batch ?? '', b.batch ?? '');
  };
  return [...groups.values()].map(rows => rows.sort(order));
}

function namedEvidence(targets, rows) {
  const order = new Map(rows.map(row => [row.cycle, row]));
  const initial = countsFor();
  const covered = new Map();
  const moves = {};
  let recoveredThenTriaged = 0;
  for (const history of targetGroups(targets, order)) {
    const latest = {};
    const seen = new Map();
    const cover = (batch, tier) => seen.set(JSON.stringify([batch, tier]), { batch, tier });
    const consider = (batch, from, to, utc, hint) => {
      const lane = laneFor(batch ?? '', hint ?? order.get(batch)?.laneKind);
      if (from !== SOURCES[lane] || !OUTCOMES[lane]?.[to]) return;
      cover(batch, to);
      const time = finite(Date.parse(utc), order.get(batch)?.ms);
      const prev = latest[lane];
      if (prev && Number.isFinite(prev.time) && Number.isFinite(time) && time < prev.time) return;
      if (prev && !(Number.isFinite(prev.time) && Number.isFinite(time)) && cycleOrder.compare(batch ?? '', prev.batch ?? '') < 0) return;
      latest[lane] = { to, time, batch };
    };
    for (const row of history) {
      const lane = laneFor(row.batch ?? '', row.lane_kind ?? order.get(row.batch)?.laneKind);
      cover(row.batch, row.tier);
      const transitions = row.transitions ?? [];
      for (const step of transitions) consider(step.batch, step.from_tier, step.to_tier, step.utc);
      if (!transitions.some(step => step.batch === row.batch && step.to_tier === row.tier)) {
        consider(row.batch, row.prior_tier ?? SOURCES[lane], row.tier, row.utc, lane);
      }
    }
    for (const { batch, tier } of seen.values()) {
      if (!covered.has(batch)) covered.set(batch, countsFor());
      covered.get(batch)[tier] += 1;
    }
    const first = history[0];
    const lane = laneFor(first.batch ?? '', first.lane_kind ?? order.get(first.batch)?.laneKind);
    const along = first.transitions?.find(step => TIERS.includes(step.from_tier));
    const origin = lane === 'sweep' ? first.tier : along?.from_tier ?? first.prior_tier ?? SOURCES[lane];
    if (TIERS.includes(origin)) initial[origin] += 1;
    for (const [lane, { to }] of Object.entries(latest)) {
      const key = OUTCOMES[lane][to];
      moves[key] = (moves[key] ?? 0) + 1;
    }
    if (latest.t1_recovery?.to === 'T2' && latest.t2_triage) recoveredThenTriaged += 1;
  }
  return { initial, covered, moves, recoveredThenTriaged };
}

function snapshotCounts(snapshot) {
  for (const totals of [snapshot.totals?.tiers, snapshot.totals?.tierTotals, snapshot.totals, snapshot.tierTotals]) {
    if (totals && TIERS.some(tier => Object.hasOwn(totals, tier))) return countsFor(totals);
  }
  return null;
}

function flowBalances(snapshot) {
  const batches = normalizeBatches(snapshot.batches);
  const evidence = namedEvidence(snapshot.rawTargets?.length ? snapshot.rawTargets : snapshot.targets, batches);
  const initial = countsFor();
  const moves = { ...evidence.moves };
  for (const { cycle, counts, laneKind } of batches) {
    if (laneKind === 'sweep') {
      for (const tier of TIERS) initial[tier] += counts[tier];
    } else {
      for (const [tier, key] of Object.entries(OUTCOMES[laneKind])) {
        moves[key] = (moves[key] ?? 0) + Math.max(0, counts[tier] - (evidence.covered.get(cycle)?.[tier] ?? 0));
      }
    }
  }
  for (const tier of TIERS) initial[tier] = Math.max(initial[tier], evidence.initial[tier]);
  const requested = lane => Object.fromEntries(Object.entries(OUTCOMES[lane]).map(([tier, key]) =>
    [tier, count(snapshot.tierFlows?.[key] ?? moves[key])]));
  const recovery = requested('t1_recovery');
  const triage = requested('t2_triage');
  const totals = snapshotCounts(snapshot);

  if (totals) {
    // Reverse the observed transfers against the authoritative balances. A partial batch
    // history can omit the original sweep. Cap outcomes that exceed the supplied balances.
    triage.T3 = Math.min(triage.T3, totals.T3);
    triage.closed = Math.min(triage.closed, totals.closed);
    triage.T2 = Math.min(triage.T2, totals.T2);
    recovery.T0 = Math.min(recovery.T0, totals.T0);
    recovery.T2 = Math.min(recovery.T2, totals.T2 + triage.T3 + triage.closed);
    recovery.T3 = Math.min(recovery.T3, totals.T3 - triage.T3);
    recovery.closed = Math.min(recovery.closed, totals.closed - triage.closed);
    Object.assign(initial, totals, {
      T0: totals.T0 - recovery.T0,
      T1: totals.T1 + sum(Object.values(recovery)),
      T2: totals.T2 + triage.T3 + triage.closed - recovery.T2,
      T3: totals.T3 - triage.T3 - recovery.T3,
      closed: totals.closed - triage.closed - recovery.closed,
    });
  } else {
    // The aggregate alone describes a minimum population where a sweep is absent.
    if (!batches.some(row => row.laneKind === 'sweep') && snapshot.tierFlows) {
      initial.T1 = Math.max(initial.T1, sum(Object.values(recovery)));
      initial.T2 = Math.max(initial.T2, sum(Object.values(triage)) - recovery.T2);
    }
    let budget = initial.T1;
    for (const tier of Object.keys(recovery)) {
      recovery[tier] = Math.min(budget, recovery[tier]);
      budget -= recovery[tier];
    }
    budget = initial.T2 + recovery.T2;
    for (const tier of Object.keys(triage)) {
      triage[tier] = Math.min(budget, triage[tier]);
      budget -= triage[tier];
    }
  }
  return { initial, recovery, triage, recoveredThenTriaged: evidence.recoveredThenTriaged };
}

// Node counts are conserved at every step. The root includes incomplete attempts,
// while screened is the count of completed targets used in the tier breakdown.
export function buildTierFlows(snapshot = {}) {
  const { initial, recovery, triage, recoveredThenTriaged } = flowBalances(snapshot);
  const recorded = sum(Object.values(initial));
  const recovered = sum(Object.values(recovery));
  const triaged = sum(Object.values(triage));
  const fromRecovery = clamp(recoveredThenTriaged, Math.max(0, triaged - initial.T2), Math.min(recovery.T2, triaged));
  const fromSweep = triaged - fromRecovery;
  const nodes = [];
  const links = [];
  const node = (id, label, stage, value, tier = null) => {
    nodes.push({ id, label, stage, count: value, tier, percent: percent(value, recorded) });
  };
  const link = (source, target, value) => {
    if (value > 0) links.push({ source, target, count: value, percent: percent(value, recorded) });
  };

  node('screened', 'Screened', 0, recorded);
  for (const tier of TIERS) {
    node(tier, tier, 1, initial[tier], tier);
    link('screened', tier, initial[tier]);
  }
  node('r1_recovery', 'R1 Recovery', 2, recovered, 'T1');
  node('t2_triage', 'T2→T3 Triage', 2, triaged, 'T2');
  link('T1', 'r1_recovery', recovered);
  link('T2', 't2_triage', fromSweep);
  link('r1_recovery', 't2_triage', fromRecovery);

  for (const tier of TIERS) {
    const direct = initial[tier] - ({ T1: recovered, T2: fromSweep }[tier] ?? 0);
    const fromR1 = tier === 'T2' ? recovery.T2 - fromRecovery : (recovery[tier] ?? 0);
    const fromTriage = tier === 'T2' ? 0 : (triage[tier] ?? 0);
    const id = `final_${tier}`;
    node(id, tier, 3, direct + fromR1 + fromTriage, tier);
    link(tier, id, direct);
    link('r1_recovery', id, fromR1);
    link('t2_triage', id, fromTriage);
  }
  node('held', 'T2 Held', 3, triage.T2, 'T2');
  link('t2_triage', 'held', triage.T2);
  return { nodes, links, screened: screened(initial), recorded };
}

const DISPOSITION_LABELS = {
  known_toi: 'Known TOI', ephemeris_drift: 'Ephemeris drift', secondary_eb: 'Secondary eclipse / EB',
  gap_artifact: 'Orbit-gap artifact', variability: 'Stellar variability', scattered_light: 'Scattered light',
  prf_blend: 'PRF blend', promoted_t3: 'Promoted to T3', archival_ceiling: 'Archival ceiling',
};

function dispositionKey(value) {
  const key = typeof value === 'string' ? value.toLowerCase().trim().replace(/[\s-]+/g, '_') : '';
  const aliases = {
    closed_known_toi: 'known_toi', known_candidate: 'known_toi', closed_ephemeris_drift: 'ephemeris_drift',
    drifted_ephemeris: 'ephemeris_drift', secondary_eclipse: 'secondary_eb', closed_secondary_eb: 'secondary_eb',
    orbit_gap: 'gap_artifact', closed_gap_artifact: 'gap_artifact', closed_variability: 'variability',
    pulsation: 'variability', closed_scattered_light: 'scattered_light', closed_prf_blend: 'prf_blend',
    promoted: 'promoted_t3',
  };
  return Object.hasOwn(aliases, key) ? aliases[key] : key;
}

export function buildBreakdownBars(snapshot = {}) {
  const batches = normalizeBatches(snapshot.batches);
  const flow = buildTierFlows(snapshot);
  const totals = snapshotCounts(snapshot) ?? Object.fromEntries(TIERS.map(tier => {
    const terminal = flow.nodes.find(node => node.id === `final_${tier}`).count;
    const held = tier === 'T2' ? flow.nodes.find(node => node.id === 'held').count : 0;
    return [tier, terminal + held];
  }));
  const total = screened(totals);
  const tiers = TIERS.map(tier => ({ id: tier, label: tier, count: totals[tier], percent: percent(totals[tier], total) }));
  const labels = new Map();
  for (const history of targetGroups(snapshot.targets, new Map(batches.map(row => [row.cycle, row])))) {
    const target = history.at(-1);
    const key = dispositionKey(target.disposition ?? target.transitions?.at(-1)?.disposition);
    if (key) labels.set(key, (labels.get(key) ?? 0) + 1);
  }
  const reported = new Map();
  for (const [value, amount] of Object.entries(snapshot.tierFlows?.dispositions ?? {})) {
    const key = dispositionKey(value);
    if (key && count(amount)) reported.set(key, (reported.get(key) ?? 0) + amount);
  }
  for (const [key, amount] of reported) labels.set(key, Math.max(amount, labels.get(key) ?? 0));
  const dispositions = [...labels].sort(([a, ac], [b, bc]) => bc - ac || a.localeCompare(b, 'en'))
    .map(([id, value]) => ({
      id, label: Object.hasOwn(DISPOSITION_LABELS, id) ? DISPOSITION_LABELS[id] : id.replaceAll('_', ' '), count: value,
    }));

  const lanes = Object.entries(LANE_LABELS).map(([id, label]) => ({ id, label, batches: 0, targets: 0, elapsed_s: 0 }));
  const byLane = new Map(lanes.map(lane => [lane.id, lane]));
  for (const row of batches) {
    const lane = byLane.get(row.laneKind === 'sweep' ? row.hostKind : row.laneKind);
    lane.batches += 1;
    lane.targets += screened(row.counts);
    lane.elapsed_s += row.elapsed_s;
  }
  return { tiers, dispositions, lanes: lanes.map(lane => ({
    ...lane, targetsPerHr: lane.elapsed_s ? lane.targets * 3600 / lane.elapsed_s : null,
  })) };
}

export function computeZoomRange(totalPoints, startFrac, endFrac, {
  wheelDelta, anchorFrac = 0.5, panDeltaFrac = 0, minWindow = 3,
} = {}) {
  const size = Math.floor(finite(totalPoints));
  const minimum = Math.max(1, Math.ceil(finite(minWindow, 3)));
  if (size <= minimum) return { startFrac: 0, endFrac: 1 };
  const minWidth = minimum / size;
  let start = clamp(finite(startFrac), 0, 1);
  let end = clamp(finite(endFrac, 1), 0, 1);
  if (start > end) [start, end] = [end, start];
  if (end - start >= minWidth && !finite(wheelDelta) && !finite(panDeltaFrac)) return { startFrac: start, endFrac: end };

  const anchor = clamp(finite(anchorFrac, 0.5), 0, 1);
  const width = clamp(Math.max(end - start, minWidth) * Math.exp(clamp(finite(wheelDelta) * .002, -50, 50)), minWidth, 1);
  start = clamp(start + (end - start - width) * anchor + finite(panDeltaFrac), 0, 1 - width);
  return { startFrac: start, endFrac: Math.min(1, start + width) };
}

function add(parent, tag, className, text) {
  const el = parent.ownerDocument.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  parent.append(el);
  return el;
}

function svgAdd(parent, tag, attrs, text) {
  const el = parent.ownerDocument.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  if (text) el.textContent = text;
  parent.append(el);
  return el;
}

function style(el, properties) {
  for (const [name, value] of Object.entries(properties)) el.style.setProperty(name, value);
}

function button(parent, label, action) {
  const el = add(parent, 'button', '', label);
  el.type = 'button';
  el.addEventListener('click', action);
  return el;
}

function choices(parent, label, options, action) {
  const group = add(parent, 'div', 'cl-controls cl-analytics-choices');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  style(group, { display: 'flex', 'flex-wrap': 'wrap', gap: '.35rem' });
  const buttons = Object.entries(options).map(([value, text]) => [value, button(group, text, () => action(value))]);
  return value => {
    for (const [id, el] of buttons) {
      const selected = id === value;
      el.setAttribute('aria-pressed', String(selected));
      el.style.setProperty('box-shadow', selected ? 'inset 0 -2px var(--cl-t2, #e8a23b)' : 'none');
    }
  };
}

function canvasSurface(canvas, fallbackHeight, win) {
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return null;
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(1, rect.width || 800);
  const height = Math.max(1, rect.height || fallbackHeight);
  const dpr = clamp(finite(win.devicePixelRatio, 1), 1, 4);
  const pixelsWide = Math.round(width * dpr);
  const pixelsHigh = Math.round(height * dpr);
  if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
  if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

const ease = value => 1 - (1 - clamp(value, 0, 1)) ** 3;
const mix = (from, to, amount) => from + (to - from) * amount;
const pointKey = point => JSON.stringify([point.run, point.cycle]);
const chartLeft = 58;
const chartRight = 16;
const fullZoom = { startFrac: 0, endFrac: 1 };
const durationMs = 360;

function displayCounts(point, mode, weights) {
  const values = mode === 'bars' ? point.counts : point.cumulative;
  if (mode !== 'yield') return TIERS.map(tier => weights[tier] * values[tier]);
  const findings = sum(FINDINGS.map(tier => point.counts[tier] * weights[tier]));
  return [point.elapsed_s ? findings * 3600 / point.elapsed_s : 0];
}

function chartCoordinates(pointCount, zoom, width) {
  const plotWidth = Math.max(1, width - chartLeft - chartRight);
  const span = zoom.endFrac - zoom.startFrac;
  return {
    plotWidth,
    first: Math.floor(pointCount * zoom.startFrac),
    last: Math.min(pointCount - 1, Math.ceil(pointCount * zoom.endFrac) - 1),
    x: index => chartLeft + (((index + .5) / pointCount - zoom.startFrac) / span) * plotWidth,
    barWidth: plotWidth / (pointCount * span),
  };
}

function renderTimeline(surface, points, state, hovered, brush, palette) {
  const { ctx, width, height } = surface;
  const { mode, zoom, weights, previous, blend } = state;
  const top = 18;
  const bottom = height - 32;
  const { first, last, x, plotWidth, barWidth } = chartCoordinates(points.length, zoom, width);
  const visible = points.slice(Math.max(0, first - 1), last + 2);
  ctx.font = '12px Dosis, sans-serif';
  ctx.fillStyle = palette.ink;
  if (!points.length) {
    ctx.fillText('No completed batches in this selection.', chartLeft, height / 2);
    return;
  }
  const renderValues = (chartMode, chartWeights, alpha, tween) => {
    const data = visible.map(point => {
      const values = displayCounts(point, chartMode, chartWeights);
      const prior = tween ? previous?.get(pointKey(point)) : null;
      if (!prior) return values.map(value => value * (tween && previous ? blend : 1));
      const from = displayCounts(prior, chartMode, chartWeights);
      return values.map((value, index) => mix(from[index], value, blend));
    });
    const max = data.reduce((largest, row) => Math.max(largest, sum(row)), 1);
    const y = value => bottom - (bottom - top) * value / max;
    if (alpha === 1 || chartMode === mode) {
      ctx.fillStyle = palette.ink;
      ctx.strokeStyle = palette.grid;
      ctx.textAlign = 'right';
      for (let step = 0; step <= 4; step += 1) {
        const value = max * step / 4;
        const at = y(value);
        ctx.beginPath();
        ctx.moveTo(chartLeft, at);
        ctx.lineTo(width - chartRight, at);
        ctx.stroke();
        ctx.fillText(countFormat.format(Math.round(value)), chartLeft - 7, at + 4);
      }
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(chartLeft, top, plotWidth, bottom - top);
    ctx.clip();
    ctx.globalAlpha = alpha;
    const start = Math.max(0, first - 1);
    if (chartMode === 'bars') {
      for (const [column, row] of data.entries()) {
        let base = 0;
        const w = Math.max(0.5, barWidth * .76);
        for (const [tierIndex, value] of row.entries()) {
          ctx.fillStyle = palette.tiers[TIERS[tierIndex]];
          if (value > 0) ctx.fillRect(x(start + column) - w / 2, y(base + value), w, y(base) - y(base + value));
          base += value;
        }
      }
    } else {
      const floors = new Array(data.length).fill(0);
      for (const [tierIndex, color] of (chartMode === 'yield' ? [palette.tiers.T3] : TIERS.map(tier => palette.tiers[tier])).entries()) {
        ctx.beginPath();
        for (const [i, row] of data.entries()) {
          const px = x(i + start);
          const py = y(floors[i] + row[tierIndex]);
          if (i === 0) ctx.moveTo(barWidth > plotWidth / 2 ? px - barWidth / 2 : px, py);
          ctx.lineTo(px, py);
          if (i === data.length - 1 && barWidth > plotWidth / 2) ctx.lineTo(px + barWidth / 2, py);
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = chartMode === 'yield' ? 2 : 1;
        ctx.stroke();
        if (barWidth > plotWidth / 2) ctx.lineTo(x(data.length - 1 + start) + barWidth / 2, y(floors.at(-1)));
        for (let i = data.length - 1; i >= 0; i -= 1) ctx.lineTo(x(i + start), y(floors[i]));
        if (barWidth > plotWidth / 2) ctx.lineTo(x(start) - barWidth / 2, y(floors[0]));
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.globalAlpha = alpha * (chartMode === 'yield' ? .15 : .62);
        ctx.fill();
        ctx.globalAlpha = alpha;
        for (const [i, row] of data.entries()) floors[i] += row[tierIndex];
      }
    }
    ctx.restore();
  };
  if (state.previousMode !== mode && blend < 1) renderValues(state.previousMode, weights, 1 - blend, false);
  renderValues(mode, weights, state.previousMode === mode ? 1 : blend, true);
  const dateLabel = point => point.utc?.slice(0, 10) ?? new Date(point.ms).toISOString().slice(0, 10);
  ctx.fillStyle = palette.ink;
  ctx.textAlign = 'left';
  ctx.fillText(dateLabel(points[first]), chartLeft, bottom + 19);
  if (last > first && plotWidth > 165) {
    ctx.textAlign = 'right';
    ctx.fillText(dateLabel(points[last]), width - chartRight, bottom + 19);
  }
  if (hovered >= first && hovered <= last) {
    const hoverX = clamp(x(hovered), chartLeft, width - chartRight);
    ctx.strokeStyle = palette.ink;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(hoverX, top);
    ctx.lineTo(hoverX, bottom);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (brush) {
    ctx.fillStyle = palette.tiers.T3;
    ctx.globalAlpha = .23;
    ctx.fillRect(chartLeft + Math.min(brush[0], brush[1]) * plotWidth, top, Math.abs(brush[1] - brush[0]) * plotWidth, bottom - top);
    ctx.globalAlpha = 1;
  }
}

function renderMini(surface, points, zoom, palette) {
  const { ctx, width, height } = surface;
  if (!points.length) return;
  const left = chartLeft;
  const span = Math.max(1, width - left - chartRight);
  const max = Math.max(1, points.at(-1).cumulative.total);
  ctx.strokeStyle = palette.tiers.T0;
  ctx.beginPath();
  for (const [index, point] of points.entries()) {
    const x = left + span * (index + .5) / points.length;
    const y = height - 5 - (height - 10) * point.cumulative.total / max;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  const start = left + span * zoom.startFrac;
  const end = left + span * zoom.endFrac;
  ctx.fillStyle = palette.tiers.T3;
  ctx.globalAlpha = .22;
  ctx.fillRect(start, 2, end - start, height - 4);
  ctx.globalAlpha = 1;
  ctx.fillRect(start, 2, 3, height - 4);
  ctx.fillRect(end - 3, 2, 3, height - 4);
}

function flowLayout(graph) {
  const width = 1060;
  const height = 450;
  const gap = 24;
  const columns = [38, 276, 486, 638, 846];
  const grouped = columns.map(() => []);
  for (const node of graph.nodes) {
    if (node.count) grouped[node.id === 'r1_recovery' ? 2 : node.stage >= 2 ? node.stage + 1 : node.stage].push(node);
  }
  const scale = Math.min(...grouped.map(group => {
    const total = sum(group.map(node => node.count));
    return total ? (height - 80 - gap * (group.length - 1)) / total : Infinity;
  }));
  const places = new Map();
  for (const [index, group] of grouped.entries()) {
    const used = sum(group.map(node => Math.max(3, scale * node.count))) + gap * (group.length - 1);
    let y = 54 + (height - 76 - used) / 2;
    for (const node of group) {
      const h = Math.max(3, scale * node.count);
      places.set(node.id, { node, x: columns[index], y, h, fromY: y, toY: y });
      y += h + gap;
    }
  }
  const leftSlots = new Map();
  for (const link of [...graph.links].sort((a, b) => places.get(a.source).y - places.get(b.source).y)) {
    const target = places.get(link.target);
    leftSlots.set(link, target.toY);
    target.toY += link.count * scale;
  }
  const ribbons = [...graph.links].sort((a, b) => places.get(a.target).y - places.get(b.target).y).map(link => {
    const source = places.get(link.source);
    const target = places.get(link.target);
    const w = link.count * scale;
    const geometry = [source.x + 12, source.fromY, target.x, leftSlots.get(link), w];
    source.fromY += w;
    return { link, geometry, tier: source.node.tier ?? target.node.tier };
  });
  return { width, height, places, ribbons };
}

function ribbonPath([x, y, endX, endY, w]) {
  const mid = (x + endX) / 2;
  return `M${x} ${y}C${mid} ${y} ${mid} ${endY} ${endX} ${endY}V${endY + w}C${mid} ${endY + w} ${mid} ${y + w} ${x} ${y + w}Z`;
}

function drawFlow(parent, graph, onSelectTier, status, requestPaint, previousGeometry) {
  parent.replaceChildren();
  status.textContent = graph.recorded
    ? `${countFormat.format(graph.screened)} screened · ${countFormat.format(graph.recorded - graph.screened)} incomplete`
    : 'No recorded target flow.';
  if (!graph.recorded) return null;
  const { width, height, places, ribbons } = flowLayout(graph);
  const svg = svgAdd(parent, 'svg', { viewBox: `0 0 ${width} ${height}`, width: '100%',
    role: 'group', 'aria-label': 'Where the tiered targets went' });
  style(svg, { display: 'block', 'min-width': '46rem' });
  const muted = 'var(--cl-muted, #7c8b96)';
  const ink = 'var(--cl-ink, #e8eef2)';
  for (const [x, label] of [[38, 'Screened'], [276, 'Initial Tier'], [486, 'Follow-up Lanes'], [846, 'Final Disposition']]) {
    svgAdd(svg, 'text', { x, y: 25, fill: muted, 'font-size': 15 }, label);
  }
  const displayText = (label, value) => `${label} · ${countFormat.format(value)} · ${share(value, graph.recorded)} of records`;
  const defaultStatus = status.textContent;
  let active = null;
  let highlightStart = null;
  let settled = false;
  function highlight(choice, description) {
    active = choice;
    status.textContent = description ?? defaultStatus;
    highlightStart = null;
    for (const row of paths) row.fromOpacity = row.opacity;
    requestPaint();
  }

  const paths = ribbons.map(({ link, geometry, tier }) => {
    const key = JSON.stringify([link.source, link.target]);
    const color = tier ? tierColor(tier) : ink;
    const description = displayText(`${places.get(link.source).node.label} → ${places.get(link.target).node.label}`, link.count);
    const path = svgAdd(svg, 'path', {
      d: ribbonPath(geometry), fill: color, stroke: color, 'stroke-width': .8, tabindex: 0, role: 'img',
      'aria-label': description, 'data-flow-key': key,
    });
    const dot = svgAdd(svg, 'circle', { r: 2, fill: ink, visibility: 'hidden', 'pointer-events': 'none' });
    for (const event of ['pointerenter', 'focus']) path.addEventListener(event, () => highlight({ key }, description));
    for (const event of ['pointerleave', 'blur']) path.addEventListener(event, () => highlight(null));
    return { key, link, path, dot, geometry, from: previousGeometry?.get(key) ?? [...geometry.slice(0, 4), 0],
      drawn: geometry, opacity: .42, fromOpacity: .42 };
  });

  for (const { node, x, y, h } of places.values()) {
    const description = displayText(node.label, node.count);
    const selectable = node.tier && onSelectTier;
    const group = svgAdd(svg, 'g', {
      tabindex: 0, role: selectable ? 'button' : 'img', 'aria-label': description, 'data-flow-key': node.id,
    });
    svgAdd(group, 'rect', { x, y, width: 12, height: h, rx: 2, fill: node.tier ? tierColor(node.tier) : ink });
    const label = svgAdd(group, 'text', { x: x + 18, y: y + h / 2 + 5, fill: ink, 'font-size': 15,
      stroke: 'var(--cl-deck, #0c0f13)', 'stroke-width': 3, 'paint-order': 'stroke' },
    `${node.label} · ${countFormat.format(node.count)}`);
    if (node.tier) label.setAttribute('data-tier', node.tier);
    for (const event of ['pointerenter', 'focus']) group.addEventListener(event, () => highlight({ node: node.id }, description));
    for (const event of ['pointerleave', 'blur']) group.addEventListener(event, () => highlight(null));
    if (selectable) {
      group.addEventListener('click', () => onSelectTier(node.tier));
      group.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelectTier(node.tier);
        }
      });
    }
  }

  return {
    geometry: () => new Map(paths.map(({ key, drawn }) => [key, drawn])),
    paint(progress, time, animate) {
      highlightStart ??= time;
      const opacityProgress = animate ? ease((time - highlightStart) / durationMs) : 1;
      paths.forEach((row, index) => {
        const { key, link, from, geometry, path, dot } = row;
        const related = !active || key === active.key || link.source === active.node || link.target === active.node;
        if (!settled) {
          row.drawn = geometry.map((value, i) => mix(from[i], value, progress));
          path.setAttribute('d', ribbonPath(row.drawn));
        }
        const opacity = mix(row.fromOpacity, related ? (active ? .76 : .42) : .1, opacityProgress);
        if (opacity !== row.opacity || !settled) {
          row.opacity = opacity;
          path.setAttribute('fill-opacity', opacity);
          path.setAttribute('stroke-opacity', Math.min(.8, opacity * 1.85));
        }
        const visibility = animate && related ? 'visible' : 'hidden';
        if (dot.getAttribute('visibility') !== visibility) dot.setAttribute('visibility', visibility);
        if (animate && related) {
          const t = ((time / 2300) + index * .167) % 1;
          const [x, y, endX, endY, w] = row.drawn;
          const smooth = t * t * (3 - 2 * t);
          dot.setAttribute('cx', mix(x, endX, .5 * (3 * t - 3 * t * t + 2 * t ** 3)));
          dot.setAttribute('cy', mix(y, endY, smooth) + w / 2);
        }
      });
      settled = progress === 1;
    },
  };
}

function drawBreakdowns(parent, data, onSelectTier) {
  parent.replaceChildren();
  const meters = [];
  function panel(title, hint) {
    const el = add(parent, 'section', 'cl-panel cl-analytics-bars');
    add(el, 'h3', '', title);
    add(el, 'p', 'cl-caption', hint);
    return el;
  }
  function row(parent, { label, value, width, color, select }) {
    const line = add(parent, 'div', 'cl-analytics-bar-row');
    style(line, { 'margin-block': '.65rem' });
    const heading = add(line, 'div', 'cl-controls');
    style(heading, { display: 'flex', 'justify-content': 'space-between', 'flex-wrap': 'wrap' });
    if (select) button(heading, label, select);
    else add(heading, 'span', '', label);
    add(heading, 'span', '', value);
    const track = add(line, 'div', 'cl-analytics-bar-track');
    style(track, { height: '.4rem', background: 'var(--cl-grid, rgba(215, 228, 235, .12))', 'margin-block-start': '.2rem' });
    const bar = add(track, 'div', 'cl-analytics-bar');
    style(bar, { height: '100%', background: color });
    bar.setAttribute('aria-hidden', 'true');
    meters.push({ id: `${parent.firstChild.textContent}/${label}`, bar, width: clamp(width, 0, 100) });
  }

  const tiers = panel('Tier Totals', 'Percent of completed screened targets. Interrupted attempts are shown separately.');
  for (const item of data.tiers) {
    row(tiers, { label: item.label, value: `${countFormat.format(item.count)} · ${percentFormat.format(item.percent)}%`,
      width: item.percent, color: tierColor(item.id), select: onSelectTier && (() => onSelectTier(item.id)) });
  }
  const dispositions = panel('Disposition Breakdown', 'Recorded explanations, promotions, and holds.');
  const largestDisposition = Math.max(1, ...data.dispositions.map(item => item.count));
  if (!data.dispositions.length) add(dispositions, 'p', '', 'No dispositions recorded.');
  for (const item of data.dispositions) {
    row(dispositions, { label: item.label, value: countFormat.format(item.count),
      width: percent(item.count, largestDisposition), color: tierColor('T2') });
  }
  const lanes = panel('Pipeline Lane Contribution', 'Throughput includes follow-up work on previously screened targets.');
  const largestLane = Math.max(1, ...data.lanes.map(item => item.targets));
  for (const item of data.lanes) {
    const rate = item.targetsPerHr === null ? '' : ` · ${percentFormat.format(item.targetsPerHr)}/hr`;
    row(lanes, { label: item.label,
      value: `${countFormat.format(item.batches)} batches · ${countFormat.format(item.targets)} targets${rate}`,
      width: percent(item.targets, largestLane), color: tierColor(item.id === 't1_recovery' ? 'T1' : item.id === 't2_triage' ? 'T2' : 'T3') });
  }
  return meters;
}

let analyticsId = 0;

export function createAnalyticsModal(container, {
  onSelectBatch = null, onSelectTier = null, onClose = null,
} = {}) {
  const doc = container.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const motion = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  const id = `cl-analytics-${++analyticsId}`;
  const el = add(container, 'dialog', 'cl-panel cl-analytics');
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', `${id}-title`);
  style(el, { position: 'fixed', inset: '0', margin: 'auto', 'z-index': '10', width: '98vw',
    height: '96vh', 'max-width': 'none', 'max-height': 'none', 'box-sizing': 'border-box',
    overflow: 'auto', background: 'var(--cl-deck, #0c0f13)', color: 'var(--cl-ink, #e8eef2)',
    font: '1rem/1.4 var(--cl-display, Strait, sans-serif)', 'color-scheme': 'dark', border: '1px solid var(--cl-grid, #323b44)' });
  const heading = add(el, 'header', 'cl-panel-head');
  const title = add(heading, 'h2', '', 'Observatory Analytics & Tier History');
  title.id = `${id}-title`;
  const closeButton = button(heading, '×', () => close());
  closeButton.setAttribute('aria-label', 'Close observatory analytics');
  const views = { overview: 'Overview', timeline: 'Timeline Zoom', flow: 'Tier Flow', breakdowns: 'Breakdowns' };
  const markView = choices(el, 'Analytics views', views, setView);

  const timeline = add(el, 'section', 'cl-panel cl-analytics-timeline');
  const timelineHead = add(timeline, 'header', 'cl-panel-head');
  add(timelineHead, 'h2', '', 'Batch Timeline');
  const reset = button(timelineHead, 'RESET ZOOM', resetZoom);
  const controls = add(timeline, 'div', 'cl-controls');
  const legend = add(timeline, 'div', 'cl-controls cl-analytics-legend');
  legend.setAttribute('role', 'group');
  legend.setAttribute('aria-label', 'Visible tiers');
  style(legend, { 'margin-block': '.7rem .35rem' });
  const hints = add(timeline, 'p', 'cl-caption',
    'Wheel or +/− to zoom. Drag to select a range. When zoomed, drag to pan or Shift-drag to select. Use ←/→ and Enter to inspect a batch.');
  hints.id = `${id}-chart-help`;
  const chartWrap = add(timeline, 'div', 'cl-analytics-chart');
  style(chartWrap, { position: 'relative', background: 'var(--cl-well, #090c10)' });
  const chart = add(chartWrap, 'canvas', 'cl-analytics-canvas');
  chart.tabIndex = 0;
  chart.setAttribute('aria-label', 'Batch tier timeline');
  chart.setAttribute('aria-describedby', hints.id);
  style(chart, { display: 'block', width: '100%', height: 'clamp(15rem, 42vh, 32rem)', 'touch-action': 'none' });
  const tooltip = add(chartWrap, 'div', 'cl-analytics-tooltip');
  tooltip.hidden = true;
  tooltip.setAttribute('role', 'status');
  style(tooltip, { position: 'absolute', top: '.6rem', left: '.5rem', 'pointer-events': 'none', padding: '.5rem',
    background: 'var(--cl-deck, #0c0f13)', border: '1px solid var(--cl-grid, #323b44)', 'white-space': 'pre-line',
    'max-width': 'calc(100% - 1rem)', font: '600 .85rem/1.35 var(--cl-font, Dosis, sans-serif)', 'font-variant-numeric': 'tabular-nums' });
  const mini = add(timeline, 'canvas', 'cl-analytics-brush');
  mini.tabIndex = 0;
  mini.setAttribute('aria-label', 'Timeline overview and zoom handles. Use Shift or Alt with an arrow to adjust a handle.');
  style(mini, { display: 'block', width: '100%', height: '2.15rem', 'touch-action': 'none', background: 'var(--cl-well, #090c10)' });
  const zoomStatus = add(timeline, 'p', 'cl-caption cl-analytics-zoom-status');
  zoomStatus.setAttribute('role', 'status');

  const flow = add(el, 'section', 'cl-panel cl-analytics-flow');
  add(flow, 'h2', '', 'Where the Tiered Targets Went');
  const flowStatus = add(flow, 'p', 'cl-caption');
  flowStatus.setAttribute('role', 'status');
  const flowPlot = add(flow, 'div', 'cl-analytics-flow-plot');
  style(flowPlot, { 'overflow-x': 'auto' });
  const breakdowns = add(el, 'div', 'cl-analytics-breakdowns');
  style(breakdowns, { display: 'grid', 'grid-template-columns': 'repeat(auto-fit, minmax(min(100%, 18rem), 1fr))',
    gap: '.75rem', 'font-family': 'var(--cl-font, Dosis, sans-serif)', 'font-weight': '600', 'font-variant-numeric': 'tabular-nums' });
  for (const panel of [timeline, flow, breakdowns]) style(panel, { 'margin-block': '.75rem' });

  let opened = false;
  let destroyed = false;
  let previousFocus = null;
  let frame = null;
  let snapshot = {};
  let view = 'overview';
  let timeWindow = 'all';
  let laneFilter = 'all';
  let mode = 'area';
  let zoom = fullZoom;
  let points = [];
  let chartKey = null;
  let chartDirty = true;
  let displayed = { zoom, weights: Object.fromEntries(TIERS.map(tier => [tier, 1])) };
  const visible = new Set(TIERS);
  let chartTween = null;
  let graphKey = null;
  let flowRender = null;
  let flowStart = null;
  let barKey = null;
  let barStart = null;
  let barsSettled = false;
  let bars = [];
  let hovered = -1;
  let drag = null;
  let brush = null;

  const markRange = choices(controls, 'Time range', { all: 'ALL', '7d': '7D', '24h': '24H' }, value => {
    timeWindow = value;
    markRange(value);
    replaceSeries(true);
  });
  const markMode = choices(controls, 'Timeline mode', { area: 'Stacked Area', bars: 'Stacked Bars', yield: 'Yield Rate' }, value => {
    const previousMode = mode;
    mode = value;
    markMode(value);
    transitionChart(null, previousMode);
  });
  const markLane = choices(controls, 'Worker lanes', {
    all: 'All Lanes', sweep: 'Sweep', t1_recovery: 'T1 Recovery', t2_triage: 'T2→T3 Triage',
  }, value => {
    laneFilter = value;
    markLane(value);
    replaceSeries(true);
  });
  markRange(timeWindow);
  markMode(mode);
  markLane(laneFilter);
  for (const tier of TIERS) {
    const pill = button(legend, tier, () => {
      if (visible.has(tier)) visible.delete(tier);
      else visible.add(tier);
      pill.setAttribute('aria-pressed', String(visible.has(tier)));
      transitionChart();
    });
    pill.setAttribute('aria-pressed', 'true');
    style(pill, { 'border-bottom': `2px solid ${tierColor(tier)}`, 'border-radius': '1rem' });
  }

  function reduced() {
    return motion?.matches === true || typeof win.requestAnimationFrame !== 'function';
  }

  function palette() {
    const css = win.getComputedStyle?.(el);
    const token = (name, fallback) => css?.getPropertyValue(name).trim() || fallback;
    return {
      ink: token('--cl-ink', '#e8eef2'), grid: token('--cl-grid', 'rgba(215, 228, 235, 0.12)'),
      tiers: Object.fromEntries(TIERS.map(tier => [tier, token(`--cl-${tier === 'incomplete' ? 'inc' : tier.toLowerCase()}`, TIER_COLORS[tier])])),
    };
  }

  function requestPaint() {
    chartDirty = true;
    schedulePaint();
  }

  function schedulePaint() {
    if (!opened) return;
    if (reduced()) {
      stopFrame();
      paint(0);
    } else if (frame === null) {
      frame = win.requestAnimationFrame(time => {
        frame = null;
        paint(time);
      });
    }
  }

  function stopFrame() {
    if (frame !== null) win.cancelAnimationFrame?.(frame);
    frame = null;
  }

  function paint(time) {
    const instant = reduced();
    const progress = start => instant ? 1 : ease((time - start) / durationMs);
    let blend = 1;
    if (chartTween) {
      chartTween.start ??= time;
      blend = progress(chartTween.start);
      displayed = {
        zoom: {
          startFrac: mix(chartTween.from.zoom.startFrac, zoom.startFrac, blend),
          endFrac: mix(chartTween.from.zoom.endFrac, zoom.endFrac, blend),
        },
        weights: Object.fromEntries(TIERS.map(tier => [
          tier, mix(chartTween.from.weights[tier], Number(visible.has(tier)), blend),
        ])),
      };
    }
    if (!timeline.hidden && (chartDirty || chartTween)) {
      const colors = palette();
      const surface = canvasSurface(chart, 340, win);
      const small = canvasSurface(mini, 34, win);
      const state = { ...displayed, mode, previousMode: chartTween?.previousMode ?? mode, previous: chartTween?.previous, blend };
      if (surface) renderTimeline(surface, points, state, hovered, brush, colors);
      if (small) renderMini(small, points, displayed.zoom, colors);
      chartDirty = false;
    }
    if (blend === 1) chartTween = null;

    if (flowRender && !flow.hidden) {
      flowStart ??= time;
      flowRender.paint(progress(flowStart), time, !instant);
    }
    if (!breakdowns.hidden && bars.length && !barsSettled) {
      barStart ??= time;
      const step = progress(barStart);
      for (const item of bars) {
        item.drawn = mix(item.from, item.width, step);
        item.bar.style.setProperty('width', `${item.drawn}%`);
      }
      barsSettled = step === 1;
    }
    if (!instant && ((chartTween && !timeline.hidden) || (flowRender && !flow.hidden) ||
        (!breakdowns.hidden && bars.length && !barsSettled))) schedulePaint();
  }

  function transitionChart(previous = null, previousMode = mode, instant = false) {
    chartTween = { from: displayed, previous, previousMode, start: null };
    if (instant) displayed = { zoom, weights: Object.fromEntries(TIERS.map(tier => [tier, Number(visible.has(tier))])) };
    requestPaint();
  }

  function replaceSeries(resetRange = false) {
    const next = buildTierSeries(snapshot.batches, { window: timeWindow, laneFilter });
    const key = JSON.stringify(next);
    if (key === chartKey && !resetRange) return;
    const previous = points.length ? new Map(points.map(point => [pointKey(point), point])) : null;
    const chosen = points[hovered];
    points = next;
    chartKey = key;
    zoom = resetRange ? fullZoom : computeZoomRange(points.length, zoom.startFrac, zoom.endFrac);
    setHover(chosen && !resetRange ? points.findIndex(point => pointKey(point) === pointKey(chosen)) : -1);
    updateZoomStatus();
    transitionChart(previous);
  }

  function update(next = {}) {
    if (destroyed) return;
    snapshot = next ?? {};
    if (!opened) return;
    replaceSeries();
    const graph = buildTierFlows(snapshot);
    const nextGraphKey = JSON.stringify(graph);
    if (nextGraphKey !== graphKey) {
      const focusKey = doc.activeElement?.getAttribute?.('data-flow-key');
      flowRender = drawFlow(flowPlot, graph, onSelectTier, flowStatus, schedulePaint, flowRender?.geometry());
      graphKey = nextGraphKey;
      flowStart = null;
      if (focusKey) [...flowPlot.querySelectorAll('[data-flow-key]')].find(
        node => node.getAttribute('data-flow-key') === focusKey)?.focus();
    }
    const data = buildBreakdownBars(snapshot);
    const nextBarKey = JSON.stringify(data);
    if (nextBarKey !== barKey) {
      const previous = new Map(bars.map(item => [item.id, item.drawn]));
      const active = doc.activeElement;
      const tier = breakdowns.contains(active) && active.tagName === 'BUTTON' ? active.textContent : '';
      bars = drawBreakdowns(breakdowns, data, onSelectTier).map(item => ({
        ...item, from: previous.get(item.id) ?? 0, drawn: previous.get(item.id) ?? 0,
      }));
      barKey = nextBarKey;
      barStart = null;
      barsSettled = false;
      if (tier) [...breakdowns.querySelectorAll('button')].find(node => node.textContent === tier)?.focus();
    }
    requestPaint();
  }

  function setView(viewId) {
    if (!Object.hasOwn(views, viewId)) return;
    view = viewId;
    markView(viewId);
    timeline.hidden = view !== 'overview' && view !== 'timeline';
    flow.hidden = view !== 'overview' && view !== 'flow';
    breakdowns.hidden = view !== 'overview' && view !== 'breakdowns';
    // A display declaration on the grid would otherwise override the hidden attribute.
    breakdowns.style.setProperty('display', breakdowns.hidden ? 'none' : 'grid');
    chart.style.setProperty('height', view === 'timeline' ? 'clamp(17rem, 56vh, 50rem)' : 'clamp(15rem, 42vh, 32rem)');
    requestPaint();
  }

  function updateZoomStatus() {
    const { startFrac, endFrac } = zoom;
    const first = Math.floor(points.length * startFrac) + 1;
    const last = Math.ceil(points.length * endFrac);
    reset.disabled = startFrac === 0 && endFrac === 1;
    zoomStatus.textContent = points.length ? `Batches ${first}–${last} of ${countFormat.format(points.length)}` : 'No batches in this range.';
  }

  function applyZoom(next, instant = false) {
    if (next.startFrac === zoom.startFrac && next.endFrac === zoom.endFrac) return;
    zoom = next;
    updateZoomStatus();
    transitionChart(null, mode, instant);
  }

  function setZoom(startFrac, endFrac) {
    applyZoom(computeZoomRange(points.length, startFrac, endFrac));
  }
  function resetZoom() {
    setZoom(0, 1);
  }

  function setHover(index) {
    hovered = index;
    const point = points[index];
    tooltip.hidden = !point;
    if (!point) return;
    const delta = TIERS.map(tier => `${tier} ${countFormat.format(point.counts[tier])}`).join(' · ');
    const running = TIERS.map(tier => `${tier} ${countFormat.format(point.cumulative[tier])}`).join(' · ');
    tooltip.textContent = `${point.cycle} · ${LANE_BADGES[point.laneKind]} · ${point.utc ?? new Date(point.ms).toISOString()}\nBatch  ${delta}\nCumulative  ${running}\n${countFormat.format(point.cumulative.total)} screened · +${countFormat.format(point.deltaTotal)} this batch`;
    const center = (hovered + .5) / points.length;
    const right = center < (zoom.startFrac + zoom.endFrac) / 2;
    tooltip.style.setProperty('left', right ? 'auto' : '.5rem');
    tooltip.style.setProperty('right', right ? '.5rem' : 'auto');
  }

  function fraction(canvas, clientX) {
    const rect = canvas.getBoundingClientRect();
    return clamp((clientX - rect.left - chartLeft) / Math.max(1, rect.width - chartLeft - chartRight), 0, 1);
  }

  function nearest(plotFraction) {
    return clamp(Math.floor(mix(displayed.zoom.startFrac, displayed.zoom.endFrac, plotFraction) * points.length), 0, points.length - 1);
  }

  function selectBatch() {
    const point = points[hovered];
    if (point) onSelectBatch?.(point.cycle, point);
  }

  chart.addEventListener('wheel', event => {
    if (points.length <= 3) return;
    event.preventDefault();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 240 : 1);
    const anchorFrac = fraction(chart, event.clientX);
    applyZoom(computeZoomRange(points.length, zoom.startFrac, zoom.endFrac, { wheelDelta: delta, anchorFrac }));
  }, { passive: false });

  function beginDrag(event, canvas) {
    if (!points.length || (event.button !== undefined && event.button !== 0) || drag) return;
    canvas.focus();
    const x = fraction(canvas, event.clientX);
    const overview = canvas === mini;
    let kind = 'brush';
    if (overview) {
      const handle = 9 / Math.max(1, canvas.getBoundingClientRect().width - chartLeft - chartRight);
      if (Math.abs(x - zoom.startFrac) < handle) kind = 'start';
      else if (Math.abs(x - zoom.endFrac) < handle) kind = 'end';
      else if (x > zoom.startFrac && x < zoom.endFrac && zoom.endFrac - zoom.startFrac < 1) kind = 'pan';
    } else if (!event.shiftKey && zoom.endFrac - zoom.startFrac < 1) kind = 'pan';
    drag = { canvas, kind, x, clientX: event.clientX, pointerId: event.pointerId, zoom };
    canvas.setPointerCapture?.(event.pointerId);
  }

  function moveDrag(event, canvas) {
    const x = fraction(canvas, event.clientX);
    if (!drag) {
      if (canvas === chart && points.length) {
        setHover(nearest(x));
        requestPaint();
      }
      return;
    }
    if (drag.canvas !== canvas || event.pointerId !== drag.pointerId) return;
    const { startFrac, endFrac } = drag.zoom;
    const overview = canvas === mini;
    if (drag.kind === 'pan') {
      const panDeltaFrac = (x - drag.x) * (overview ? 1 : startFrac - endFrac);
      applyZoom(computeZoomRange(points.length, startFrac, endFrac, { panDeltaFrac }), true);
    } else if (drag.kind === 'start') {
      applyZoom(computeZoomRange(points.length, Math.min(x, endFrac - 3 / points.length), endFrac), true);
    } else if (drag.kind === 'end') {
      applyZoom(computeZoomRange(points.length, startFrac, Math.max(x, startFrac + 3 / points.length)), true);
    } else if (!overview) {
      brush = [drag.x, x];
      requestPaint();
    }
  }

  function endDrag(event, canvas, cancelled = false) {
    if (drag?.canvas !== canvas || drag.pointerId !== event.pointerId) return;
    if (!cancelled && Math.abs(event.clientX - drag.clientX) < 5 && canvas === chart) {
      setHover(nearest(fraction(canvas, event.clientX)));
      selectBatch();
    } else if (!cancelled && drag.kind === 'brush' && Math.abs(event.clientX - drag.clientX) >= 5) {
      const end = fraction(canvas, event.clientX);
      const { startFrac, endFrac } = canvas === mini ? fullZoom : drag.zoom;
      setZoom(mix(startFrac, endFrac, drag.x), mix(startFrac, endFrac, end));
    }
    drag = null;
    brush = null;
    if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    requestPaint();
  }

  function keyboardChart(event, overview) {
    if (!points.length) return;
    const { startFrac, endFrac } = zoom;
    const { first, last } = chartCoordinates(points.length, zoom, 800);
    const direction = event.key === 'ArrowLeft' ? -1 : 1;
    const step = direction / points.length;
    if (event.key === '+' || event.key === '=' || event.key === '-') {
      applyZoom(computeZoomRange(points.length, startFrac, endFrac, { wheelDelta: event.key === '-' ? 170 : -170 }));
    } else if (event.key === 'Home') {
      resetZoom();
    } else if (event.key === 'Enter' && !overview) {
      if (hovered < 0) setHover(first);
      selectBatch();
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      if (overview && event.shiftKey) setZoom(clamp(startFrac + step, 0, endFrac - 3 / points.length), endFrac);
      else if (overview && event.altKey) setZoom(startFrac, clamp(endFrac + step, startFrac + 3 / points.length, 1));
      else if (overview) applyZoom(computeZoomRange(points.length, startFrac, endFrac, { panDeltaFrac: step }));
      else {
        const next = hovered < 0 ? first : clamp(hovered + direction, 0, points.length - 1);
        if (next < first || next > last) applyZoom(computeZoomRange(points.length, startFrac, endFrac, { panDeltaFrac: step }));
        setHover(next);
        requestPaint();
      }
    } else return;
    event.preventDefault();
  }

  for (const canvas of [chart, mini]) {
    canvas.addEventListener('pointerdown', event => beginDrag(event, canvas));
    canvas.addEventListener('pointermove', event => moveDrag(event, canvas));
    canvas.addEventListener('pointerup', event => endDrag(event, canvas));
    canvas.addEventListener('pointercancel', event => endDrag(event, canvas, true));
    canvas.addEventListener('lostpointercapture', event => endDrag(event, canvas, true));
    canvas.addEventListener('keydown', event => keyboardChart(event, canvas === mini));
  }
  chart.addEventListener('pointerleave', () => {
    if (drag) return;
    setHover(-1);
    requestPaint();
  });
  motion?.addEventListener?.('change', requestPaint);
  const observer = win.ResizeObserver ? new win.ResizeObserver(requestPaint) : null;
  observer?.observe(chart);
  win.addEventListener?.('resize', requestPaint);

  function open(next = snapshot) {
    if (destroyed) return;
    if (!opened) {
      previousFocus = doc.activeElement;
      opened = true;
      el.hidden = false;
      if (el.showModal) el.showModal();
      else el.setAttribute('open', '');
      closeButton.focus();
    }
    update(next);
  }

  function close(notify = true) {
    if (!opened) return;
    opened = false;
    stopFrame();
    drag = null;
    brush = null;
    setHover(-1);
    if (el.close) el.close();
    else el.removeAttribute('open');
    el.hidden = true;
    if (previousFocus?.isConnected) previousFocus.focus();
    previousFocus = null;
    if (notify) onClose?.();
  }

  el.addEventListener('cancel', event => {
    event.preventDefault();
    close();
  });
  el.addEventListener('close', () => {
    if (opened && !el.open) close();
  });
  el.addEventListener('keydown', event => {
    if (!opened) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === 'Tab') {
      const focusable = [...el.querySelectorAll('button, [tabindex]')]
        .filter(node => node.tabIndex >= 0 && !node.disabled && !node.closest('[hidden]'));
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey ? doc.activeElement === first : doc.activeElement === last) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }
  });
  setView(view);

  return {
    el, open, update, close: () => close(), isOpen: () => opened, setView, setZoom, resetZoom,
    destroy() {
      close(false);
      destroyed = true;
      observer?.disconnect();
      win.removeEventListener?.('resize', requestPaint);
      motion?.removeEventListener?.('change', requestPaint);
      el.remove();
    },
  };
}
