import {
  createLiveEngine, loadSkyCatalogue, parseDeepLink, formatDeepLink, batchLaneKind, targetIdentity,
  TRIAGE_STAGE_COLUMN, TRIAGE_STAGE_LABEL,
} from './cygnus-live-engine.js';
import {
  createAnimLoop,
  createAstrolabeFSM,
  createBackdropFSM,
  createTransitFSM,
  createBusFSM,
  createPunchCardFSM,
  createTelemetryFSM,
} from './cygnus-live-anim.js';
import {createObservatoryAudio, EQ_PRESETS} from './cygnus-live-audio.js';
import {createXoVoice, createXoWelcome, attachXoHelp, isXoHelpOpen, setAttributes} from './cygnus-live-xo.js';
import {createObservatoryWiki, svgAdd} from './cygnus-live-wiki.js';
import {createAnalyticsModal} from './cygnus-live-analytics.js';

const SKY_TIERS = ['T0', 'T1', 'T2', 'T3', 'closed'];
// The page opens with null (T0) and closed targets hidden; ALL brings them back.
export const OPEN_TIERS = ['T1', 'T2', 'T3'];
const OUTCOMES = {
  T0: ['0', 't0'],
  T1: ['1', 't1'],
  T2: ['2', 't2'],
  T3: ['3', 't3'],
  closed: ['×', 'closed'],
  incomplete: ['–', 'inc'],
};
const STAGES = [
  ['fetch', 'FETCH', 'Download TESS light curves and archive metadata'],
  ['screen', 'SCREEN', 'Detrend flux and search for periodic transits'],
  ['null', 'NULL', 'Run empirical null and injection-recovery tests'],
  ['t2_vet', 'T2 VET', 'Check centroid shifts, odd and even transit depths, and catalog matches'],
  ['deliver', 'DELIVER', 'Verify the SHA-256 manifest and upload the capsule to Drive'],
];
const TRIAGE_STAGES = Object.keys(TRIAGE_STAGE_COLUMN);
const TRIAGE_STAGE_DETAIL = {
  triage_gate: 'Compare ExoFOP records and published ephemerides with the event',
  held_out: 'Test independent held-out SPOC light curves',
  prf_fit: 'Fit the calibrated TESS pixel response function',
  dispose: 'Record the promotion, closure, or hold',
  deliver: STAGES.at(-1)[2],
};
const BUS_HEADINGS = ['FETCH / GATE', 'SCR / HELD', 'NULL / PRF', 'VET / DISP', 'DELIVER'];
const LANE_BADGES = {t1_recovery: 'R1', t2_triage: 'T2→T3'};
const STAGE_IDLE_DETAIL = {
  fetch: 'Fetching archive light curves',
  screen: 'Preparing transit search',
  null: 'Running empirical null trials',
  t2_vet: 'Vetting T2 candidate',
  deliver: 'Packing and uploading the verified capsule',
  idle: 'Waiting for next batch target',
};
const TOKENS = ['bg', 'deck', 'well', 'grid', 'rule', 'amber', 'mint', 'cyan', 'ink', 'muted',
  't0', 't1', 't2', 't3', 'closed', 'inc', 'font'];
const CYCLE_ORDER = new Intl.Collator('en', {numeric: true});
const COUNT_FORMAT = new Intl.NumberFormat('en');

function formatBatchHeader(cycle, index = 0) {
  const lane = batchLaneKind(cycle);
  const suffix = /-b(\d+)$/.exec(cycle || '');
  const num = suffix ? Number(suffix[1]) : index + 1;
  if (lane === 't1_recovery') {
    return {text: `R${num}`, shard: 'recovery', aria: `T1 recovery batch ${num} · ${cycle}`};
  }
  if (lane === 't2_triage') {
    return {
      text: `TR${String(num).padStart(2, '0')}`, shard: 'triage', aria: `T2→T3 triage batch ${num} · ${cycle}`,
    };
  }
  if (num >= 100) {
    const colabNum = num - 100;
    return { text: `C${colabNum}`, shard: 'colab', aria: `Colab shard 1/2 batch ${colabNum} · ${cycle}` };
  }
  return { text: String(num).padStart(2, '0'), shard: 'cloud', aria: `Batch ${num} · ${cycle}` };
}

function node(tag, attrs = {}, label) {
  const el = document.createElement(tag);
  setAttributes(el, attrs);
  if (label != null) el.textContent = label;
  return el;
}

function button(label, click, attrs = {}) {
  const el = node('button', {type: 'button', ...attrs}, label);
  el.addEventListener('click', click);
  return el;
}

function append(parent, tag, attrs, label) {
  const el = node(tag, attrs, label);
  parent.append(el);
  return el;
}

const group = (className, label, attrs) => node('div', {
  class: className, role: 'group', 'aria-label': label, ...attrs,
});

function buttons(parent, keys, action, {label = String, attrs = () => ({})} = {}) {
  return keys.map(key => {
    const control = button(label(key), () => action(key), attrs(key));
    parent.append(control);
    return [key, control];
  });
}

function pressed(el, value) { el.setAttribute('aria-pressed', String(value)); }

function localRect(el, {left, top}) {
  const r = el.getBoundingClientRect();
  return {x: r.left - left, y: r.top - top, width: r.width, height: r.height};
}

function panel(title, english, className = '') {
  const el = node('section', {class: `cl-panel ${className}`, 'aria-label': `${title} — ${english}`});
  const heading = append(el, 'div', {class: 'cl-panel-head'});
  append(heading, 'h2', {}, title);
  return [el, heading];
}

function canvas(layer = false) {
  return node('canvas', {class: layer ? 'cl-layer' : '', 'aria-hidden': 'true'});
}

function palette(root) {
  const style = getComputedStyle(root);
  return Object.freeze(Object.fromEntries(TOKENS.map(name => [name, style.getPropertyValue(`--cl-${name}`).trim()])));
}

function surface(canvasEl, maxDpr = Infinity) {
  const bounds = canvasEl.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  const width = Math.round(bounds.width * dpr);
  const height = Math.round(bounds.height * dpr);
  if (canvasEl.width !== width) canvasEl.width = width;
  if (canvasEl.height !== height) canvasEl.height = height;
  const ctx = canvasEl.getContext('2d');
  if (!ctx) return null;
  const sx = width / bounds.width;
  const sy = height / bounds.height;
  ctx.setTransform(sx, 0, 0, sy, 0, 0);
  return {ctx, bounds, dpr, sx, sy, width: bounds.width, height: bounds.height};
}

function fill(paint, x, y, width, height, color) {
  const {ctx, sx, sy} = paint;
  const left = Math.round(x * sx);
  const top = Math.round(y * sy);
  ctx.fillStyle = color;
  ctx.fillRect(left / sx, top / sy,
    (Math.round((x + width) * sx) - left) / sx, (Math.round((y + height) * sy) - top) / sy);
}

function text(paint, label, x, y, size, color, font, align = 'left') {
  const {ctx, sx, sy} = paint;
  ctx.font = `${size}px ${font}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, Math.round(sx * x) / sx, Math.round(sy * y) / sy);
}

function keyed(parent, items, key, create, update) {
  const existing = new Map(Array.from(parent.children, el => [el.dataset.key, el]));
  for (const [index, item] of items.entries()) {
    const id = String(key(item));
    const el = existing.get(id) || create(item);
    el.dataset.key = id;
    update(el, item, index);
    if (parent.children[index] !== el) parent.insertBefore(el, parent.children[index] || null);
    existing.delete(id);
  }
  for (const el of existing.values()) el.remove();
}

function list(value) {
  if (Array.isArray(value)) return value;
  if (value instanceof Map) return Array.from(value.values());
  return value ? Object.values(value) : [];
}

function runId(run) { return run?.run ?? run; }
function batchId(batch) { return batch?.cycle ?? batch; }
function targetName(target) { return target.name || target.slug; }
function cellKey(target) {
  if (!target) return null;
  const kind = target.summary ? 'summary/' : target.workerOnly ? 'worker/' :
    target.tier === 'incomplete' ? 'incomplete/' : '';
  return `${kind}${target.batch}/${target.slug}`;
}
function batchTag(model, batch) {
  return model.batchTags.get(batch) ?? (/-b\d+$/.test(batch) ? formatBatchHeader(batch).text : batch);
}

function outcome(target) {
  if (/^(?:closed|reject)(?:$|[ _-])/i.test(target.disposition || '')) return 'closed';
  if (/^incomplete(?:$|[ _-])/i.test(target.disposition || '')) return 'incomplete';
  const disposition = target.disposition?.toUpperCase();
  if (Object.hasOwn(OUTCOMES, disposition)) return disposition;
  return Object.hasOwn(OUTCOMES, target.tier) ? target.tier : 'incomplete';
}

function targetLabel(target, includeDisposition = true) {
  if (target.summary) return `${targetName(target)} · ${target.batch}`;
  const id = target.tic == null ? target.slug : `TIC ${target.tic}`;
  const tier = target.tier || (includeDisposition ? 'Tier unavailable' : '—');
  const label = `${targetName(target)} · ${id} · ${tier}`;
  return includeDisposition ? `${label} · ${target.disposition || 'Disposition unavailable'}` : label;
}

function targetTransitions(target) {
  if (target.transitions?.length) return target.transitions;
  return target.tier !== 'incomplete' && target.prior_tier && target.prior_tier !== target.tier
    ? [{from_tier: target.prior_tier, to_tier: target.tier, disposition: target.disposition}] : [];
}

function transitionLabel({from_tier, to_tier, disposition}) {
  return `${from_tier} → ${to_tier}${disposition ? ` · ${disposition}` : ''}`;
}

function outcomeLabel(key) { return {closed: 'Closed', incomplete: 'Incomplete'}[key] ?? `Tier ${key}`; }

function formatPpm(value) {
  if (!Number.isFinite(value)) return null;
  if (Number.isInteger(value)) return value.toLocaleString('en-US');
  return Math.abs(value) >= 100 ? Math.round(value).toLocaleString('en-US') : Number(value.toFixed(1)).toString();
}

function coordinates(target) {
  if (!Number.isFinite(target?.ra_deg) || !Number.isFinite(target?.dec_deg)) return 'Coordinates unavailable';
  const ra = Number(target.ra_deg.toFixed(3));
  const dec = Number(target.dec_deg.toFixed(3));
  return `RA ${ra}° · Dec ${dec}° · ${target.frame || 'ICRS'} ${target.epoch || 'J2015.5'}`;
}

function safeUrl(value, base) {
  if (!value) return null;
  try {
    const url = new URL(value, base);
    return ['https:', 'http:'].includes(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

function frameLabel(state) {
  const frame = state.runStats?.frameSeq ?? (state.frameCount ? Math.max(0, state.frameIndex + 1) : 0);
  const total = state.runStats?.totalFrames ?? state.frameCount ?? 0;
  return `FRAME ${COUNT_FORMAT.format(frame)} / ${COUNT_FORMAT.format(total)}`;
}

function workerTarget(worker, target) {
  return worker?.stage !== 'idle' && Boolean(worker?.target) &&
    [target.slug, target.name, String(target.tic), `TIC ${target.tic}`].includes(worker.target);
}

function bindCanvasPointer(plate, well, fsm, view, {hover, select} = {}) {
  let gesture = null;
  let suppressClick = false;
  let suppressTimer = null;
  const options = {signal: view.events.signal};
  const relative = event => {
    const {left, top} = plate.getBoundingClientRect();
    return [event.clientX - left, event.clientY - top];
  };
  function clearSuppressTimer() {
    if (suppressTimer !== null) window.clearTimeout(suppressTimer);
    suppressTimer = null;
  }
  view.events.signal.addEventListener('abort', clearSuppressTimer, {once: true});
  plate.addEventListener('pointerdown', event => {
    if (gesture || event.isPrimary === false || event.button !== 0) return;
    view.clearPreview(plate);
    const [x, y] = relative(event);
    gesture = {id: event.pointerId, x, y, dragged: false};
    clearSuppressTimer();
    suppressClick = false;
    fsm.pointerDown(x, y);
    try {
      plate.setPointerCapture?.(event.pointerId);
    } catch {
      // Synthetic or released pointers may reject capture; window listeners still release cleanly.
    }
    view.requestPaint();
  }, options);
  plate.addEventListener('pointermove', event => {
    const [x, y] = relative(event);
    if (!gesture) {
      hover?.(x, y);
      return;
    }
    if (event.pointerId !== gesture.id) return;
    if (!gesture.dragged && Math.hypot(x - gesture.x, y - gesture.y) < 4) return;
    gesture.dragged = true;
    well.setAttribute('data-dragging', '');
    hover?.();
    fsm.pointerMove(x, y);
    view.requestPaint();
  }, options);
  function release(event) {
    if (!gesture || event.pointerId !== gesture.id) return;
    suppressClick = gesture.dragged || event.type !== 'pointerup';
    clearSuppressTimer();
    if (suppressClick) {
      suppressTimer = window.setTimeout(() => {
        suppressTimer = null;
        suppressClick = false;
      }, 0);
    }
    gesture = null;
    well.removeAttribute('data-dragging');
    fsm.pointerUp();
    view.requestPaint();
  }
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, release, options);
  plate.addEventListener('lostpointercapture', release, options);
  plate.addEventListener('pointerleave', () => hover?.(), options);
  if (select) plate.addEventListener('click', event => {
    clearSuppressTimer();
    if (!suppressClick) select(...relative(event));
    suppressClick = false;
  }, options);
}

const CARD_PIPELINES = new Map([
  ['all', 'ALL'], ['t2_triage', 'T2 TRIAGE'], ['t1_recovery', 'R1 RECOVERY'], ['sweep', 'SWEEP'],
]);
const CARD_OUTCOMES = new Map([
  ['T3', ['T3', 'T3']], ['T2', ['T2', 'T2']], ['T1', ['T1', 'T1']],
  ['closed', ['Closed', 'closed']], ['T0', ['T0', 'T0']], ['incomplete', ['Incomplete', 'incomplete']],
]);
const TRIAGE_OUTCOMES = new Map([
  ['promoted_t3', ['Promoted to T3', 'T3']],
  ['promoted_t3_weekly', ['Promoted to T3 (weekly rank)', 'T3']],
  ['t2_archival_ceiling', ['Archival ceiling', 'T2']],
  ['t2_held_inconclusive', ['Held inconclusive', 'T1']],
  ['closed_gap_artifact', ['Gap artifact', 'closed']],
  ['closed_scattered_light', ['Scattered light', 'closed']],
  ['closed_nonpositive_depth', ['Nonpositive depth', 'closed']],
  ['closed_below_detection_floor', ['Below detection floor', 'closed']],
  ['other_closed', ['Other closed', 'closed']],
  ['incomplete', ['Incomplete', 'incomplete']],
  ['other', ['Other disposition', 'T0']],
]);

function triageOutcome(target) {
  const key = outcome(target);
  const disposition = target.disposition ?? target.transitions?.findLast(step => step.batch === target.batch)?.disposition;
  if (TRIAGE_OUTCOMES.has(disposition)) return disposition;
  if (key === 'closed') return 'other_closed';
  if (key === 'T3') return 'promoted_t3';
  return key === 'incomplete' ? key : 'other';
}

function tally(counts, key, amount = 1) {
  counts.set(key, (counts.get(key) ?? 0) + amount);
}

function listenLedgerKeys(list, view, activate) {
  list.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const from = event.target;
    const items = Array.from(list.children);
    const index = items.indexOf(from);
    if (index < 0) return;
    if (activate && ['Enter', ' '].includes(event.key)) {
      event.preventDefault();
      activate(from);
    } else if (['ArrowUp', 'ArrowDown'].includes(event.key)) {
      const next = items[index + (event.key === 'ArrowDown' ? 1 : -1)];
      if (!next) return;
      event.preventDefault();
      next.focus({preventScroll: true});
      next.scrollIntoView?.({block: 'nearest', inline: 'nearest'});
    }
  }, {signal: view.events.signal});
}

function createTargetLedger(view, onFilter) {
  const controls = node('div', {class: 'cl-ledger-controls'});
  const tabs = group('cl-pipeline-tabs', 'Pipeline scope');
  const outcomeBar = group('cl-outcome-bar', 'Pipeline outcome proportions');
  const chips = group('cl-outcome-chips', 'Filter pipeline outcomes');
  const filters = node('div', {class: 'cl-ledger-filters'});
  const search = node('input', {class: 'cl-ledger-search', type: 'search', placeholder: 'Search TOI, TIC, batch, disposition'});
  const hide = button('Hide T0', () => {
    hideT0 = !hideT0;
    if (hideT0 && category === 'T0') category = null;
    refilter();
  }, {'aria-pressed': 'false', class: 'cl-ledger-hide-t0'});
  const clearBatch = button('', () => pickBatch(null), {class: 'cl-ledger-clear-batch', hidden: ''});
  const deck = node('div', {class: 'cl-ledger-deck'});
  const rail = group('cl-batch-rail', 'Batch rail');
  const allBatches = button('ALL BATCHES', () => pickBatch(null), {class: 'cl-rail-batch cl-rail-all'});
  const ledger = node('div', {class: 'cl-target-ledger'});
  const toolbar = node('div', {class: 'cl-ledger-toolbar'});
  const status = node('p', {class: 'cl-ledger-status', role: 'status'});
  const sort = node('select', {class: 'cl-ledger-sort', 'aria-label': 'Sort target ledger'});
  const scroller = node('div', {class: 'cl-ledger-scroll'});
  const table = node('table', {class: 'cl-ledger-table', role: 'grid', 'aria-readonly': 'true', 'aria-label': 'Target ledger'});
  const headings = append(append(table, 'thead'), 'tr');
  for (const label of ['TOI', 'TIC', 'Batch', 'Disposition', 'Depth (ppm)', 'Tmag']) append(headings, 'th', {scope: 'col'}, label);
  const body = append(table, 'tbody');
  const empty = node('p', {class: 'cl-ledger-empty'}, 'No target records match these filters. The matrix includes batch counts.');
  const rowTargets = new WeakMap();
  const tierPriority = [...CARD_OUTCOMES.keys()];
  let pipeline = 'all';
  let batch = null;
  let lastEngineBatch;
  let restrictMatrixToBatch = false;
  let category = null;
  let query = '';
  let hideT0 = false;
  let sortBy = 'priority';
  let sourceColumns, scope, visible, tierKey, pinnedKey;
  let rowTabStop;

  function refilter() {
    visible = null;
    onFilter();
  }

  const pipelineButtons = buttons(tabs, [...CARD_PIPELINES.keys()], key => {
    if (key === pipeline) return;
    pipeline = key;
    category = scope = null;
    pickBatch(null);
  }, {label: key => CARD_PIPELINES.get(key), attrs: key => ({'data-pipeline': key})});

  function pickBatch(cycle) {
    batch = cycle;
    restrictMatrixToBatch = cycle !== null;
    if (cycle !== null || batchId(view.state.activeBatch) != null) view.selectBatch(cycle, false);
    refilter();
  }

  function pickCategory(key) {
    category = category === key ? null : key;
    if (category === 'T0') hideT0 = false;
    refilter();
  }

  search.addEventListener('input', () => {
    query = search.value.toLowerCase().trim();
    refilter();
  });
  const comparators = {
    priority: (a, b) => tierPriority.indexOf(outcome(a)) - tierPriority.indexOf(outcome(b)),
    depth: (a, b) => (b.depth_ppm ?? -Infinity) - (a.depth_ppm ?? -Infinity),
    tmag: (a, b) => (a.tmag ?? Infinity) - (b.tmag ?? Infinity),
    toi: (a, b) => CYCLE_ORDER.compare(targetName(a), targetName(b)),
    tic: (a, b) => CYCLE_ORDER.compare(a.tic ?? '', b.tic ?? ''),
    batch: (a, b) => scope.get(b.batch).index - scope.get(a.batch).index,
    disposition: (a, b) => CYCLE_ORDER.compare(a.disposition ?? outcome(a), b.disposition ?? outcome(b)),
  };
  for (const [key, label] of Object.entries({
    priority: 'Priority', depth: 'Depth ↓', tmag: 'Tmag ↑', toi: 'TOI', tic: 'TIC', batch: 'Newest batch',
    disposition: 'Disposition',
  })) append(sort, 'option', {value: key}, label);
  sort.addEventListener('change', () => {
    if (!Object.hasOwn(comparators, sort.value)) return;
    sortBy = sort.value;
    refilter();
  });
  filters.append(search, hide, clearBatch);
  controls.append(tabs, outcomeBar, chips, filters);
  scroller.append(table, empty);
  toolbar.append(status, sort);
  ledger.append(toolbar, scroller);
  deck.append(rail, ledger);
  listenLedgerKeys(rail, view);
  listenLedgerKeys(body, view, row => view.pin(rowTargets.get(row)));

  function updateScope(model) {
    let entries = model.columns.map((entry, index) => ({entry, index}));
    if (pipeline !== 'all') {
      const filtered = entries.filter(({entry}) => batchLaneKind(entry.cycle) === pipeline);
      const excludesBatch = batch && batchLaneKind(batch) !== pipeline &&
        entries.some(({entry}) => entry.cycle === batch);
      if (entries.length && (!filtered.length || excludesBatch)) pipeline = 'all';
      else entries = filtered;
    }
    const definitions = pipeline === 't2_triage' ? TRIAGE_OUTCOMES : CARD_OUTCOMES;
    const identify = pipeline === 't2_triage' ? triageOutcome : outcome;
    const allTiers = view.allTiersVisible();
    const counts = new Map();
    scope = new Map();
    for (const {entry, index} of entries) {
      const {text, shard} = formatBatchHeader(entry.cycle, index);
      const tag = shard === 'triage' ? text.replace(/^TR0?/, 'T') : text;
      const totals = new Map();
      for (const target of entry.targets) {
        if (target.summary || (!allTiers && !view.isCardTierVisible(target))) continue;
        tally(totals, outcome(target));
        tally(counts, identify(target));
      }
      for (const [tier, missing] of Object.entries(entry.summaryCounts ?? {})) {
        if (!allTiers && !view.isCardTierVisible({tier})) continue;
        tally(totals, tier, missing);
        tally(counts, identify({tier}), missing);
      }
      scope.set(entry.cycle, {entry, index, tag, shard, totals});
    }
    if (!counts.has(category)) category = null;
    const segments = [...definitions].filter(([key]) => counts.has(key));
    const sum = [...counts.values()].reduce((total, count) => total + count, 0);
    const makeFilter = () => button('', event => pickCategory(event.currentTarget.dataset.key));
    for (const container of [outcomeBar, chips]) {
      const isBar = container === outcomeBar;
      keyed(container, segments, ([key]) => key, makeFilter, (control, [key, [label, tier]]) => {
        const count = counts.get(key);
        const percentage = (100 * count / sum).toFixed(1);
        control.className = `cl-outcome-${isBar ? 'segment' : 'chip'}`;
        control.dataset.outcome = tier;
        control.title = `${label} · ${COUNT_FORMAT.format(count)} · ${percentage}%`;
        control.setAttribute('aria-label', control.title);
        control.textContent = isBar ? '' : `${label} ${COUNT_FORMAT.format(count)}`;
        if (isBar) control.style.setProperty('--cl-share', count);
      });
    }
    outcomeBar.hidden = chips.hidden = !segments.length;
    keyed(rail, [null, ...[...scope.values()].reverse()], item => item?.entry.cycle ?? '',
      item => item ? button('', event => pickBatch(event.currentTarget.dataset.key), {class: 'cl-rail-batch'}) : allBatches,
      (control, item) => {
        if (!item) return;
        const {entry, tag, shard, totals} = item;
        const summary = [...CARD_OUTCOMES].map(([tier, [label]]) => `${label} ${totals.get(tier) ?? 0}`).join(' · ');
        control.title = `${entry.cycle} · ${summary}`;
        control.setAttribute('aria-label', `${tag} · ${control.title}`);
        const line = node('span', {class: 'cl-rail-line', 'aria-hidden': 'true'});
        line.append(node('span', {class: 'cl-batch-tag', 'data-shard': shard}, tag));
        for (const [glyph, tier, count] of [
          ['◈', 'T3', totals.get('T3') ?? 0],
          ['◆', 'T2', (totals.get('T2') ?? 0) + (totals.get('T1') ?? 0)],
          ['×', 'closed', totals.get('closed') ?? 0],
        ]) line.append(node('span', {class: 'cl-glyph', 'data-outcome': tier}, glyph + COUNT_FORMAT.format(count)));
        const bar = node('span', {class: 'cl-rail-bar', 'aria-hidden': 'true'});
        for (const [tier, count] of totals) {
          const segment = append(bar, 'span', {'data-outcome': tier});
          segment.style.setProperty('--cl-share', count);
        }
        control.replaceChildren(line, bar);
      });
  }

  function makeRow() {
    const row = node('tr', {class: 'cl-ledger-row', tabindex: '-1'});
    for (let index = 0; index < 6; index += 1) append(row, 'td');
    row.children[4].className = 'cl-ledger-depth';
    append(row.children[4], 'span');
    append(row.children[4], 'span', {class: 'cl-depth-track', 'aria-hidden': 'true'});
    row.addEventListener('click', () => {
      row.focus({preventScroll: true});
      view.pin(rowTargets.get(row));
    });
    row.addEventListener('focus', () => setRowTabStop(row));
    view.bindPreview(row, () => rowTargets.get(row));
    return row;
  }

  function setRowTabStop(row) {
    rowTabStop?.setAttribute('tabindex', '-1');
    row?.setAttribute('tabindex', '0');
    rowTabStop = row;
  }

  function update(model) {
    const engineBatch = batchId(view.state.activeBatch);
    if (engineBatch !== lastEngineBatch) {
      // Matrix navigation keeps the other columns in place. The batch rail can narrow the grid.
      restrictMatrixToBatch &&= batch === engineBatch;
      lastEngineBatch = batch = engineBatch;
      visible = null;
      if (batch && pipeline !== 'all' && batchLaneKind(batch) !== pipeline) scope = null;
    }
    const nextTierKey = [...view.tierFilter].join('/');
    if (sourceColumns !== model.columns || !scope || tierKey !== nextTierKey) {
      sourceColumns = model.columns;
      tierKey = nextTierKey;
      updateScope(model);
      visible = null;
    }
    if (!visible) {
      const selectedBatch = scope.has(batch) ? batch : null;
      const allTiers = view.allTiersVisible();
      const identify = pipeline === 't2_triage' ? triageOutcome : outcome;
      const terms = query ? query.split(/\s+/) : [];
      const rows = [];
      visible = [];
      for (const [cycle, {entry, index, tag}] of scope) {
        const targets = entry.targets.filter(target => {
          if ((!allTiers && !view.isCardTierVisible(target)) || (hideT0 && outcome(target) === 'T0') ||
              (category && identify(target) !== category)) return false;
          if (!terms.length) return true;
          const tic = target.tic == null ? '' : `TIC ${target.tic}`;
          const haystack = [targetName(target), target.slug, tic, tag, cycle,
            target.disposition, outcome(target)].join(' ').toLowerCase();
          return terms.every(term => haystack.includes(term));
        });
        if ((!restrictMatrixToBatch || !selectedBatch || cycle === selectedBatch) &&
            (targets.length || cycle === selectedBatch || (!query && !category && !hideT0))) {
          visible.push({...entry, index, targets});
        }
        if (!selectedBatch || cycle === selectedBatch) {
          for (const target of targets) if (!target.summary) rows.push(target);
        }
      }
      rows.sort((a, b) => comparators[sortBy](a, b) || comparators.batch(a, b) || comparators.toi(a, b));
      const maxDepth = rows.reduce((max, row) => Math.max(max, row.depth_ppm ?? 0), 0);
      const focusedRow = document.activeElement?.parentNode === body ? document.activeElement : null;
      keyed(body, rows, cellKey, makeRow, (row, target) => {
        const {tag, shard} = scope.get(target.batch);
        const key = outcome(target);
        rowTargets.set(row, target);
        row.dataset.outcome = key;
        const [name, tic, batchCell, disposition, depth, tmag] = row.children;
        name.title = name.textContent = targetName(target);
        tic.textContent = target.tic ?? '—';
        batchCell.textContent = tag;
        batchCell.title = target.batch;
        batchCell.dataset.shard = shard;
        disposition.title = disposition.textContent = target.disposition ?? key;
        depth.firstElementChild.textContent = formatPpm(target.depth_ppm) ?? '—';
        const fraction = maxDepth > 0 ? Math.max(0, target.depth_ppm ?? 0) / maxDepth : 0;
        depth.lastElementChild.style.setProperty('--cl-depth', `${100 * fraction}%`);
        tmag.textContent = Number.isFinite(target.tmag) ? target.tmag.toFixed(2) : '—';
      });
      if (rowTabStop?.parentNode !== body) setRowTabStop(body.firstElementChild);
      if (focusedRow?.parentNode === body && document.activeElement !== focusedRow) focusedRow.focus({preventScroll: true});
      const label = selectedBatch ? scope.get(selectedBatch).tag : pipeline === 'all' ? 'All pipelines' : CARD_PIPELINES.get(pipeline);
      const message = `${COUNT_FORMAT.format(rows.length)} ${rows.length === 1 ? 'target' : 'targets'} · ${label}`;
      if (status.textContent !== message) status.textContent = message;
      search.setAttribute('aria-label', `Search TOI, TIC, batch, or disposition in ${label}`);
      clearBatch.hidden = !selectedBatch;
      clearBatch.textContent = selectedBatch ? `${label} ×` : '';
      clearBatch.setAttribute('aria-label', selectedBatch ? `Clear batch filter ${label}` : 'Clear batch filter');
      empty.hidden = Boolean(rows.length);
      pressed(hide, hideT0);
      for (const [key, control] of pipelineButtons) pressed(control, pipeline === key);
      for (const control of rail.children) pressed(control, (selectedBatch ?? '') === control.dataset.key);
      for (const container of [outcomeBar, chips]) {
        for (const control of container.children) pressed(control, category === control.dataset.key);
      }
      pinnedKey = undefined;
    }
    const selected = cellKey(view.pinned);
    if (pinnedKey !== selected) {
      pinnedKey = selected;
      for (const row of body.children) {
        row.setAttribute('aria-selected', String(row.dataset.key === selected));
        row.className = row.dataset.key === selected ? 'cl-ledger-row is-selected' : 'cl-ledger-row';
      }
    }
    return visible;
  }

  function resetFilters() {
    pipeline = 'all';
    scope = category = batch = null;
    lastEngineBatch = undefined;
    restrictMatrixToBatch = false;
    hideT0 = false;
    search.value = query = '';
  }

  return {controls, deck, update, resetFilters};
}

function createPunchCard(view, fullUrl) {
  const {compact} = view;
  const fsm = createPunchCardFSM();
  const [el, head] = compact ? [node('div'), null] : panel('Tabula Stellarum', 'Batch Punch Card');
  const well = node('div', {class: 'cl-surface cl-card'});
  const layer = canvas(true);
  const scroll = node('div', {class: 'cl-card-scroll'});
  const grid = group('cl-punch-grid', 'Recorded batch targets');
  const preview = node('p', {class: 'cl-preview'});
  const legend = node('div', {class: 'cl-legend', 'aria-label': 'Outcome legend'});
  for (const [key, [glyph]] of Object.entries(OUTCOMES)) {
    const entry = node('span');
    entry.append(node('b', {class: 'cl-glyph', 'data-outcome': key, 'aria-hidden': 'true'}, glyph), key);
    legend.append(entry);
  }
  legend.append(node('span', {class: 'cl-summary-key'}, 'Dashed cells show counts'));
  const modes = [];
  let viewMode = 'ledger';
  const ledger = compact ? null : createTargetLedger(view, () => {
    view.clearPreview();
    update(view.model, false);
    view.requestPaint();
  });
  let viewButtons;
  if (head) {
    const tools = node('div', {class: 'cl-panel-tools'});
    const switcher = group('cl-mode-switch cl-punch-view', 'Tabula Stellarum view');
    viewButtons = buttons(switcher, ['ledger', 'matrix'], changeView, {label: key => key.toUpperCase()});
    const toggle = node('div', {
      class: 'cl-mode-switch cl-punch-mode', role: 'group', 'aria-label': 'Punch card target history',
    });
    for (const [mode, label, title] of [
      ['deduped', 'UNIQUE', 'Show each TIC once in its authoritative batch'],
      ['all', 'ALL', 'Show historical entries by batch'],
    ]) {
      const control = button(label, () => view.setCardMode(mode), {
        title, 'aria-pressed': String(mode === view.cardMode),
      });
      modes.push([mode, control]);
      toggle.append(control);
    }
    tools.append(legend, switcher, toggle);
    head.append(tools);
  }
  scroll.append(grid);
  well.append(layer, scroll);
  if (ledger) {
    syncVisibility();
    well.append(ledger.deck);
    el.append(ledger.controls);
  }
  el.append(well, preview);
  scroll.addEventListener('scroll', () => {
    if (layer.hidden) return;
    invalidate();
    view.requestPaint();
  }, {passive: true, signal: view.events.signal});
  const cellTargets = new WeakMap();
  const empty = node('p', {}, compact ? 'Waiting for recorded targets.' : 'NO TARGETS');
  let columns = [];
  let revealed = null;
  let geometry;
  let cycle;
  let run;
  let replay;

  function syncVisibility() {
    scroll.hidden = layer.hidden = viewMode !== 'matrix';
    ledger.deck.hidden = viewMode !== 'ledger';
    for (const [mode, control] of viewButtons) pressed(control, mode === viewMode);
  }

  function changeView(mode) {
    if (viewMode === mode) return;
    viewMode = mode;
    view.clearPreview();
    syncVisibility();
    update(view.model, false);
    view.requestPaint();
  }

  function invalidate() { geometry = null; }

  const controls = '.cl-punch-cell, .cl-punch-summary, .cl-batch-button';
  if (!compact) grid.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || !event.target.matches(controls)) return;
    event.preventDefault();
    event.target.focus({preventScroll: true});
  }, {signal: view.events.signal});

  grid.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const key = event.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return;
    const from = event.target;
    if (!from.matches(controls)) return;
    const dx = Number(key === 'ArrowRight') - Number(key === 'ArrowLeft');
    const dy = Number(key === 'ArrowDown') - Number(key === 'ArrowUp');
    let next;
    if (compact) {
      const cells = Array.from(grid.children);
      const index = cells.indexOf(from);
      const rowSize = Math.max(1, Math.floor(grid.clientWidth / (from.getBoundingClientRect().width || 1)));
      next = cells[index + dx + dy * rowSize];
    } else {
      const header = from.matches('.cl-batch-button');
      const column = header ? from.parentElement : from.parentElement.parentElement;
      const col = Array.from(grid.children).indexOf(column);
      const row = header ? 0 : Array.from(from.parentElement.children).indexOf(from) + 1;
      const adjacent = grid.children[col + dx];
      if (adjacent) {
        const [head, cells] = adjacent.children;
        const destination = row + dy;
        if (destination === 0 || (dx && !cells.children.length)) next = head;
        else if (destination > 0) {
          const index = dx ? Math.max(0, Math.min(destination - 1, cells.children.length - 1)) : destination - 1;
          next = cells.children[index];
        }
      }
    }
    if (next) {
      event.preventDefault();
      next.focus({preventScroll: true});
      if (!compact) reveal(next);
      else next.scrollIntoView?.({block: 'nearest', inline: 'nearest'});
    }
  }, {signal: view.events.signal});

  function viewport() {
    const bounds = scroll.getBoundingClientRect();
    const left = bounds.left + scroll.clientLeft;
    const top = bounds.top + scroll.clientTop;
    return {left, top, right: left + scroll.clientWidth, bottom: top + scroll.clientHeight};
  }

  function reveal(cell) {
    const bounds = viewport();
    const rect = cell.getBoundingClientRect();
    const delta = (start, end, min, max) => {
      if (start < min - 1) return start - min;
      if (end > max + 1) return end - max;
      return 0;
    };
    const dx = delta(rect.left, rect.right, bounds.left, bounds.right);
    let dy = 0;
    if (!cell.matches('.cl-batch-button')) {
      const header = cell.parentElement.parentElement.firstElementChild;
      const top = Math.max(bounds.top, header.getBoundingClientRect().bottom);
      dy = delta(rect.top, rect.bottom, top, bounds.bottom);
    }
    if (!dx && !dy) return;
    if (dx) scroll.scrollLeft += dx;
    if (dy) scroll.scrollTop += dy;
    invalidate();
    view.requestPaint();
  }

  function makeCell() {
    const cell = compact && fullUrl ? node('a', {class: 'cl-punch-cell cl-glyph'}) :
      button('', event => {
        const target = cellTargets.get(event.currentTarget);
        if (target) revealed = cellKey(target);
        view.pin(target);
      }, {class: 'cl-punch-cell cl-glyph'});
    view.bindPreview(cell, () => cellTargets.get(cell));
    return cell;
  }

  function updateCell(cell, target) {
    const key = outcome(target);
    cellTargets.set(cell, target);
    cell.setAttribute('class', target.summary ? 'cl-punch-summary cl-glyph' : 'cl-punch-cell cl-glyph');
    cell.textContent = OUTCOMES[key][0];
    cell.dataset.outcome = key;
    const transitions = targetTransitions(target);
    const lane = batchLaneKind(target.batch);
    cell.dataset.lane = lane;
    cell.dataset.upgraded = String(transitions.some(step => step.from_tier !== step.to_tier));
    const trail = transitions.map(transitionLabel).join(' / ');
    const label = [targetLabel(target), target.summary ? 'Batch count only' : trail].filter(Boolean).join(' · ');
    cell.setAttribute('aria-label', label);
    cell.title = label;
    if (compact && fullUrl) {
      const url = new URL(fullUrl);
      url.hash = formatDeepLink({
        run: runId(view.state.activeRun), batch: target.batch || undefined, target: target.slug,
        mode: isLive(view.state) ? 'live' : 'replay',
      });
      cell.href = url.href;
    } else {
      pressed(cell, cellKey(view.pinned) === cellKey(target));
    }
  }

  function update(model, batchArrived) {
    invalidate();
    const cursorBatch = batchId(view.state.activeBatch);
    const isReplay = !isLive(view.state);
    const selectedBatch = isReplay ? cursorBatch : view.pinned?.batch || cursorBatch;
    const activeCycle = cursorBatch || model.columns.at(-1)?.cycle || null;
    const activeRun = runId(view.state.activeRun);
    if (activeCycle !== cycle || activeRun !== run || isReplay !== replay) {
      fsm.onBatchChange(activeCycle, isReplay, batchArrived);
      cycle = activeCycle;
      run = activeRun;
      replay = isReplay;
    } else if (batchArrived) {
      fsm.onBatchChange(activeCycle, isReplay, true);
    }
    let pinnedCell;
    if (compact) {
      const targets = isReplay ? model.targets : model.targets.slice().reverse();
      keyed(grid, targets, cellKey, makeCell, updateCell);
      columns = [Array.from(grid.children)];
    } else {
      for (const [mode, control] of modes) control.setAttribute('aria-pressed', String(mode === view.cardMode));
      keyed(grid, ledger.update(model), col => col.cycle, () => {
        const col = node('div', {class: 'cl-punch-column'});
        const header = button('', () => {
          const cycle = col.dataset.key;
          view.selectBatch(cycle);
        }, {class: 'cl-batch-button'});
        col.append(header, node('div'));
        return col;
      }, (col, entry) => {
        const [header, cells] = col.children;
        const fmt = formatBatchHeader(entry.cycle, entry.index);
        header.textContent = fmt.text;
        header.title = fmt.shard === 'triage' ? fmt.aria : entry.cycle;
        header.dataset.shard = fmt.shard;
        header.setAttribute('aria-label', fmt.aria);
        pressed(header, entry.cycle === selectedBatch);
        header.dataset.current = String(entry.cycle === activeCycle);
        keyed(cells, entry.targets, cellKey, makeCell, (cell, target) => {
          updateCell(cell, target);
          if (cell.getAttribute('aria-pressed') === 'true') pinnedCell = cell;
        });
      });
      columns = Array.from(grid.children, col => Array.from(col.lastElementChild.children));
    }
    if (grid.childElementCount) empty.remove();
    else if (!empty.parentNode) scroll.append(empty);
    const selected = view.pinned;
    const id = cellKey(selected);
    if (!pinnedCell) revealed = null;
    else if (!layer.hidden && id !== revealed) {
      reveal(pinnedCell);
      revealed = id;
    }
  }

  function updatePreview(current, hoveredCell) {
    const idle = compact ? 'Select a target to open it in the observatory.' : '—';
    const label = current ? targetLabel(current, compact) : idle;
    if (preview.textContent !== label) preview.textContent = label;
    const title = current ? label : '';
    if (preview.title !== title) preview.title = title;
    fsm.setHoverCell(cellKey(hoveredCell));
    fsm.setPinnedCell(cellKey(view.pinned));
  }

  function measure(p) {
    const {left, top} = p.bounds;
    const bounds = viewport();
    const clip = {left: bounds.left - left, top: bounds.top - top,
      right: bounds.right - left, bottom: bounds.bottom - top};
    const local = el => localRect(el, p.bounds);
    const headers = compact ? [] : Array.from(grid.children, (col, colIndex) => ({
      ...local(col.firstElementChild),
      active: col.dataset.key === cycle,
      cellCount: columns[colIndex]?.length ?? 0,
    }));
    const headerBottom = Math.max(clip.top, ...headers.map(h => h.y + h.height));
    const cells = [];
    for (const [colIndex, column] of columns.entries()) {
      const header = headers[colIndex];
      if (header && (header.x + header.width <= clip.left || header.x >= clip.right)) continue;
      for (const [rowIndex, cell] of column.entries()) {
        const rect = local(cell);
        if (rect.x + rect.width <= clip.left || rect.x >= clip.right ||
            rect.y + rect.height <= headerBottom || rect.y >= clip.bottom) continue;
        const target = cellTargets.get(cell);
        cells.push({...rect, colIndex, rowIndex, key: cellKey(target), active: target.batch === cycle, summary: target.summary,
          outcome: cell.dataset.outcome});
      }
    }
    return {headers, headerBottom, cells, clip};
  }

  function paint(colors) {
    if (layer.hidden) return;
    if (geometry && geometry.p.dpr !== Math.min(window.devicePixelRatio || 1, 2)) geometry = null;
    if (!geometry) {
      const p = surface(layer, 2);
      if (!p) return;
      geometry = {p, ...measure(p)};
    }
    if (!well.hasAttribute('data-drawn')) well.setAttribute('data-drawn', '');
    const {p, headers, headerBottom, cells, clip} = geometry;
    const {ctx} = p;
    if (compact) fill(p, 0, 0, p.width, p.height, colors.well);
    else ctx.clearRect(0, 0, p.width, p.height);
    const clipTop = Math.ceil(headerBottom * p.sy) / p.sy;
    ctx.save?.();
    ctx.beginPath?.();
    ctx.rect?.(clip.left, clipTop, clip.right - clip.left, Math.max(0, clip.bottom - clipTop));
    ctx.clip?.();
    for (const {x, y, width, height, active, cellCount} of headers) {
      if (height <= 0 || x + width <= 0 || x >= p.width) continue;
      const top = Math.max(clipTop, y + height);
      if (active) {
        const colHeight = cellCount > 0 ? Math.min(p.height - top, cellCount * height) : Math.min(p.height - top, height);
        if (colHeight > 0) {
          ctx.globalAlpha = .07;
          fill(p, x, top, width, colHeight, colors.mint);
          ctx.globalAlpha = 1;
          fill(p, x, top, width, 1, colors.mint);
        }
        if (cellCount === 0 && top + height <= p.height) {
          ctx.globalAlpha = .72;
          text(p, '···', x + width / 2, top + height / 2, 11, colors.mint, colors.font, 'center');
          ctx.globalAlpha = 1;
        }
      }
    }
    const {hoverCell, pinnedCell} = fsm.getState();
    for (const {x, y, width, height, colIndex, rowIndex, key, active, outcome, summary} of cells) {
      if (summary) continue;
      const [glyph, color] = OUTCOMES[outcome];
      const {glow, wave, pulse} = fsm.getCellEffect(colIndex, rowIndex, key, active);
      const ink = colors[color];
      fill(p, x + width - 1, y, 1, height, colors.grid);
      fill(p, x, y + height - 1, width, 1, colors.grid);
      ctx.globalAlpha = .10 + .5 * glow;
      fill(p, x + 2, y + 2, width - 4, height - 4, ink);
      ctx.globalAlpha = .45 + .55 * Math.max(wave, pulse);
      fill(p, x + 3, y + height - 4, width - 6, 1, ink);
      ctx.globalAlpha = 1;
      text(p, glyph, x + width / 2, y + height / 2, 12, ink, colors.font, 'center');
      if (key === hoverCell || key === pinnedCell) {
        ctx.globalAlpha = glow;
        for (const [left, direction] of [[x + 2, 1], [x + width - 3, -1]]) {
          fill(p, left + Math.min(0, direction * 4), y + 2, 5, 1, colors.ink);
          fill(p, left + Math.min(0, direction * 4), y + height - 3, 5, 1, colors.ink);
          fill(p, left, y + 2, 1, 4, colors.ink);
          fill(p, left, y + height - 6, 1, 4, colors.ink);
        }
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore?.();
  }

  function resetReveal() { revealed = null; }

  function focusBatch(cycle) {
    const findHeader = () => Array.from(grid.children).find(column => column.dataset.key === cycle)?.firstElementChild;
    changeView('matrix');
    if (!findHeader()) {
      ledger.resetFilters();
      update(view.model, false);
      view.requestPaint();
    }
    const header = findHeader();
    if (!header) return;
    header.focus({preventScroll: true});
    reveal(header);
  }

  return {el, head, surface: well, fsm, update, updatePreview, invalidate, resetReveal, focusBatch, paint};
}

function workerDetail(worker, stage = worker.stage) {
  if (worker?.stage === 'idle') return STAGE_IDLE_DETAIL.idle;
  const hasCoords = Number.isFinite(worker?.ra_deg) && Number.isFinite(worker?.dec_deg);
  const coordText = hasCoords
    ? `${worker.ra_deg.toFixed(1)}°, ${worker.dec_deg >= 0 ? '+' : ''}${worker.dec_deg.toFixed(1)}°`
    : '';
  if (worker?.target) return coordText ? `${worker.target} · ${coordText}` : worker.target;
  return TRIAGE_STAGE_DETAIL[stage] || STAGE_IDLE_DETAIL[stage] || 'Active worker lane';
}

function stageColumn(stage) {
  return Object.hasOwn(TRIAGE_STAGE_COLUMN, stage)
    ? TRIAGE_STAGE_COLUMN[stage] : STAGES.findIndex(([id]) => id === stage);
}

function createBus(view) {
  const fsm = createBusFSM();
  const [el, head] = panel('Ductus Sidereus', 'ASCII Instrument Bus');
  const clear = button('Clear lane filter', () => view.navigate(() => view.engine.filterWorker(null)));
  head.append(clear);
  const subtitle = node(
    'p',
    {class: 'cl-bus-sub'},
    'Select a worker lane to filter recorded targets on the sky map.',
  );
  const well = node('div', {class: 'cl-surface cl-bus'});
  const layer = canvas(true);
  const grid = node('div', {class: 'cl-bus-grid cl-bus-head', 'aria-hidden': 'true'});
  const lanes = node('div', {class: 'cl-bus-rows'});
  const empty = node('p', {class: 'cl-caption'}, 'NO ACTIVE WORKERS');
  grid.append(
    node('span', {title: 'Active worker lane and current target'}, 'LANE / TARGET'),
    ...STAGES.map(([, name, desc], i) => {
      const triage = TRIAGE_STAGES[i];
      const title = triage === 'deliver' ? desc : `${name} · ${desc} / ${TRIAGE_STAGE_LABEL[triage]} · ${TRIAGE_STAGE_DETAIL[triage]}`;
      return node('span', {title}, BUS_HEADINGS[i]);
    }),
  );
  well.append(layer, grid, lanes);
  el.append(subtitle, well, empty);
  let geometry;

  function invalidate() { geometry = null; }

  function update(model, batchCount, metrics) {
    invalidate();
    const selectedLane = view.state.selectedWorkerLane;
    empty.hidden = model.workers.length > 0;
    clear.hidden = selectedLane == null;
    fsm.updateWorkers(model.workers, selectedLane, batchCount, metrics);
    keyed(lanes, model.workers, worker => worker.lane, () => {
      const row = button('', () => {
        const lane = Number(row.dataset.key);
        view.navigate(() => view.engine.filterWorker(view.state.selectedWorkerLane === lane ? null : lane));
      }, {class: 'cl-lane cl-bus-grid'});
      const title = node('span', {class: 'cl-lane-label'});
      title.append(node('strong'), node('span'));
      row.append(title, ...STAGES.map(([, name, desc]) => node('span', {
        class: 'cl-register', 'aria-hidden': 'true', title: `${name} · ${desc}`,
      })));
      return row;
    }, (row, worker) => {
      const stage = stageColumn(worker.stage);
      const laneKind = worker.lane_kind;
      const triage = laneKind === 't2_triage';
      const badge = LANE_BADGES[laneKind];
      const triageStage = TRIAGE_STAGES[stage] ?? worker.stage;
      const label = triage ? TRIAGE_STAGE_LABEL[triageStage] :
        STAGES[stage]?.[1] ?? TRIAGE_STAGE_LABEL[worker.stage];
      const stageDesc = triage ? TRIAGE_STAGE_DETAIL[triageStage] : STAGES[stage]?.[2];
      const detail = workerDetail(worker, triage ? triageStage : worker.stage);
      row.dataset.laneKind = laneKind;
      row.setAttribute('aria-label', [`Lane ${worker.lane}`, badge, label, detail].filter(Boolean).join(' · '));
      row.title = [badge, label, detail, stageDesc === detail ? null : stageDesc].filter(Boolean).join(' · ');
      pressed(row, selectedLane === worker.lane);
      const [title, ...registers] = row.children;
      const laneTitle = `L${String(worker.lane).padStart(2, '0')} · ${label}`;
      if (badge) title.firstElementChild.replaceChildren(
        node('span', {class: 'cl-lane-stage'}, laneTitle), node('b', {class: 'cl-lane-badge'}, badge));
      else title.firstElementChild.textContent = laneTitle;
      title.lastElementChild.textContent = detail;
      for (const [i, register] of registers.entries()) {
        const stageId = TRIAGE_STAGES[i];
        register.title = triage ? `${TRIAGE_STAGE_LABEL[stageId]} · ${TRIAGE_STAGE_DETAIL[stageId]}` :
          `${STAGES[i][1]} · ${STAGES[i][2]}`;
        register.dataset.lit = String(i <= stage);
        register.dataset.current = String(i === stage);
      }
    });
  }

  function paint(colors) {
    const p = view.surface(layer);
    if (!p) return;
    if (!well.hasAttribute('data-drawn')) well.setAttribute('data-drawn', '');
    const {ctx, width, height} = p;
    if (!geometry) {
      const origin = layer.getBoundingClientRect();
      const rect = el => localRect(el, origin);
      geometry = Array.from(lanes.children, row => ({
        ...rect(row), pressed: row.getAttribute('aria-pressed') === 'true',
        registers: Array.from(row.children).slice(1).map(el => ({...rect(el), lit: el.dataset.lit === 'true'})),
      }));
    }
    fsm.paint(ctx, width, height, {
      colors, lanesRects: geometry, workers: view.model.workers, selectedLane: view.state.selectedWorkerLane,
      transparent: true,
    });
  }

  return {el, head, surface: well, fsm, update, invalidate, paint};
}

function createAstrolabe(view) {
  const fsm = createAstrolabeFSM();
  const [el, head] = panel('Sphaera Caelestis', 'Celestial Astrolabe');
  const modeSwitch = group('cl-mode-switch cl-sky-mode-switch', 'Sky projection', {'data-view': 'polar'});
  const setProjection = next => {
    fsm.setViewMode(next);
    updateMode();
    view.requestPaint();
  };
  const radarMode = button('2D RADAR', () => setProjection('polar'), {
    'data-view': 'polar',
    'aria-label': '2D polar radar view',
    title: 'Switch to 2D polar radar',
  });
  const globeMode = button('3D GLOBE', () => setProjection('globe'), {
    'data-view': 'globe',
    'aria-label': '3D celestial globe view',
    title: 'Switch to 3D celestial globe',
  });
  modeSwitch.append(radarMode, globeMode);

  const zoomGroup = group('cl-sky-zoom', 'Astrolabe zoom and reset');
  const zoom = factor => {
    if (factor) fsm.zoomBy(factor);
    else fsm.resetView();
    updateZoomControls();
    view.requestPaint();
  };
  const zoomOutBtn = button('−', () => zoom(1 / 1.25), {'aria-label': 'Zoom out astrolabe', title: 'Zoom out'});
  const zoomInBtn = button('+', () => zoom(1.25), {'aria-label': 'Zoom in astrolabe', title: 'Zoom in'});
  const resetBtn = button('RESET', () => zoom(), {
    class: 'cl-sky-reset', 'aria-label': 'Reset astrolabe view', title: 'Reset zoom and orientation',
  });
  zoomGroup.append(zoomOutBtn, zoomInBtn, resetBtn);

  const tools = node('div', {class: 'cl-panel-tools cl-sky-tools'});
  const filters = group('cl-tier-filters', 'Plotted target tiers');
  const tierButtons = buttons(filters, ['ALL', ...SKY_TIERS], view.toggleTier, {
    label: tier => tier.toUpperCase(), attrs: tier => ({'data-tier': tier}),
  });
  const well = node('div', {class: 'cl-surface cl-sky'});
  const plate = canvas();
  const hint = node('span', {class: 'cl-well-label cl-sky-hint', 'aria-hidden': 'true'}, 'Scroll to zoom · Drag to orbit');
  const tooltip = node('span', {class: 'cl-sky-tooltip', hidden: '', 'aria-hidden': 'true'});
  const foot = node('div', {class: 'cl-sky-foot'});
  const picker = node('select', {class: 'cl-sky-select', 'aria-label': 'Sky target'});
  const emptyOption = node('option', {value: '', disabled: ''}, 'TARGET // —');
  const choices = node('optgroup', {label: 'Plotted targets'});
  const position = node('span', {class: 'cl-coordinates'});
  picker.append(emptyOption, choices);
  well.append(plate, hint, tooltip);
  tools.append(modeSwitch, zoomGroup, filters);
  head.append(tools);
  foot.append(picker, position);
  el.append(well, foot);
  let targets = [];
  let plotted = [];

  function updateMode() {
    const globe = fsm.getState().viewMode === 'globe';
    modeSwitch.dataset.view = globe ? 'globe' : 'polar';
    pressed(radarMode, !globe);
    pressed(globeMode, globe);
    updateZoomControls();
  }

  function updateZoomControls() {
    const s = fsm.getState();
    const goalZoom = Number.isFinite(s.goalZoom) ? s.goalZoom : 1;
    const activeZoom = Number.isFinite(s.zoom) ? s.zoom : goalZoom;
    zoomOutBtn.disabled = goalZoom <= 1.001;
    zoomInBtn.disabled = goalZoom >= 4.499;
    const action = s.viewMode === 'globe' ? 'Drag to orbit' : 'Drag to rotate';
    hint.textContent = activeZoom > 1.02
      ? `${activeZoom.toFixed(1)}× · Scroll to zoom · ${action}`
      : `Scroll to zoom · ${action}`;
  }

  function closest(x, y) {
    const target = fsm.pickTarget(x, y);
    return target && view.isTierVisible(target) ? target : null;
  }

  bindCanvasPointer(plate, well, fsm, view, {
    hover(x, y) {
      const target = x == null ? null : closest(x, y);
      if (target) well.setAttribute('data-point', '');
      else well.removeAttribute('data-point');
      view.preview(plate, target);
    },
    select: (x, y) => view.pin(closest(x, y)),
  });
  well.addEventListener('wheel', event => {
    event.preventDefault();
    const delta = Number.isFinite(event.deltaY) ? event.deltaY : 0;
    if (!delta) return;
    const clamped = Math.max(-120, Math.min(120, delta));
    zoom(Math.exp(-clamped * 0.0024));
  }, {passive: false, signal: view.events.signal});
  picker.addEventListener('change', () => view.pin(targets.find(target => cellKey(target) === picker.value)));
  updateMode();

  function update(model) {
    for (const [tier, control] of tierButtons) {
      const enabled = tier === 'ALL' ? view.allTiersVisible() : view.tierFilter.has(tier);
      pressed(control, enabled);
    }
    targets = model.visible.filter(target => view.isTierVisible(target) &&
      Number.isFinite(target.ra_deg) && Number.isFinite(target.dec_deg));
    keyed(choices, targets, cellKey, () => node('option'), (option, target) => {
      const value = cellKey(target);
      const label = `[${batchTag(model, target.batch)}] ${targetLabel(target)}`;
      if (option.value !== value) option.value = value;
      if (option.textContent !== label) option.textContent = label;
    });
    let hint = 'TARGET // —';
    if (!targets.length) {
      if (!view.allTiersVisible()) hint = 'No plotted targets';
      else if (model.worker) hint = 'No recorded targets for this lane';
    }
    emptyOption.textContent = hint;
  }

  function updatePreview(target, hovered) {
    const pinned = view.pinned;
    const recorded = pinned && !pinned.summary ? view.model.authoritative.get(targetIdentity(pinned)) ?? pinned : null;
    const locked = recorded && view.isTierVisible(recorded) ? recorded : null;
    plotted = Object.freeze(locked && !targets.some(row => cellKey(row) === cellKey(locked)) ? [...targets, locked] : targets);
    picker.disabled = !targets.length;
    const currentKey = cellKey(locked);
    const value = targets.some(row => cellKey(row) === currentKey) ? currentKey : '';
    if (picker.value !== value) picker.value = value;
    fsm.setLockedTarget(locked);
    position.title = position.textContent = target && view.isTierVisible(target) ? coordinates(target) : 'ICRS J2015.5';
    tooltip.hidden = !hovered || hovered.summary || !view.isTierVisible(hovered);
    if (!tooltip.hidden) tooltip.textContent = `[${batchTag(view.model, hovered.batch)}] ${targetName(hovered)} · ${hovered.tier}`;
  }

  function paint(colors, hovered) {
    updateZoomControls();
    const p = view.surface(plate);
    if (p) fsm.paint(p.ctx, p.width, p.height, {
      colors, targets: plotted, workers: view.model.workers, hovered, selectedLane: view.state.selectedWorkerLane,
      frameLabel: frameLabel(view.state), transparent: true,
    });
  }

  return {el, head, surface: well, fsm, update, updatePreview, paint};
}

function readouts(parent, className, labels) {
  return labels.map(label => {
    const cell = append(parent, 'div', {class: className});
    append(cell, 'dt', {}, label);
    return append(cell, 'dd');
  });
}

function createInspector(view) {
  const fsm = createTransitFSM();
  const [el, head] = panel('Transitus Lucis', 'Transit Simulator', 'cl-inspector');
  el.setAttribute('tabindex', '-1');
  const tools = node('div', {class: 'cl-panel-tools'});
  const steps = group('cl-step', 'Step through targets');
  const prev = button('←', () => view.stepTarget(-1), {'aria-label': 'Previous target'});
  const next = button('→', () => view.stepTarget(1), {'aria-label': 'Next target'});
  const modes = {hybrid: 'HYBRID', ascii: 'ASCII 3D', stipple: 'STIPPLE'};
  const mode = button('HYBRID', () => {
    fsm.cycleRenderMode();
    updateMode();
    view.requestPaint();
  }, {title: 'Cycle transit rendering mode'});
  const follow = button('UNPIN / FOLLOW LATEST', () => {
    view.unpin();
    el.focus({preventScroll: true});
  }, {class: 'cl-follow', hidden: ''});
  const well = node('div', {class: 'cl-surface cl-silhouette'});
  const plate = canvas();
  const titleRow = node('div', {class: 'cl-inspector-title-row', hidden: ''});
  const title = node('h3');
  const batch = node('p', {class: 'cl-target-batch', hidden: ''});
  const trail = node('span', {class: 'cl-target-transitions', hidden: ''});
  const source = node('p', {class: 'cl-target-source', hidden: ''});
  const summaryNote = node('p', {class: 'cl-summary-note', hidden: ''});
  const foot = node('div', {class: 'cl-inspector-foot'});
  const caption = node('p', {class: 'cl-caption'});
  const starModel = node('p', {class: 'cl-caption cl-star-model', hidden: ''});
  const measurements = node('dl', {class: 'cl-measurements'});
  const fields = ['Transit depth', 'Event time', 'Coordinates', 'Original tier', 'Disposition', 'Archive', 'Tmag', 'Period'];
  const values = readouts(measurements, 'cl-measurement', fields);
  const archive = node('a', {target: '_blank', rel: 'noopener noreferrer'}, 'Source record ↗');

  function updateMode() {
    mode.textContent = modes[fsm.getState().renderMode] || modes.hybrid;
    mode.setAttribute('aria-label', `Transit rendering mode · ${mode.textContent}. Cycle mode`);
  }

  updateMode();
  steps.append(prev, next);
  tools.append(mode, steps, follow);
  head.append(tools);
  well.append(plate, summaryNote);
  titleRow.append(title, trail);
  const readout = node('div', {class: 'cl-inspector-readout'});
  foot.append(caption, starModel);
  readout.append(source, titleRow, batch, measurements, foot);
  el.append(well, readout);
  bindCanvasPointer(plate, well, fsm, view);
  el.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      view.stepTarget(event.key === 'ArrowLeft' ? -1 : 1);
    }
  });

  function updateFoot(label) {
    caption.textContent = label;
    foot.hidden = caption.hidden && starModel.hidden;
    foot.title = [caption, starModel].filter(item => !item.hidden).map(item => item.textContent).join(' · ');
  }

  function update(target, selection) {
    prev.disabled = !view.adjacentTarget(-1);
    next.disabled = !view.adjacentTarget(1);
    follow.hidden = !view.pinned;
    follow.textContent = isLive(view.state) ? 'UNPIN / FOLLOW LATEST' : 'UNPIN';
    title.textContent = target ? targetName(target) : '';
    titleRow.hidden = title.hidden = !target;
    batch.hidden = source.hidden = !target;
    const transitions = target ? targetTransitions(target) : [];
    const trailText = transitions.map(transitionLabel).join(' / ');
    trail.hidden = !transitions.length;
    trail.textContent = trailText;
    if (trailText) trail.setAttribute('title', trailText);
    else trail.removeAttribute('title');
    measurements.hidden = !target || Boolean(target.summary);
    summaryNote.hidden = !target?.summary;
    plate.hidden = Boolean(target?.summary);
    mode.disabled = plate.hidden;
    fsm.setTarget(target?.summary ? null : target ?? null);
    const {star, certainty} = fsm.getState();
    starModel.hidden = !star;
    const modelLabel = certainty?.state === 'null' ? certainty.status :
      certainty?.showCompanion ? certainty.label : 'No companion modeled';
    starModel.title = starModel.textContent = star ? `Visual star model · ${star.spectralClass}-type · ${modelLabel}` : '';
    caption.hidden = Boolean(certainty && !certainty.showCompanion);
    if (!target) {
      updateFoot('NO TARGET');
      return;
    }
    const tag = batchTag(view.model, target.batch);
    batch.title = batch.textContent = tag === target.batch ? tag : `${tag} · ${target.batch}`;
    const readout = {latest: 'LATEST LIVE TARGET', pinned: 'PINNED', hover: 'PREVIEW'};
    source.title = source.textContent = selection === 'latest' ? `${readout.latest} · ${tag}` : readout[selection];
    source.dataset.selection = selection;
    if (target.summary) {
      title.textContent = 'Batch summary';
      const key = outcome(target);
      const total = view.model.columns.find(column => column.cycle === target.batch)?.counts?.[key];
      const count = Number.isInteger(total) ? ` · ${total} in batch` : '';
      updateFoot(`${outcomeLabel(key)}${count}`);
      summaryNote.textContent = 'This cell represents a batch outcome count. The feed provides no target ID, coordinates, or individual photometry for this entry.';
      return;
    }
    const depth = formatPpm(target.depth_ppm);
    const err = formatPpm(target.depth_err_ppm);
    values[0].textContent = depth == null ? 'Unavailable' : `${depth}${err == null ? '' : ' ± ' + err} ppm`;
    values[1].textContent = Number.isFinite(target.event_bjd) ?
      `${target.event_bjd.toFixed(4)} ${target.time_scale || 'BJD_TDB'}` : 'Unavailable';
    values[2].textContent = coordinates(target);
    values[3].textContent = target.prior_tier || transitions[0]?.from_tier || target.tier || 'Unavailable';
    values[4].textContent = target.disposition || 'Unavailable';
    const archiveUrl = safeUrl(target.source_url);
    if (archiveUrl) {
      archive.href = archiveUrl.href;
      archive.textContent = archiveUrl.hostname === 'exofop.ipac.caltech.edu' ? 'ExoFOP ↗' : 'Source record ↗';
      if (archive.parentNode !== values[5]) values[5].replaceChildren(archive);
    } else {
      values[5].textContent = 'Unavailable';
    }
    for (const [index, value, unit] of [[6, target.tmag, ' mag'], [7, target.period_days, ' d']]) {
      values[index].parentNode.hidden = !Number.isFinite(value);
      values[index].textContent = Number.isFinite(value) ?
        value.toLocaleString('en-US', {maximumSignificantDigits: 6}) + unit : '';
    }
    for (const dd of values) dd.title = dd.textContent;
    updateFoot(target.depth_ppm > 0 ? '√δ DISK MODEL' : 'POSITIVE DEPTH REQUIRED');
  }

  function paint(colors, target) {
    if (plate.hidden) return;
    const p = view.surface(plate);
    if (p) fsm.paint(p.ctx, p.width, p.height, {colors, target, transparent: true});
  }

  return {el, head, surface: well, fsm, update, paint};
}

function createToolbar(view) {
  const el = group('cl-toolbar', 'Observatory playback');
  const controls = node('div', {class: 'cl-controls'});
  const rocker = group('cl-badge cl-mode-switch', 'Telemetry channel');
  const liveTab = button('LIVE', () => {
    view.audio?.playSwitchClick(true);
    view.navigate(() => view.engine.goLive());
  });
  const replayTab = button('REPLAY', () => {
    view.audio?.playSwitchClick(false);
    if (isLive(view.state)) view.navigate(() => view.engine.pause());
  });
  rocker.append(liveTab, replayTab);
  const cupolaBtn = button('3D CUPOLA', () => {
    view.audio?.playSwitchClick(true);
    view.toggleCupola?.();
  }, {class: 'cl-cupola-toggle', 'aria-pressed': 'false', 'aria-label': 'Open 3D space observatory'});
  const play = button('▶', () => {
    view.audio?.playSwitchClick(!playing(view.state));
    view.navigate(() => playing(view.state) ? view.engine.pause() : view.engine.playReplay());
  }, {class: 'cl-play'});
  const speed = group('cl-speed', 'Replay speed');
  const rates = buttons(speed, [1, 5, 20, 60], mult => {
    view.audio?.playSwitchClick(true);
    view.navigate(() => view.engine.setSpeed(mult));
  }, {label: mult => `${mult}x`});
  const run = node('label', {class: 'cl-run'}, 'Run');
  const select = node('select');
  const scrub = node('div', {class: 'cl-scrub'});
  const slider = node('input', {type: 'range', min: '0', max: '0', step: '1', value: '0', 'aria-label': 'Replay frame'});
  const track = node('div', {class: 'cl-track'});
  const progress = node('progress', {max: '1', value: '0', 'aria-hidden': 'true'});
  const frame = node('span', {class: 'cl-frame', 'aria-hidden': 'true'});
  const health = node('div', {class: 'cl-health'});
  const healthBadge = node('span', {class: 'cl-badge'});
  const clock = node('time', {'aria-label': 'Current UTC time'});
  const waveform = canvas();
  const security = node('span', {class: 'cl-signature'});
  const integrity = node('div', {class: 'cl-integrity'});
  const kofiCupSvg = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="none">' +
    '<path d="M3 6.5h10.5v5.2a3.8 3.8 0 0 1-3.8 3.8H6.8A3.8 3.8 0 0 1 3 11.7V6.5Z" stroke="#ffc275" stroke-width="1.6"/>' +
    '<path d="M13.5 7.5h1.9a2.1 2.1 0 0 1 0 4.2h-1.9" stroke="#ffc275" stroke-width="1.5"/>' +
    '<path d="M8.25 12.6c-1.35-.9-2.25-1.7-2.25-2.65a1.3 1.3 0 0 1 2.25-.85 1.3 1.3 0 0 1 2.25.85c0 .95-.9 1.75-2.25 2.65Z" fill="#86edc6"/>' +
    '<path d="M5.8 3.8c.4-.7.4-1.3 0-2M8.8 3.8c.4-.7.4-1.3 0-2" stroke="#ffc275" stroke-width="1.2" stroke-linecap="round"/>' +
    '</svg>',
  );
  const kofiLink = node('a', {
    class: 'cl-kofi-link',
    href: 'https://ko-fi.com/O5O5YFZ0W',
    target: '_blank',
    rel: 'noopener noreferrer',
    'aria-label': 'Support Cygnus Observatory on Ko-fi',
    title: 'Support Cygnus Observatory on Ko-fi',
  });
  const kofiIcon = node('img', {
    class: 'cl-kofi-icon',
    width: '18',
    height: '18',
    src: kofiCupSvg,
    alt: '',
    'aria-hidden': 'true',
  });
  const kofiLabel = node('span', {class: 'cl-kofi-label'}, 'KO-FI · SUPPORT');
  kofiLink.append(kofiIcon, kofiLabel);
  const xo = button('XO', () => view.openXo(), {class: 'cl-xo-toggle', 'aria-label': 'Open Ava Crescentia’s welcome card'});
  const wiki = button('WIKI', event => {
    event.currentTarget.focus();
    view.openWiki();
  }, {
    class: 'cl-wiki-toggle', 'aria-label': 'Open Observatory Wiki & Field Guide',
    'aria-haspopup': 'dialog', 'aria-keyshortcuts': 'W', title: 'Open Observatory Wiki (W)',
  });
  let scrubbing = false;
  let pointer = false;
  let clockSecond = -1;
  let runOptions = new Map();

  run.append(select);
  track.append(progress, slider);
  scrub.append(track, frame);
  integrity.append(healthBadge, security);
  health.append(clock, waveform, integrity, kofiLink);
  controls.append(rocker, cupolaBtn, play, speed, run, xo, wiki);
  el.append(controls, scrub, health);

  select.addEventListener('change', () => view.navigate(() => {
    view.clearPin();
    if (view.state.selectedWorkerLane != null) view.engine.filterWorker(null);
    const option = runOptions.get(select.value);
    if (option?.history) view.engine.selectRun(option.id);
    else if (option?.live) view.engine.selectLiveFrame(option.id, {live: true});
    else if (option?.id === 'v7') view.engine.goLive();
  }));

  function begin() {
    if (scrubbing && view.state.cursorMode === 'SCRUB') return;
    pointer = false;
    scrubbing = true;
    view.navigate(() => view.engine.beginScrub());
  }

  function end() {
    const active = scrubbing && view.state.cursorMode === 'SCRUB';
    pointer = false;
    scrubbing = false;
    if (active) view.navigate(() => view.engine.endScrub());
  }

  slider.addEventListener('pointerdown', () => {
    begin();
    pointer = true;
  });
  slider.addEventListener('input', () => {
    begin();
    view.engine.scrubTo(Number(slider.value));
  });
  slider.addEventListener('change', () => { if (!pointer) end(); });
  slider.addEventListener('blur', end);
  for (const event of ['pointerup', 'pointercancel']) window.addEventListener(event, end, {signal: view.events.signal});
  slider.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      view.navigate(() => view.engine.stepFrame(event.key === 'ArrowLeft' ? -1 : 1));
    }
  });

  function update() {
    const state = view.state;
    if (state.cursorMode !== 'SCRUB') {
      scrubbing = false;
      pointer = false;
    }
    const live = isLive(state);
    rocker.dataset.mode = live ? 'live' : 'replay';
    pressed(liveTab, live);
    pressed(replayTab, !live);
    const running = playing(state);
    play.textContent = running ? '❚❚' : '▶';
    play.setAttribute('aria-label', running ? 'Pause replay' : 'Play replay');
    play.disabled = !running && state.frameCount < 2;
    for (const [mult, control] of rates) {
      pressed(control, mult === state.replaySpeed);
    }
    const runs = new Map(list(state.runs).map(entry => [runId(entry), entry]));
    const currentRun = runId(state.activeRun);
    const ids = new Set(['v6', 'pre-v6', 'v7', ...runs.keys()]);
    if (currentRun) ids.add(currentRun);
    runOptions = new Map();
    for (const id of ids) {
      const entry = runs.get(id);
      const hasBoth = entry?.history && entry.live;
      const fallbackLive = id === 'v7' && !entry;
      runOptions.set(id, {
        id, history: entry?.history, live: entry?.live && !hasBoth,
        label: (entry?.live && !hasBoth) || fallbackLive ? id + ' live' : id,
        title: entry?.title, disabled: !fallbackLive && !entry && id !== currentRun,
      });
      if (hasBoth) runOptions.set(id + ':live', {id, live: true, label: id + ' live'});
    }
    keyed(select, [...runOptions], ([key]) => key, () => node('option'), (option, [key, entry]) => {
      option.value = key;
      option.textContent = entry.label;
      option.title = entry.title || '';
      option.disabled = Boolean(entry.disabled);
    });
    const liveKey = currentRun + ':live';
    select.value = !state.usingHistory && runOptions.has(liveKey) ? liveKey : currentRun || (live ? 'v7' : '');
    slider.disabled = !state.frameCount;
    slider.max = String(Math.max(0, state.frameCount - 1));
    const value = String(Math.max(0, state.frameIndex));
    if (slider.value !== value) slider.value = value;
    progress.value = Math.max(0, state.frameIndex) / Math.max(1, state.frameCount - 1);
    frame.textContent = frameLabel(state);
    slider.setAttribute('aria-valuetext', frame.textContent);
    updateHealth(healthBadge, state);
    const verified = state.stats.accepted > 0;
    security.dataset.verified = String(verified);
    security.textContent = verified ? '· ED25519' : '· STANDBY';
  }

  function updateCupola(open) {
    pressed(cupolaBtn, Boolean(open));
    cupolaBtn.textContent = open ? '2D DECK' : '3D CUPOLA';
    cupolaBtn.setAttribute('aria-label', open ? 'Return to 2D instrument deck' : 'Open 3D space observatory');
  }

  function paint(colors, fsm) {
    const second = Math.floor(Date.now() / 1000);
    if (second !== clockSecond) {
      const utc = new Date(second * 1000).toISOString();
      clock.dateTime = utc;
      clock.textContent = utc.slice(11, 19) + ' UTC';
      clockSecond = second;
    }
    const p = view.surface(waveform);
    if (p) fsm.paintWaveform(p.ctx, p.width, p.height, {colors, connState: view.state.connState, transparent: true});
  }

  return {el, update, updateCupola, paint};
}

function createAudioSynth(view) {
  const [el, head] = panel('Organon Sonorum', 'Observatory Audio Synthesizer & Radio', 'cl-synth');
  const tools = node('div', {class: 'cl-panel-tools cl-synth-tools'});
  const audioBtn = button('AUDIO ON', () => view.audio.toggle(), {class: 'cl-audio-toggle', 'aria-pressed': 'true'});
  const radioBtn = button('RADIO ON', () => {
    view.audio.setRadioMode(!view.audio.getSynthState().radioMode);
  }, {class: 'cl-radio-toggle', 'aria-pressed': 'true', title: 'Automatically chain cohesive themes without repeating paths until exhausted'});
  const nextBtn = button('⏭', () => view.audio.nextCohesiveTrack({cut: true}), {class: 'cl-radio-next', 'aria-label': 'Next cohesive theme', title: 'Skip to next cohesive theme'});
  tools.append(audioBtn, radioBtn, nextBtn);
  head.append(tools);

  const deckRow = append(el, 'div', {class: 'cl-synth-deck'});
  const deckInfo = append(deckRow, 'div', {class: 'cl-synth-info'});
  const selectRow = append(deckInfo, 'div', {class: 'cl-synth-selects'});
  const trackSelect = append(selectRow, 'select', {class: 'cl-track-select', 'aria-label': 'Soundtrack theme', hidden: ''});
  const eqSelect = append(selectRow, 'select', {class: 'cl-eq-select', 'aria-label': 'Equalizer preset'});
  for (const {id, label} of EQ_PRESETS) append(eqSelect, 'option', {value: id}, `EQ · ${label}`);
  const queueMeta = append(deckInfo, 'p', {class: 'cl-radio-queue'}, 'COHESIVE RADIO · STANDBY');
  const vizWell = append(deckRow, 'div', {class: 'cl-surface cl-synth-viz'});
  const vizCanvas = canvas();
  vizWell.append(vizCanvas);

  let trackCatalogKey = '';

  trackSelect.addEventListener('change', () => {
    if (trackSelect.value) view.audio.selectTrack(trackSelect.value);
  });
  eqSelect.addEventListener('change', () => {
    if (eqSelect.value) view.audio.setEqPreset(eqSelect.value);
  });

  function update() {
    const on = view.audio.getState().enabled;
    const { eqPreset, radioMode, nextTrackTitle, nextCohesion } = view.audio.getSynthState();
    audioBtn.textContent = on ? 'AUDIO ON' : 'AUDIO OFF';
    pressed(audioBtn, on);
    audioBtn.dataset.audio = on ? 'on' : 'off';
    audioBtn.setAttribute('aria-label', on ? 'Audio on (press M to mute)' : 'Audio off (press M to unmute)');
    audioBtn.title = on ? 'Mute audio (M)' : 'Enable audio (M)';

    radioBtn.textContent = radioMode ? 'RADIO ON' : 'LOOP 1';
    pressed(radioBtn, radioMode);
    if (EQ_PRESETS.some(p => p.id === eqPreset)) eqSelect.value = eqPreset;
    const { groups, tracks, activeTrackId } = view.audio.getCatalog();
    if (tracks.length > 1) {
      const key = tracks.map(t => `${t.id}:${t.group}:${t.title}`).join('|');
      if (key !== trackCatalogKey) {
        trackCatalogKey = key;
        trackSelect.replaceChildren();
        for (const { group_id, label } of groups.length ? groups : [{group_id: 'default', label: 'Soundtrack'}]) {
          const groupTracks = tracks.filter(track => track.group === group_id);
          if (!groupTracks.length) continue;
          const optgroup = append(trackSelect, 'optgroup', {label});
          for (const {id, title} of groupTracks) append(optgroup, 'option', {value: id}, title);
        }
      }
      if (activeTrackId && trackSelect.value !== activeTrackId) trackSelect.value = activeTrackId;
      const active = tracks.find(track => track.id === activeTrackId) ?? tracks[0];
      const cohesion = Number.isFinite(nextCohesion) ? ` (${Math.round(nextCohesion * 100)}%)` : '';
      const nextText = nextTrackTitle ? ` · NEXT → ${nextTrackTitle}${cohesion}` : '';
      queueMeta.textContent = `${active.mode} · ${active.bpm} BPM${nextText}`;
    } else queueMeta.textContent = on ? 'SYNTHESIZER READY' : 'AUDIO MUTED (PRESS M)';
    trackSelect.hidden = nextBtn.disabled = tracks.length <= 1;
    queueMeta.title = queueMeta.textContent;
  }

  const spectrum = new Float32Array(24);
  let previousPaint, previousSettings;

  function paint(colors) {
    const p = view.surface(vizCanvas);
    if (!p) return;
    const settings = view.audio.getVisualizerSettings();
    if (!settings.running && settings === previousSettings && p === previousPaint) return;
    previousPaint = p;
    previousSettings = settings;
    const { low, mid, high, filterHz } = settings;
    view.audio.getSpectrum(spectrum.length, spectrum);
    const {ctx, width, height} = p;
    ctx.clearRect(0, 0, width, height);
    const bins = spectrum.length;

    // Background hairline grid.
    ctx.strokeStyle = colors.grid || '#293e44';
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.45;
    const midline = Math.round(height * 0.5) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, midline);
    ctx.lineTo(width, midline);
    ctx.stroke();

    // Live FFT spectrum bars.
    const gap = 2;
    const barW = Math.max(2, (width - gap * (bins + 1)) / bins);
    for (let i = 0; i < bins; i++) {
      const level = spectrum[i] || 0;
      const barH = Math.max(2, level * (height - 8));
      const x = gap + i * (barW + gap);
      const y = height - barH - 2;
      ctx.globalAlpha = level > 0.02 ? 0.78 : 0.22;
      ctx.fillStyle = i < 7 ? (colors.amber || '#ffc275') : i < 16 ? (colors.mint || '#86edc6') : (colors.cyan || '#76d7ee');
      ctx.fillRect(x, y, barW, barH);
    }

    // 3-band EQ response curve overlay.
    ctx.globalAlpha = 0.92;
    ctx.strokeStyle = colors.cyan || '#76d7ee';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const steps = 32;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const lowW = Math.max(0, 1 - t * 2.4);
      const midW = Math.exp(-((t - 0.5) ** 2) / 0.055);
      const highW = Math.max(0, (t - 0.55) / 0.45);
      const db = low * lowW + mid * midW + high * highW;
      const x = t * width;
      const y = Math.max(4, Math.min(height - 4, height * 0.5 - (db / 10) * (height * 0.36)));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Lowpass filter cutoff marker.
    const cutNorm = Math.max(0.05, Math.min(0.98, Math.log10(filterHz / 250) / Math.log10(14000 / 250)));
    const cx = Math.round(cutNorm * width) + 0.5;
    ctx.globalAlpha = 0.7;
    ctx.strokeStyle = colors.amber || '#ffc275';
    ctx.setLineDash?.([2, 2]);
    ctx.beginPath();
    ctx.moveTo(cx, 2);
    ctx.lineTo(cx, height - 2);
    ctx.stroke();
    ctx.setLineDash?.([]);
    ctx.globalAlpha = 1;
  }

  return {el, head, surface: vizWell, update, paint};
}

function isLive(state) { return state.cursorMode?.toLowerCase() === 'live'; }
function playing(state) { return isLive(state) || state.cursorMode === 'REPLAY'; }

function updateHealth(badge, state) {
  const health = String(state.connState || 'connecting').toLowerCase();
  badge.dataset.health = health;
  badge.textContent = health.toUpperCase();
  badge.setAttribute('aria-label', `Connection health · ${badge.textContent}`);
  badge.title = state.lastVerifiedUtc ? `Last verified ${state.lastVerifiedUtc}` : '';
}

function verificationCounts({runStats, stats, usingHistory}) {
  const verified = runStats?.verifiedTotal ?? stats?.accepted ?? 0;
  const dropped = runStats?.dropped ?? stats?.dropped ?? 0;
  const session = COUNT_FORMAT.format(runStats?.sessionVerified ?? stats?.accepted ?? 0);
  const label = `${COUNT_FORMAT.format(verified)} verified across run`;
  const context = usingHistory ? `${session} archived batches` : `${session} this session`;
  return {verified, dropped, text: `${label} · ${context} · ${COUNT_FORMAT.format(dropped)} dropped`};
}

function countersFor(state) {
  const entry = list(state.runs).find(entry => runId(entry) === runId(state.activeRun));
  const counts = state.tierTotals || {};
  const processed = state.processed ??
    ['T0', 'T1', 'T2', 'T3', 'closed'].reduce((sum, key) => sum + (counts[key] ?? 0), 0);
  const usingHistory = entry?.history && !state.host;
  const elapsedBatches = list(state.completedBatches ?? state.batches);
  return {
    totals: {
      processed, batches: elapsedBatches.length,
      T0: counts.T0 ?? 0, T1: counts.T1 ?? 0, T2: counts.T2 ?? 0, T3: counts.T3 ?? 0, closed: counts.closed ?? 0,
    },
    goal: state.goal,
    batchLabel: usingHistory ? 'BATCHES' : 'BATCHES · RECENT',
  };
}

const DAY_MS = 86_400_000;
const HISTORY_VALUE_FORMAT = new Intl.NumberFormat('en', {maximumSignificantDigits: 21});
const HISTORY_TICK_FORMAT = new Intl.NumberFormat('en', {maximumFractionDigits: 2});
const HISTORY_PERCENT_FORMAT = new Intl.NumberFormat('en', {style: 'percent', maximumFractionDigits: 1});
const HISTORY_METRICS = {
  PROCESSED: 'Cumulative targets in the selected run’s batch history',
  'FINDINGS/HR': 'Findings per hour by batch',
  '24H': 'Findings in the 24 hours ending at each batch',
  '7D': 'Findings in the seven days ending at each batch',
  PROJECT: 'Cumulative findings across all runs',
};

function historyValues(series, metric) {
  const windowMs = {'24H': DAY_MS, '7D': 7 * DAY_MS}[metric];
  if (!windowMs) {
    const field = {PROCESSED: 'runCumulativeTargets', 'FINDINGS/HR': 'ratePerHr', PROJECT: 'cumulativeFindings'}[metric];
    return series.map(row => row[field]);
  }
  let start = 0;
  let end = 0;
  let findings = 0;
  const findingDelta = row => row.newFindings ??
    (batchLaneKind(row.cycle) === 'sweep' ? row.findings : 0);
  return series.map(row => {
    while (end < series.length && series[end].finishedMs <= row.finishedMs) findings += findingDelta(series[end++]);
    while (series[start].finishedMs < row.finishedMs - windowMs) findings -= findingDelta(series[start++]);
    return findings;
  });
}

function historyProgress(targets, goal) {
  const count = COUNT_FORMAT.format(targets);
  return goal > 0
    ? `${count} / ${COUNT_FORMAT.format(goal)} · ${HISTORY_PERCENT_FORMAT.format(targets / goal)}`
    : `${count} tgt`;
}

function historyPlot(guides = false) {
  const el = svgAdd(null, 'svg', {viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true'}, undefined, document);
  const addShape = (tag, attrs) => svgAdd(el, tag, {'vector-effect': 'non-scaling-stroke', ...attrs});
  let goalLine, crosshair, ring;
  if (guides) {
    for (const y of [0, 50, 100]) addShape('line', {class: 'cl-history-gridline', x1: 0, x2: 100, y1: y, y2: y});
    goalLine = addShape('line', {class: 'cl-history-goal-line', x1: 0, x2: 100, visibility: 'hidden'});
  }
  const line = addShape('path', {});
  if (guides) {
    crosshair = addShape('line', {class: 'cl-history-crosshair', y1: 0, y2: 100, visibility: 'hidden'});
    ring = addShape('circle', {class: 'cl-history-active-ring', visibility: 'hidden'});
  }
  return {
    el, goalLine, crosshair, ring,
    draw(rows, values, goal = 0) {
      const span = rows.at(-1)?.finishedMs - rows[0]?.finishedMs;
      const max = values.reduce((top, value) => Number.isFinite(value) ? Math.max(top, value) : top, Math.max(1, goal));
      const points = [];
      let path = '';
      let connected = false;
      for (const [index, row] of rows.entries()) {
        const value = values[index];
        if (!Number.isFinite(value)) {
          connected = false;
          continue;
        }
        const x = span > 0 ? (row.finishedMs - rows[0].finishedMs) / span * 100 : 50;
        const y = 100 - value / max * 100;
        points.push({key: `${row.run}/${row.cycle}`, row, value, x, y, tag: row.tag});
        path += connected ? ` L${x} ${y}` : ` M${x} ${y} h0`;
        connected = true;
      }
      line.setAttribute('d', path.trim());
      return {points, max};
    },
  };
}

function analyticsButton(view) {
  return button('EXPAND ANALYTICS ⤢', event => {
    event.currentTarget.focus();
    view.openAnalytics();
  }, {class: 'cl-analytics-open', 'aria-haspopup': 'dialog'});
}

function createHistory(view) {
  const strip = historyPlot();
  const bar = button('', () => open('PROCESSED', bar), {
    class: 'cl-history-bar', 'aria-label': 'Open processed batch history', 'aria-expanded': 'false',
  });
  const preview = node('span', {class: 'cl-history-preview-summary', 'aria-hidden': 'true', hidden: ''});
  bar.append(node('span', {}, 'Batch history'), strip.el, preview);
  const zoom = node('section', {class: 'cl-history-zoom', 'aria-label': 'Batch history', hidden: ''});
  const close = button('×', dismiss, {'aria-label': 'Close batch history'});
  const heading = node('div', {class: 'cl-history-heading'});
  const headingTools = node('div', {class: 'cl-panel-tools'});
  headingTools.append(analyticsButton(view));
  heading.append(node('h3', {}, 'Batch history'), headingTools, close);
  const metrics = group('cl-history-controls', 'History metric');
  const ranges = group('cl-history-controls', 'History range');
  const description = node('p', {class: 'cl-caption'});
  const summary = node('p', {class: 'cl-history-summary'});
  const stage = node('div', {class: 'cl-history-stage'});
  const plot = historyPlot(true);
  const chart = node('div', {class: 'cl-history-chart'});
  const markers = group('cl-history-markers', 'Completed batches');
  const goalLabel = node('span', {class: 'cl-history-goal-label', 'aria-hidden': 'true'});
  const tooltip = node('div', {class: 'cl-history-tooltip', 'aria-hidden': 'true', hidden: ''});
  const [tooltipTag, tooltipTime, tooltipValue, tooltipProgress] =
    ['strong', 'time', 'span', 'span'].map(tag => append(tooltip, tag));
  chart.append(plot.el, markers, goalLabel, tooltip);
  const xAxis = node('div', {class: 'cl-history-axis cl-history-x-ticks', 'aria-hidden': 'true'});
  const yAxis = node('div', {class: 'cl-history-y-ticks', 'aria-hidden': 'true'});
  const yTicks = [1, .5, 0].map(() => node('span', {class: 'cl-history-axis-y'}));
  yAxis.append(...yTicks);
  stage.append(yAxis, chart, xAxis);
  const detail = node('p', {class: 'cl-history-detail', 'aria-live': 'polite'});
  let series = [];
  let activeSeries = [];
  let goals = new Map();
  let goal = 0;
  let latestProgress = '';
  let metric = 'PROCESSED';
  let range = 'ALL';
  let selected;
  let hovered;
  let focused;
  let trigger;
  let points = [];
  let zoomWindows = [];
  const metricButtons = buttons(metrics, Object.keys(HISTORY_METRICS), key => {
    metric = key;
    render();
  }, {attrs: () => ({class: 'cl-history-metric'})});
  const rangeButtons = buttons(ranges, ['ALL', '7D', '24H', 'LAST 10'], key => {
    range = key;
    zoomWindows = [];
    render();
  }, {attrs: () => ({class: 'cl-history-range'})});
  const zoomIn = button('+', () => {
    const span = points.at(-1).row.finishedMs - points[0].row.finishedMs;
    const center = points.find(point => point.key === selected).row.finishedMs;
    zoomWindows.push([center - span / 4, center + span / 4]);
    render();
    if (zoomIn.disabled) zoomOut.focus();
  }, {'aria-label': 'Zoom in on selected batch'});
  const zoomOut = button('−', () => {
    zoomWindows.pop();
    render();
    if (zoomOut.disabled) zoomIn.focus();
  }, {'aria-label': 'Zoom out of batch history'});
  ranges.append(zoomIn, zoomOut);
  zoom.append(heading, metrics, ranges, description, summary, stage, detail);
  plot.el.addEventListener('pointermove', event => {
    const {left, width} = plot.el.getBoundingClientRect();
    if (!width || !points.length) return;
    const x = (event.clientX - left) / width * 100;
    const nearest = points.reduce((best, point) => Math.abs(point.x - x) < Math.abs(best.x - x) ? point : best);
    if (hovered !== nearest.key) highlight(nearest.key);
  });
  for (const el of [plot.el, chart]) el.addEventListener('pointerleave', () => highlight());
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !zoom.hidden && zoom.contains(document.activeElement)) {
      event.preventDefault();
      dismiss();
    }
  }, {signal: view.events.signal});

  function open(key, control) {
    if (trigger !== control) trigger?.setAttribute('aria-expanded', 'false');
    trigger = control;
    trigger.setAttribute('aria-expanded', 'true');
    metric = key;
    zoom.hidden = false;
    render();
    close.focus();
  }

  function dismiss() {
    zoom.hidden = true;
    focused = null;
    highlight();
    trigger?.setAttribute('aria-expanded', 'false');
    trigger?.focus();
    trigger = null;
  }

  function pointLabels({row, tag, value}) {
    const time = row.finishedUtc.replace('T', ' ').replace(/Z$/, ' UTC');
    const unit = metric === 'PROCESSED' ? 'tgt' : metric === 'FINDINGS/HR' ? 'findings/hr' : 'findings';
    const measurement = `${metric} · ${HISTORY_VALUE_FORMAT.format(value)} ${unit}`;
    const progress = historyProgress(row.runCumulativeTargets, goals.get(row.run));
    const delta = `+${COUNT_FORMAT.format(row.targets)} tgt · +${COUNT_FORMAT.format(row.findings)} findings`;
    return {tag: `[${tag.text}]`, time, measurement, progress: `${progress} · ${delta}`};
  }

  function highlight(key) {
    hovered = key;
    const point = points.find(entry => entry.key === (hovered ?? focused));
    tooltip.hidden = !point;
    for (const element of [plot.crosshair, plot.ring]) {
      element.setAttribute('visibility', point ? 'visible' : 'hidden');
    }
    if (!point) return;
    const {x, y} = point;
    setAttributes(plot.crosshair, {x1: x, x2: x});
    setAttributes(plot.ring, {cx: x, cy: y});
    const {width, height} = plot.el.getBoundingClientRect();
    plot.ring.setAttribute('r', height ? 800 / height : 5);
    plot.ring.style.setProperty('--cl-history-ring-scale', width && height ? height / width : 1);
    const labels = pointLabels(point);
    tooltipTag.textContent = labels.tag;
    tooltipTime.dateTime = point.row.finishedUtc;
    tooltipTime.textContent = labels.time;
    tooltipValue.textContent = labels.measurement;
    tooltipProgress.textContent = labels.progress;
    tooltip.style.setProperty('--cl-history-x', `${x}%`);
    tooltip.style.setProperty('--cl-history-y', `${y}%`);
    tooltip.dataset.side = y < 50 ? 'below' : 'above';
  }

  function render() {
    const rows = metric === 'PROCESSED' ? activeSeries : series;
    const values = historyValues(rows, metric);
    const visible = [];
    const shown = [];
    const through = Math.max(Date.now(), rows.at(-1)?.finishedMs ?? 0);
    const since = through - ({'24H': DAY_MS, '7D': 7 * DAY_MS}[range] ?? Infinity);
    const [min, max] = zoomWindows.at(-1) ?? [-Infinity, Infinity];
    for (const [index, row] of rows.entries()) {
      const time = row.finishedMs;
      if (time < since || time < min || time > max || (range === 'LAST 10' && index < rows.length - 10)) continue;
      visible.push(row);
      shown.push(values[index]);
    }
    const showGoal = goal > 0 && (metric === 'PROCESSED' || metric === 'PROJECT');
    const plotted = plot.draw(visible, shown, showGoal ? goal : 0);
    points = plotted.points;
    const point = points.find(entry => entry.key === selected) ?? points.at(-1);
    selected = point?.key;
    for (const [key, tab] of metricButtons) pressed(tab, key === metric);
    for (const [key, control] of rangeButtons) pressed(control, key === range);
    zoomIn.disabled = points.length < 2 || points.at(-1).row.finishedMs === points[0].row.finishedMs;
    zoomOut.disabled = !zoomWindows.length;
    description.textContent = HISTORY_METRICS[metric];
    chart.hidden = stage.hidden = !point;
    summary.hidden = goalLabel.hidden = !showGoal;
    summary.textContent = showGoal ? `RUN TARGET PROGRESS · ${latestProgress}` : '';
    plot.goalLine.setAttribute('visibility', showGoal ? 'visible' : 'hidden');
    if (showGoal) {
      const y = 100 - goal / plotted.max * 100;
      setAttributes(plot.goalLine, {y1: y, y2: y});
      goalLabel.style.top = `${y}%`;
      goalLabel.textContent = `GOAL · ${COUNT_FORMAT.format(goal)} tgt`;
    }
    yTicks.forEach((label, index) => { label.textContent = HISTORY_TICK_FORMAT.format(plotted.max * (1 - index / 2)); });
    const landmarks = points.length ? [points[0]] : [];
    if (points.length > 2) landmarks.push(points[Math.floor((points.length - 1) / 2)]);
    if (points.length > 1) landmarks.push(points.at(-1));
    keyed(xAxis, landmarks, entry => entry.key, () => node('time', {class: 'cl-history-axis-x'}),
      (label, {row, tag}, index) => {
        label.dataset.position = index === 0 ? 'start' : index === landmarks.length - 1 ? 'end' : 'middle';
        label.dateTime = row.finishedUtc;
        label.textContent = `[${tag.text}] ${row.finishedUtc.slice(5, 16).replace('T', ' ')} UTC`;
      });
    const milestoneKeys = new Set(landmarks.map(({key}) => key));
    const peak = points.reduce((best, entry) => !best || entry.value >= best.value ? entry : best, null);
    const focusedControl = document.activeElement;
    keyed(markers, points, entry => entry.key, ({key}) => {
      const control = button('', () => {
        selected = key;
        render();
      }, {class: 'cl-history-point'});
      control.addEventListener('pointerenter', () => highlight(key));
      control.addEventListener('pointerleave', () => highlight());
      control.addEventListener('focus', () => {
        focused = key;
        highlight();
      });
      control.addEventListener('blur', () => {
        focused = null;
        highlight(hovered);
      });
      return control;
    }, (control, entry) => {
      const {key, row, tag, x, y} = entry;
      control.style.left = `${x}%`;
      control.style.top = `${y}%`;
      control.dataset.shard = row.shard ?? tag.shard;
      control.dataset.milestone = String(milestoneKeys.has(key));
      control.dataset.peak = String(key === peak?.key);
      const labels = pointLabels(entry);
      control.setAttribute('aria-label',
        `${labels.tag} ${row.cycle} · ${labels.time} · ${labels.measurement} · ${labels.progress}`);
      pressed(control, key === selected);
    });
    if (focusedControl?.matches('.cl-history-point') && !focusedControl.isConnected) {
      focused = null;
      close.focus();
    }
    highlight(points.some(entry => entry.key === hovered) ? hovered : null);
    let message = metric === 'FINDINGS/HR' && visible.length
      ? 'No batch rates available in this range.' : 'No completed batches in this range.';
    if (point) {
      const {row, value} = point;
      const rate = Number.isFinite(row.ratePerHr) ? `${row.ratePerHr}/hr` : 'Rate unavailable';
      message = `${row.cycle} · ${row.finishedUtc} · ${row.targets} targets · ${row.findings} findings · ${rate} · ` +
        `Cumulative ${row.cumulativeTargets} targets / ${row.cumulativeFindings} findings`;
      if (metric === '24H' || metric === '7D') message += ` · ${value} findings over ${metric.toLowerCase()}`;
    }
    if (detail.textContent !== message) detail.textContent = message;
  }

  function update(state) {
    const batchIndexes = new Map();
    series = (state.rollups?.historySeries ?? []).map(row => {
      const index = batchIndexes.get(row.run) ?? 0;
      batchIndexes.set(row.run, index + 1);
      return {...row, tag: formatBatchHeader(row.cycle, index)};
    });
    activeSeries = series.filter(row => row.run === state.activeRun);
    const runs = list(state.runs);
    const active = runs.find(run => run.run === state.activeRun);
    goals = new Map(runs.map(run => [run.run, run.total_targets]));
    goal = Number.isFinite(state.goal) && state.goal > 0 ? state.goal : 0;
    goals.set(state.activeRun, goal);
    const live = !state.usingHistory && active?.live && !active.history;
    const targets = Math.max(activeSeries.at(-1)?.runCumulativeTargets ?? 0, (live && active.recorded_targets) || 0);
    const batches = Math.max(activeSeries.length, (live && active.n_batches) || 0);
    latestProgress = historyProgress(targets, goal);
    strip.draw(activeSeries, historyValues(activeSeries, 'PROCESSED'));
    preview.hidden = !goal && !batches;
    preview.textContent = `${latestProgress} · ${COUNT_FORMAT.format(batches)} ${batches === 1 ? 'batch' : 'batches'}`;
    bar.setAttribute('aria-label', preview.hidden ? 'Open processed batch history' :
      `Open processed batch history · ${preview.textContent}`);
    if (!zoom.hidden) render();
  }

  return {bar, zoom, open, update};
}

function createCounters(view) {
  const fsm = createTelemetryFSM();
  const signatureCounts = createTelemetryFSM();
  const el = node('section', {class: 'cl-totals', 'aria-label': 'Sweep telemetry'});
  const head = node('div', {class: 'cl-panel-head'});
  head.append(node('h2', {}, 'Sweep Telemetry'), analyticsButton(view));
  const stats = node('dl', {class: 'cl-stat-grid'});
  const history = createHistory(view);
  const labels = ['PROCESSED / GOAL', 'BATCHES', 'T0 NULL', 'T1/T2 CANDIDATES', 'T3 HOLDS', 'VERIFIED / DROPPED'];
  const values = readouts(stats, 'cl-stat', labels);
  const processedControl = button('—', () => history.open('PROCESSED', processedControl), {
    class: 'cl-processed-history', 'aria-expanded': 'false', title: 'Open processed batch history',
  });
  values[0].append(processedControl);
  const pair = node('span', {'aria-hidden': 'true'});
  const verification = node('span', {class: 'cl-sr-only'});
  values[5].append(pair, verification);
  const cadence = group('cl-cadence', 'Findings rate and period totals');
  const cadenceItems = ['FINDINGS/HR', '24H', '7D', 'PROJECT'].map(title => {
    const item = button('', () => history.open(title, item), {class: 'cl-cadence-item', 'aria-expanded': 'false'});
    append(item, 'span', {class: 'cl-cadence-label'}, title);
    const valEl = append(item, 'strong', {class: 'cl-cadence-value'}, '—');
    cadence.append(item);
    return {item, valEl};
  });
  el.append(head, stats, cadence, history.bar, history.zoom);
  let goal;
  const formatter = new Intl.NumberFormat('en', {maximumFractionDigits: 0});
  const rateFmt = new Intl.NumberFormat('en', {minimumFractionDigits: 1, maximumFractionDigits: 1});
  const number = value => formatter.format(Math.max(0, value));
  const formatPeriod = period => `${number(period.findings)} · ${number(period.targets)} tgt`;

  function update(state, {totals, goal: nextGoal, batchLabel}) {
    goal = nextGoal;
    values[1].parentElement.firstElementChild.textContent = batchLabel;
    fsm.setTargets(totals);
    const counts = verificationCounts(state);
    signatureCounts.setTargets({processed: counts.verified, closed: counts.dropped});
    verification.textContent = counts.text;
    values[5].title = counts.text;
    const r = state.rollups;
    history.update(state);
    if (r) {
      const rateText = r.rateFindingsPerHr == null ? '—' : `${rateFmt.format(r.rateFindingsPerHr)}/hr`;
      cadenceItems[0].valEl.textContent = rateText;
      cadenceItems[0].item.title = r.rateFindingsPerHr == null
        ? 'No timed batches in this run yet'
        : `${rateFmt.format(r.rateFindingsPerHr)} T1–T3 findings/hr · ${rateFmt.format(r.rateTargetsPerHr)} targets/hr across ${r.timedBatches} timed batches (${(r.elapsedSeconds / 3600).toFixed(2)} h)`;
      const periods = [[r.day, 'Last 24h UTC'], [r.week, 'Last 7d UTC'], [r.project, `Entire project (${r.project.runs} runs)`]];
      for (const [i, [period, label]] of periods.entries()) {
        const {item, valEl} = cadenceItems[i + 1];
        valEl.textContent = formatPeriod(period);
        item.title = `${label}: ${number(period.findings)} T1–T3 findings across ${number(period.targets)} targets (${number(period.batches)} batches)`;
      }
    }
  }

  function updateVerification(state) {
    const {dropped} = verificationCounts(state);
    fsm.setMetrics({lastVerifiedUtc: state.lastVerifiedUtc, expectedIntervalS: state.expectedIntervalS,
      verified: state.stats.accepted, dropped, nowMs: Date.now()});
    fsm.setHealth(state.connState);
  }

  function step(dt, reduced, nowMs) {
    fsm.step(dt, reduced, nowMs);
    signatureCounts.step(dt, reduced);
  }

  function paint() {
    const {processed, batches, T0, T1, T2, T3} = fsm.getDisplay();
    const signatures = signatureCounts.getDisplay();
    const signatureLabel = `${number(signatures.processed)} / ${number(signatures.closed)}`;
    if (pair.textContent !== signatureLabel) pair.textContent = signatureLabel;
    const labels = [
      `${number(processed)} / ${goal == null ? '—' : number(goal)}`,
      number(batches), number(T0), `${number(T1)} / ${number(T2)}`, number(T3),
    ];
    for (const [i, label] of labels.entries()) {
      const value = i === 0 ? processedControl : values[i];
      if (value.textContent !== label) value.textContent = label;
    }
    const processedLabel = `Processed / goal · ${labels[0]} · Open batch history`;
    if (processedControl.getAttribute('aria-label') !== processedLabel) {
      processedControl.setAttribute('aria-label', processedLabel);
    }
  }

  return {el, head, fsm, update, updateVerification, step, paint};
}

function createSummary(view, fullUrl) {
  const el = node('div', {class: 'cl-summary'});
  const totals = append(el, 'span');
  const environment = append(el, 'span');
  const compactHealth = append(el, 'div', {class: 'cl-health'});
  const badge = append(compactHealth, 'span', {class: 'cl-badge'});
  const counters = append(compactHealth, 'span');
  if (fullUrl) el.append(node('a', {href: fullUrl.href}, 'Open observatory'));
  function update(model) {
    const state = view.state;
    const counts = Object.entries(OUTCOMES).flatMap(([key]) =>
      Number.isInteger(state.tierTotals?.[key]) ? [`${key} ${state.tierTotals[key]}`] : []);
    totals.textContent = counts.join(' · ') || `${model.targets.length} recorded targets`;
    const context = [state.host, state.session];
    if (Number.isInteger(state.spocSectors)) context.push(`${state.spocSectors} SPOC sectors`);
    environment.hidden = !context.some(Boolean);
    environment.textContent = context.filter(Boolean).join(' · ');
    updateHealth(badge, state);
    counters.title = counters.textContent = verificationCounts(state).text;
  }
  return {el, update};
}

const SUMMARY_TIERS = ['T3', 'T2', 'T1', 'T0', 'closed', 'incomplete'];
const MAX_SUMMARY_CELLS_PER_BATCH = 1000;

function preferredLiveTarget(targets, finished) {
  const rank = row => ({T3: 4, T2: 3, T1: 2, T0: 1}[row.tier] ?? 0) + (row.depth_ppm > 0 ? .5 : 0);
  return targets.reduce((best, target) => {
    if (!best) return target;
    const targetDate = finished?.get(target.batch);
    const bestDate = finished?.get(best.batch);
    if (Number.isFinite(targetDate) && Number.isFinite(bestDate) && targetDate !== bestDate) {
      return targetDate > bestDate ? target : best;
    }
    return rank(target) >= rank(best) ? target : best;
  }, null);
}

function buildCardRoster(state, all) {
  const targets = list(state.targets);
  const rawTargets = list(state.rawTargets ?? state.targets);
  const batches = list(state.batches);
  const columns = new Map(batches.map(batch => [batch.cycle, {cycle: batch.cycle, counts: batch.counts, targets: []}]));
  const authoritative = new Map(targets.map(target => [targetIdentity(target), target]));
  const cardTargets = all ? rawTargets.map(target => {
    const record = authoritative.get(targetIdentity(target));
    const seen = record?.seen_batches ?? [];
    const through = seen.indexOf(target.batch);
    const transitions = record?.transitions?.filter(step =>
      seen.indexOf(step.batch) <= through && (target.tier !== 'incomplete' || step.batch !== target.batch));
    return transitions ? {...target, transitions} : target;
  }) : targets;
  const pending = new Set([...cardTargets.map(target => target.batch), ...list(state.activeCycles)]);
  const pendingOrder = [...pending].filter(Boolean).sort((a, b) => CYCLE_ORDER.compare(a, b) || a.localeCompare(b, 'en'));
  for (const cycle of pendingOrder) {
    if (!columns.has(cycle)) columns.set(cycle, {cycle, targets: []});
  }
  for (const target of cardTargets) {
    if (!target.batch) continue;
    columns.get(target.batch).targets.push(target);
  }
  const supersededByBatch = new Map();
  if (!all) {
    const historicalTiers = new Map();
    const recordTier = (id, {batch, tier}) => {
      const key = `${batch}/${id}`;
      const tiers = historicalTiers.get(key) ?? new Map();
      tiers.set(tier === 'incomplete', tier);
      historicalTiers.set(key, tiers);
    };
    for (const target of targets) {
      for (const row of target.history ?? []) recordTier(targetIdentity(target), row);
    }
    for (const target of rawTargets) recordTier(targetIdentity(target), target);
    // Remove superseded attempts before filling the remaining cells from batch counts.
    for (const target of targets) {
      const lane = batchLaneKind(target.batch);
      const seen = target.seen_batches ?? [];
      const transitions = targetTransitions(target);
      const id = targetIdentity(target);
      for (const [index, cycle] of seen.entries()) {
        if (!columns.get(cycle)?.counts) continue;
        const known = historicalTiers.get(`${cycle}/${id}`);
        let tiers = known ? [...known.values()] : [];
        if (!known && cycle !== target.batch) {
          const into = transitions.findLast(step => step.batch === cycle);
          const next = transitions.find(step => seen.indexOf(step.batch) > index);
          const tier = into?.to_tier ?? next?.from_tier ?? target.prior_tier ??
            (lane === 't2_triage' ? 'T2' : lane === 't1_recovery' ? 'T1' : null);
          if (tier) tiers = [tier];
        }
        for (const tier of tiers) {
          if (cycle === target.batch && tier === target.tier) continue;
          if (!supersededByBatch.has(cycle)) supersededByBatch.set(cycle, new Map());
          const byTier = supersededByBatch.get(cycle);
          byTier.set(tier, (byTier.get(tier) ?? 0) + 1);
        }
      }
    }
  }
  for (const batch of batches) {
    const col = columns.get(batch.cycle);
    if (!col || !batch.counts) continue;
    const suffix = /-b(\d+)$/.exec(batch.cycle);
    const shortBatch = suffix ? `b${suffix[1]}` : batch.cycle;
    const namedByTier = new Map();
    const unmatched = [];
    for (const target of col.targets) {
      const used = namedByTier.get(target.tier) ?? 0;
      if (used < (batch.counts[target.tier] ?? 0)) namedByTier.set(target.tier, used + 1);
      else unmatched.push(target);
    }
    for (const target of unmatched) {
      const key = outcome(target);
      const used = namedByTier.get(key) ?? 0;
      if (used < (batch.counts[key] ?? 0)) namedByTier.set(key, used + 1);
    }
    const batchTotal = SUMMARY_TIERS.reduce((sum, tier) => sum + (batch.counts[tier] ?? 0), 0);
    const superseded = supersededByBatch.get(batch.cycle);
    const removed = tier => Math.min(
      superseded?.get(tier) ?? 0, Math.max(0, (batch.counts[tier] ?? 0) - (namedByTier.get(tier) ?? 0)));
    const removedTotal = SUMMARY_TIERS.reduce((sum, tier) => sum + removed(tier), 0);
    let unlistedSlots = batchTotal - col.targets.length - removedTotal;
    let remainingSlots = Math.min(MAX_SUMMARY_CELLS_PER_BATCH, unlistedSlots);
    col.summaryCounts = {};
    for (const tier of SUMMARY_TIERS) {
      const total = batch.counts[tier] ?? 0;
      const already = namedByTier.get(tier) ?? 0;
      const unlisted = Math.min(unlistedSlots, total - already - removed(tier));
      if (unlisted <= 0) continue;
      unlistedSlots -= unlisted;
      const missing = Math.min(remainingSlots, unlisted);
      if (missing <= 0) continue;
      col.summaryCounts[tier] = missing;
      remainingSlots -= missing;
      for (let i = 1; i <= missing; i += 1) {
        col.targets.push({
          slug: `${batch.cycle}-${tier.toLowerCase()}-${already + i}`,
          name: `Batch ${shortBatch} · ${tier} #${already + i}`,
          batch: batch.cycle,
          tier,
          disposition: tier === 'closed' ? 'closed' : tier === 'incomplete' ? 'incomplete' : null,
          tic: null,
          ra_deg: null,
          dec_deg: null,
          summary: true,
        });
      }
    }
  }
  const ordered = [...columns.values()];
  const batchTags = new Map(ordered.map(({cycle}, index) => [cycle, formatBatchHeader(cycle, index).text]));
  return { targets, rawTargets, cardTargets, authoritative, columns: ordered, batchTags };
}

function modelFor(state, roster, all) {
  const {targets, cardTargets} = roster;
  const activeBatch = batchId(state.activeBatch);
  const live = isLive(state);
  const recentEvents = list(state.recentEvents);
  const workers = list(state.workers).map(worker => {
    const matches = event => event.lane === worker.lane && (!worker.target || event.target === worker.target);
    const cycle = worker.cycle ??
      (recentEvents.findLast(event => matches(event) && event.stage === worker.stage) ??
        recentEvents.findLast(matches))?.cycle ?? activeBatch;
    const triageStage = worker.stage !== 'deliver' && Object.hasOwn(TRIAGE_STAGE_COLUMN, worker.stage);
    return {...worker, cycle, lane_kind: triageStage ? 't2_triage' : batchLaneKind(cycle)};
  });
  const worker = workers.find(entry => entry.lane === state.selectedWorkerLane);
  const skyTargets = worker ? targets.filter(target => workerTarget(worker, target)) : targets;
  const batchTargets = live ? [] : skyTargets.filter(target => target.batch === activeBatch);
  const visible = batchTargets.length ? batchTargets : skyTargets;
  const selectable = all ? (worker ? cardTargets.filter(target => workerTarget(worker, target)) : cardTargets) : skyTargets;
  return {...roster, workers, worker, visible, selectable};
}

const ROSTER_INPUTS = ['batches', 'targets', 'rawTargets'];
const MODEL_INPUTS = ['activeRun', 'activeBatch', 'workers', 'recentEvents', 'selectedWorkerLane'];
const mounted = new WeakMap();

export function mountLiveDiagrams(root, {engine: providedEngine, initialTiers = SKY_TIERS} = {}) {
  if (mounted.has(root)) return mounted.get(root);
  const compact = root.dataset.mode === 'compact';
  const historyUrl = root.dataset.historyUrl;
  const streamUrl = root.dataset.streamUrl || null;
  const fullUrl = safeUrl(root.dataset.fullUrl, document.baseURI);
  const engine = providedEngine ?? createLiveEngine({historyUrl, streamUrl});
  const events = new AbortController();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const forcedColors = window.matchMedia('(forced-colors: active)');
  const backdrop = compact ? null : node('canvas', {class: 'cl-backdrop', 'aria-hidden': 'true'});
  const backdropFsm = backdrop ? createBackdropFSM() : null;
  const consoleEl = node('div', {class: compact ? 'cl-console cl-console-compact' : 'cl-console'});
  const status = node('p', {class: 'cl-sr-only', 'aria-live': 'polite', 'aria-atomic': 'true'});
  const historyNote = node('p', {class: 'cl-caption'});
  historyNote.hidden = true;
  let pointerPreview = null;
  let pendingLink = compact ? null : readLink();
  let pendingLinkTimer = null;
  let applyingLink = false;
  let historySettled = !historyUrl;
  let dirty = true;
  let previewDirty = true;
  let colors;
  let hovered = null;
  let current = null;
  let workerStages = new Map();
  let observedRun = null;
  const observedCycles = new Set();
  let backdropFramePending = false;
  let pinnedRecord = null;
  let pinned = null;
  let latest = null;
  let audio = null;
  let skyCatalogue = null;
  let cupola = null;
  let cupolaOpening = false;
  let cupolaToken = 0;
  let welcome = null;
  let wiki = null;
  let analytics = null;
  let cardMode = 'deduped';
  const tierFilter = new Set(initialTiers.filter(tier => SKY_TIERS.includes(tier)));

  const surfaces = new Map();
  const inViewport = new Map();
  let cupolaCoversDeck = false;
  const view = {
    compact, engine, events, state: engine.getSnapshot?.() ?? engine.getState(), requestPaint, pin, unpin, clearPin, toggleCupola,
    tierFilter, toggleTier, setCardMode, openWiki, openAnalytics,
    surface(canvas, maxDpr = Infinity) {
      const prior = surfaces.get(canvas);
      if (prior && prior.dpr === Math.min(window.devicePixelRatio || 1, maxDpr)) return prior;
      const paint = surface(canvas, maxDpr);
      if (paint?.ctx.canvas === canvas && resize) surfaces.set(canvas, paint);
      return paint;
    },
    get cardMode() { return cardMode; },
    allTiersVisible: () => SKY_TIERS.every(tier => tierFilter.has(tier)),
    isTierVisible(target) {
      const closed = /^(?:closed|reject(?:ed)?)(?:$|[ _-])/i.test(target.disposition ?? '');
      return tierFilter.has(closed ? 'closed' : target.tier);
    },
    isCardTierVisible(target) {
      return tierFilter.has(outcome(target));
    },
    openXo() { if (canOpenOverlay()) welcome?.open(); },
    get audio() { return audio; },
    get model() { return model; },
    get pinned() { return pinned; },
    clearPreview(owner) {
      if (pointerPreview && pointerPreview.owner !== owner) view.preview(pointerPreview.owner, null);
    },
    preview(owner, target) {
      if (target) {
        if (pointerPreview?.owner === owner && pointerPreview?.target === target) return;
        pointerPreview = {owner, target};
      } else {
        if (pointerPreview?.owner !== owner) return;
        pointerPreview = null;
      }
      previewDirty = true;
      requestPaint();
    },
    bindPreview(el, target) {
      const show = () => view.preview(el, target());
      const clear = () => view.preview(el, null);
      el.addEventListener('pointerenter', show);
      el.addEventListener('pointerleave', () => { if (document.activeElement !== el) clear(); });
      el.addEventListener('focus', show);
      el.addEventListener('blur', clear);
    },
    navigate(action) {
      clearPendingLink();
      action();
      if (compact) return;
      const state = view.state;
      const pinned = view.pinned;
      const hash = formatDeepLink({
        run: runId(state.activeRun) || (isLive(state) ? 'v7' : undefined),
        batch: pinned?.batch ?? batchId(state.activeBatch),
        target: pinned?.summary || pinned?.workerOnly ? undefined : pinned?.slug, mode: isLive(state) ? 'live' : 'replay',
      });
      if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
    },
    selectBatch(batch, toggle = true) {
      view.navigate(() => {
        const next = toggle && batchId(view.state.activeBatch) === batch ? null : batch;
        if (pinned && pinned.batch !== next) clearPin();
        engine.selectBatch(next);
      });
    },
    adjacentTarget(delta) {
      const {selectable} = model;
      const pinnedKey = cellKey(view.pinned);
      const current = selectable.findIndex(target => cellKey(target) === pinnedKey);
      return current === -1 ? (delta < 0 ? selectable.at(-1) : selectable[0]) : selectable[current + delta];
    },
    stepTarget(delta) { pin(view.adjacentTarget(delta)); },
  };
  let roster = buildCardRoster(view.state, false);
  let model = modelFor(view.state, roster, false);
  let paintedRoster, paintedPin, paintedRun, paintedBatch, paintedLive;

  const card = createPunchCard(view, fullUrl);
  const summary = compact ? createSummary(view, fullUrl) : null;
  const toolbar = compact ? null : createToolbar(view);
  let synth = null;
  const audioBaseUrl = safeUrl(root.dataset.audioUrl, document.baseURI);
  audio = compact ? null : createObservatoryAudio({
    audioBase: audioBaseUrl?.href ?? null,
    manifestUrl: root.dataset.audioManifest || null,
    originBase: document.baseURI,
    win: window,
    doc: document,
    onChange: () => {
      synth?.update();
      requestPaint();
    },
  });
  const voiceBase = audioBaseUrl ? new URL('xo/', audioBaseUrl).href : new URL('./audio/xo/', import.meta.url).href;
  const avatarUrl = root.dataset.xoAvatar ? safeUrl(root.dataset.xoAvatar, document.baseURI)?.href
    : (audioBaseUrl ? new URL('../img/ava-xo-px.png', audioBaseUrl).href : new URL('./img/ava-xo-px.png', import.meta.url).href);
  const xoVoice = compact ? null : createXoVoice({voiceBase, audio, win: window});
  const counters = compact ? null : createCounters(view);
  const bus = compact ? null : createBus(view);
  const sky = compact ? null : createAstrolabe(view);
  synth = compact ? null : createAudioSynth(view);
  const inspector = compact ? null : createInspector(view);
  const loop = createAnimLoop({
    onFrame: render, reducedMotion,
    continuous: () => dirty || previewDirty || (!compact && !cupolaCoversDeck) ||
      (compact && model.targets.length > 0 && inViewport.get(card.surface) !== false),
  });
  if (compact) {
    consoleEl.append(card.el, summary.el);
  } else {
    const hero = node('div', {class: 'cl-grid-panels cl-hero-deck'});
    const heroLeft = node('div', {class: 'cl-hero-left'});
    const lower = node('div', {class: 'cl-grid-panels cl-lower-deck'});
    heroLeft.append(sky.el, synth.el);
    hero.append(heroLeft, inspector.el);
    lower.append(card.el, bus.el);
    consoleEl.append(toolbar.el, historyNote, hero, counters.el, lower);
    root.append(backdrop);
  }
  consoleEl.append(status);
  root.append(consoleEl);

  if (!compact) {
    welcome = createXoWelcome(consoleEl, {storage: null, avatarUrl, voice: xoVoice});
    for (const [key, part] of [
      ['astrolabe', sky], ['audio', synth], ['inspector', inspector], ['punchcard', card], ['bus', bus], ['counters', counters],
    ]) {
      attachXoHelp(part.head, key, {root: consoleEl, signal: view.events.signal, avatarUrl, voice: xoVoice});
    }
  }

  function canOpenOverlay() {
    return !compact && !events.signal.aborted && !cupolaOpening && !cupola &&
      !welcome?.isOpen() && !wiki?.isOpen() && !analytics?.isOpen() && !isXoHelpOpen(document);
  }

  function openWiki() {
    if (!canOpenOverlay()) return false;
    wiki ??= createObservatoryWiki(consoleEl, {
      methodsUrl: 'https://cygnus-sky.pages.dev/methods/',
      candidatesUrl: 'https://cygnus-sky.pages.dev/candidates/',
    });
    wiki.open();
    return true;
  }

  function analyticsSnapshot(state) {
    // The archive timeline spans the selected run. Before its last frame, derive
    // balances and flows from the complete batch and target history.
    const fullArchiveTotals = !state.usingHistory || state.frameIndex === state.frameCount - 1;
    return {
      batches: state.batches, targets: state.targets, rawTargets: state.rawTargets,
      tierFlows: fullArchiveTotals ? state.tierFlows : null,
      totals: fullArchiveTotals ? state.tierTotals : null,
      activeRun: state.activeRun, goal: state.goal,
    };
  }

  function openAnalytics() {
    if (!canOpenOverlay()) return;
    analytics ??= createAnalyticsModal(consoleEl, {
      onSelectBatch(cycle) {
        analytics.close();
        view.navigate(() => {
          clearPin();
          engine.selectBatch(cycle);
        });
        card.focusBatch(cycle);
      },
      onSelectTier(tier) {
        if (!Object.hasOwn(OUTCOMES, tier)) return;
        analytics.close();
        tierFilter.clear();
        tierFilter.add(tier);
        refreshTierFilter();
      },
    });
    analytics.open(analyticsSnapshot(view.state));
  }

  function setCardMode(mode) {
    if (cardMode === mode) return;
    cardMode = mode;
    roster = buildCardRoster(view.state, mode === 'all');
    model = modelFor(view.state, roster, mode === 'all');
    view.clearPreview();
    const previous = pinned;
    if (pinned?.summary && !model.columns.find(col => col.cycle === pinned.batch)?.targets
      .some(target => cellKey(target) === cellKey(pinned))) {
      view.navigate(clearPin);
    } else {
      resolvePin();
      if (cellKey(previous) !== cellKey(pinned)) view.navigate(syncRecordedPin);
    }
    dirty = previewDirty = true;
    requestPaint();
  }

  function toggleTier(tier) {
    if (tier === 'ALL') {
      tierFilter.clear();
      for (const value of SKY_TIERS) tierFilter.add(value);
    } else if (SKY_TIERS.includes(tier)) {
      if (!tierFilter.delete(tier)) tierFilter.add(tier);
    } else {
      return;
    }
    refreshTierFilter();
  }

  function refreshTierFilter() {
    paintedRoster = null;
    if (pointerPreview && pointerPreview.owner.parentNode === sky.surface && !view.isTierVisible(pointerPreview.target)) {
      view.preview(pointerPreview.owner, null);
    }
    dirty = previewDirty = true;
    requestPaint();
  }

  function closeCupola() {
    cupolaCoversDeck = false;
    requestPaint();
    cupolaToken += 1;
    cupolaOpening = false;
    if (cupola) {
      const active = cupola;
      cupola = null;
      active.destroy();
      view.clearPreview();
    }
    toolbar?.updateCupola(false);
  }

  function toggleCupola() {
    if (compact || events.signal.aborted) return;
    if (cupola || cupolaOpening) {
      closeCupola();
      return;
    }
    if (!canOpenOverlay()) return;
    cupolaOpening = true;
    const token = ++cupolaToken;
    toolbar?.updateCupola(true);
    import('./cygnus-live-cupola.js').then(mod => {
      if (token !== cupolaToken) return;
      cupolaOpening = false;
      if (!canOpenOverlay()) {
        closeCupola();
        return;
      }
      cupola = mod.mountSpaceCupola(document.body, {
        catalogue: skyCatalogue,
        ...cupolaData(),
        avatarUrl,
        xoVoice,
        onToggleTier: toggleTier,
        onSelectTarget: target => pin(target),
        onUnpin: () => unpin(),
        onClose: () => { if (token === cupolaToken) closeCupola(); },
      });
      cupolaCoversDeck = true;
      if (view.pinned) cupola.focusTarget(view.pinned);
    }).catch(() => {
      if (token === cupolaToken) closeCupola();
    });
  }

  function cupolaData() {
    const targets = [...model.visible];
    for (const worker of model.workers) {
      if (!worker.target || worker.stage === 'idle' || (model.worker && model.worker !== worker) ||
          !Number.isFinite(worker.ra_deg) || !Number.isFinite(worker.dec_deg)) continue;
      const event = view.state.recentEvents.findLast(row => row.lane === worker.lane &&
        row.stage === worker.stage && row.target === worker.target);
      if (targets.some(target => workerTarget(worker, target) && (!event || target.batch === event.cycle))) continue;
      targets.push({
        workerOnly: true, slug: event?.slug ?? `lane-${worker.lane}/${worker.target}`, batch: event?.cycle ?? null,
        name: worker.target, tic: event?.tic ?? null, ra_deg: worker.ra_deg, dec_deg: worker.dec_deg,
      });
    }
    const pinned = view.pinned;
    if (pinned && !pinned.summary && !targets.some(row => cellKey(row) === cellKey(pinned))) targets.push(pinned);
    return {targets, workers: model.workers, pinned, selectedLane: view.state.selectedWorkerLane, tierFilter: [...tierFilter]};
  }

  function resolvePin() {
    pinned = pinnedRecord;
    if (!pinnedRecord || pinnedRecord.summary) return;
    const exact = model.cardTargets.find(target => cellKey(target) === cellKey(pinnedRecord)) ??
      model.authoritative.get(targetIdentity(pinnedRecord));
    if (exact) pinned = pinnedRecord = exact;
  }

  function findLinkedTarget(slug, batch) {
    const matches = row => row.slug === slug && (!batch || row.batch === batch);
    const selected = model.cardTargets.find(matches);
    if (selected) return selected;
    const raw = model.rawTargets.find(matches);
    return raw && model.authoritative.get(targetIdentity(raw));
  }

  function syncRecordedPin() {
    const target = pinned && !pinned.summary && !pinned.workerOnly ? pinned : null;
    const slug = target?.slug ?? null;
    const batch = target?.batch ?? null;
    if (slug !== view.state.activeTarget || batch !== view.state.activeTargetBatch) {
      engine.selectTarget(slug, batch);
    }
  }

  function setPin(target) {
    pinnedRecord = target;
    if (!target) {
      card?.resetReveal();
      paintedRoster = null;
    }
    resolvePin();
    pointerPreview = null;
    dirty = previewDirty = true;
    syncRecordedPin();
    requestPaint();
  }

  function clearPin() { setPin(null); }

  function unpin() { view.navigate(clearPin); }

  function pin(target) {
    if (!target) return;
    if (audio) {
      if (Number.isFinite(target.depth_ppm) && target.depth_ppm > 0) audio.playTransitDip(target.depth_ppm);
      else audio.playSwitchClick(true);
    }
    view.navigate(() => setPin(target));
  }

  function readLink() {
    const link = parseDeepLink(window.location.hash);
    return Object.values(link).some(Boolean) ? link : null;
  }

  function clearPendingLink() {
    pendingLink = null;
    if (pendingLinkTimer !== null) window.clearTimeout(pendingLinkTimer);
    pendingLinkTimer = null;
  }

  function armPendingLinkTimeout() {
    if (!historySettled && (pendingLink.target || pendingLink.batch) && !pendingLink.run && pendingLink.mode !== 'live') return;
    pendingLinkTimer ??= window.setTimeout(clearPendingLink, 15_000);
  }

  function applyLink() {
    if (applyingLink || !pendingLink) return;
    const {run, batch, target, mode} = pendingLink;
    const activeRun = runId(view.state.activeRun);
    let requestedRun = run || (mode === 'live' ? 'v7' : activeRun);
    const wantsLive = mode === 'live';
    let wantsHistory = false;
    if (mode === 'replay' && !run && !batch && !target) {
      if (!historySettled) return;
      if (view.state.historyDefaultRun) {
        requestedRun = view.state.historyDefaultRun;
        wantsHistory = true;
      }
    }
    const needsBatchRun = batch && batch !== batchId(view.state.activeBatch) &&
      !list(view.state.batches).some(row => batchId(row) === batch) &&
      !list(view.state.activeCycles).includes(batch) && !model.rawTargets.some(row => row.batch === batch);
    if (!run && !wantsLive && (target ? !findLinkedTarget(target, batch) : needsBatchRun)) {
      if (historySettled) {
        const historicalRun = engine.findHistoryRun(target, batch);
        if (historicalRun) {
          requestedRun = historicalRun;
          wantsHistory = true;
        }
      }
      if (!wantsHistory && (target || !requestedRun || view.state.usingHistory)) {
        armPendingLinkTimeout();
        return;
      }
    }
    const entry = list(view.state.runs).find(entry => runId(entry) === requestedRun);
    if (wantsLive) {
      if (!entry?.live) {
        armPendingLinkTimeout();
        return;
      }
    } else if (!entry) {
      armPendingLinkTimeout();
      return;
    }
    applyingLink = true;
    try {
      if (wantsLive || (!wantsHistory && entry?.live &&
          (!entry.history || (!run && !view.state.usingHistory && activeRun === requestedRun)))) {
        const live = mode !== 'replay';
        const atHead = live && isLive(view.state) && activeRun === requestedRun;
        const current = atHead && target && findLinkedTarget(target, batch);
        if (current) {
          setPin(current);
          clearPendingLink();
        } else if (engine.selectLiveFrame(requestedRun, {batch, target, live})) {
          const selected = findLinkedTarget(target, batch);
          setPin(selected ?? null);
          clearPendingLink();
        } else {
          armPendingLinkTimeout();
          if (live && !isLive(view.state)) engine.goLive();
        }
        return;
      }
      clearPendingLink();
      if (entry && (activeRun !== requestedRun || (entry.history && (!view.state.usingHistory || view.state.autoHistory)))) {
        engine.selectRun(requestedRun);
      }
      if (view.state.cursorMode === 'SCRUB' || (mode === 'replay' && playing(view.state))) engine.pause();
      if (batch) engine.selectBatch(batch);
      setPin(findLinkedTarget(target, batch) ?? null);
    } finally {
      applyingLink = false;
    }
  }

  function requestPaint() {
    if (!events.signal.aborted) loop.requestFrame();
  }

  function resizeSurfaces() {
    surfaces.clear();
    card.invalidate();
    bus?.invalidate();
    requestPaint();
  }

  function render(dt, now, reduced) {
    let batchChanged = false;
    if (dirty) {
      dirty = false;
      const state = view.state;
      const run = runId(state.activeRun);
      if (run !== observedRun) {
        observedRun = run;
        observedCycles.clear();
      }
      for (const {cycle} of model.columns) {
        if (!observedCycles.has(cycle)) batchChanged ||= isLive(state);
        observedCycles.add(cycle);
      }
      const counts = counters ? countersFor(state) : null;
      const live = isLive(state);
      if (paintedRoster !== roster || paintedPin !== view.pinned || paintedRun !== run ||
          paintedBatch !== state.activeBatch || paintedLive !== live || batchChanged) {
        card.update(model, batchChanged);
        paintedRoster = roster;
        paintedPin = view.pinned;
        paintedRun = run;
        paintedBatch = state.activeBatch;
        paintedLive = live;
      }
      summary?.update(model);
      toolbar?.update();
      counters?.update(state, counts);
      sky?.update(model);
      if (bus) {
        const live = isLive(state);
        const running = playing(state);
        const replaySpeed = live ? 1 : state.replaySpeed;
        const {totals, goal} = counts;
        const elapsedBatches = list(state.completedBatches ?? state.batches);
        bus.update(model, totals.batches, {
          tierTotals: state.tierTotals, batches: elapsedBatches, processed: totals.processed, goal,
          replaySpeed, playing: running, live,
        });
        const targetsPerSec = bus.fsm.getState().targetsPerSec;
        sky.fsm.setTelemetry({
          targetsPerSec,
          progress: goal > 0 ? totals.processed / goal : 0, replaySpeed, playing: running,
        });
        audio?.updateTelemetry({
          targetsPerSec, activeWorkers: model.workers.length, live, playing: running, health: state.connState,
        });
        backdropFsm.setMotion({speed: replaySpeed, playing: running, live, utc: state.activeUtc});
        const nextStages = new Map(model.workers.map(worker => [worker.lane, worker.stage]));
        const advancedStage = [...nextStages].find(([lane, stage]) =>
          workerStages.has(lane) && workerStages.get(lane) !== stage);
        if (batchChanged || advancedStage) {
          bus.fsm.triggerBurst();
          sky.fsm.triggerStagePulse();
          if (audio) {
            const idx = advancedStage ? stageColumn(advancedStage[1]) : 4;
            audio.playStageStep(idx >= 0 ? idx : 0);
          }
        }
        workerStages = nextStages;
      }
      const message = [isLive(state) ? 'Live' : 'Replay', state.connState.toLowerCase(),
        runId(state.activeRun), view.pinned && `Pinned ${targetName(view.pinned)}`,
        historyNote.hidden ? null : historyNote.textContent].filter(Boolean).join(' · ');
      if (status.textContent !== message) status.textContent = message;
      cupola?.update(cupolaData());
    }
    if (previewDirty) {
      previewDirty = false;
      if (pointerPreview && !pointerPreview.owner.isConnected) pointerPreview = null;
      hovered = pointerPreview ? (pointerPreview.target?.summary ? pointerPreview.target :
        model.cardTargets.find(target => cellKey(target) === cellKey(pointerPreview.target)) ??
        model.targets.find(target => cellKey(target) === cellKey(pointerPreview.target))) : null;
      const pinned = view.pinned;
      const livePreview = isLive(view.state) ? latest : null;
      const isHover = hovered && cellKey(hovered) !== cellKey(pinned);
      current = isHover ? hovered : pinned ?? livePreview;
      const skyCurrent = current?.summary ? null : current;
      card.updatePreview(current, pointerPreview?.owner.matches('.cl-punch-cell, .cl-punch-summary') ? hovered : null);
      sky?.updatePreview(skyCurrent, hovered);
      inspector?.update(current, isHover ? 'hover' : pinned ? 'pinned' : 'latest');
    }
    colors ??= palette(root);
    if (backdropFsm) {
      backdropFsm.step(dt, reduced);
      if (backdropFramePending) backdropFsm.triggerPulse('frame');
      if (batchChanged) backdropFsm.triggerPulse('batch');
      backdropFramePending = false;
      const paint = cupolaCoversDeck ? null : view.surface(backdrop, 1.5);
      if (paint) backdropFsm.paint(paint.ctx, paint.width, paint.height, {colors});
    }
    card.fsm.step(dt, reduced);
    bus?.fsm.step(dt, reduced, now);
    sky?.fsm.step(dt, reduced);
    inspector?.fsm.step(dt, reduced);
    counters?.step(dt, reduced, Date.now());
    const visible = part => part && !cupolaCoversDeck && inViewport.get(part.surface ?? part.el) !== false;
    if (visible(card)) card.paint(colors);
    if (visible(bus)) bus.paint(colors);
    if (visible(inspector)) inspector.paint(colors, current?.summary ? null : current);
    if (visible(sky)) sky.paint(colors, hovered?.summary ? null : hovered);
    if (visible(synth)) synth.paint(colors);
    if (visible(counters)) counters.paint();
    if (visible(toolbar)) toolbar.paint(colors, counters.fsm);
  }

  const unsubscribe = engine.subscribe(state => {
    const prior = view.state;
    const prevAccepted = prior.stats.accepted;
    const prevDropped = verificationCounts(prior).dropped;
    if (backdropFsm && isLive(state) && state.stats.accepted > prevAccepted) {
      backdropFramePending = true;
    }
    const sameRun = runId(state.activeRun) === runId(view.state.activeRun);
    const previous = sameRun && isLive(view.state) ? model.targets : [];
    if (!sameRun) pinnedRecord = null;
    view.state = state;
    const rosterChanged = !Object.isFrozen(state) || ROSTER_INPUTS.some(key => state[key] !== prior[key]) ||
      list(state.activeCycles).join('/') !== list(prior.activeCycles).join('/');
    const modelChanged = rosterChanged || MODEL_INPUTS.some(key => state[key] !== prior[key]) || isLive(state) !== isLive(prior);
    const all = cardMode === 'all';
    if (rosterChanged) roster = buildCardRoster(state, all);
    if (modelChanged) model = modelFor(state, roster, all);
    if (analytics?.isOpen() && (rosterChanged || !sameRun || state.tierFlows !== prior.tierFlows ||
        state.tierTotals !== prior.tierTotals || state.goal !== prior.goal || state.frameCount !== prior.frameCount ||
        state.frameIndex !== prior.frameIndex)) analytics.update(analyticsSnapshot(state));
    if (!isLive(state)) latest = null;
    else if (modelChanged) {
      const available = model.targets.find(target => cellKey(target) === cellKey(latest));
      const finished = new Map(list(state.batches).map(batch => [batch.cycle, Date.parse(batch.finished_utc)]));
      const known = new Set(previous.map(cellKey));
      const incoming = model.targets.filter(target => !known.has(cellKey(target)));
      // A catalogue refresh can add rows older than the target already on screen.
      const sameHead = state.stats.accepted === prevAccepted;
      const newRows = sameHead && available ? [available, ...incoming.filter(target =>
        target.batch === available.batch ||
        finished.get(target.batch) > (finished.get(available.batch) ?? Date.parse(state.activeUtc)))] : incoming;
      latest = preferredLiveTarget(newRows, sameHead ? finished : null) ??
        available ?? preferredLiveTarget(model.targets, finished);
    }
    const previousPin = pinnedRecord;
    resolvePin();
    counters?.updateVerification(state);
    if (audio && isLive(state)) {
      if (state.stats.accepted > prevAccepted) {
        const tier = model.targets.at(-1)?.tier || 'T0';
        audio.playFramePing({freshness: counters?.fsm.getState().freshness ?? 1, tier});
      } else if (verificationCounts(state).dropped > prevDropped) {
        audio.playFramePing({dropped: true});
      }
    }
    dirty = previewDirty = true;
    applyLink();
    if (pinned && !pinned.workerOnly && cellKey(pinned) !== cellKey(previousPin)) syncRecordedPin();
    requestPaint();
  }, {readonly: true});

  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(resizeSurfaces) : null;
  if (backdrop) resize?.observe(backdrop);
  if (toolbar) resize?.observe(toolbar.el);
  const visibility = typeof window.IntersectionObserver === 'function'
    ? new window.IntersectionObserver(entries => {
      for (const entry of entries) inViewport.set(entry.target, entry.isIntersecting);
      requestPaint();
    })
    : null;
  for (const part of [card, bus, sky, synth, inspector]) {
    if (part) resize?.observe(part.surface);
  }
  for (const part of [card, bus, sky, synth, inspector, toolbar, counters]) {
    if (part) visibility?.observe(part.surface ?? part.el);
  }
  function updatePalette() {
    colors = null;
    resizeSurfaces();
  }
  const theme = new MutationObserver(updatePalette);
  for (let el = root; el; el = el.parentElement) {
    theme.observe(el, {attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-color-scheme']});
  }
  forcedColors.addEventListener?.('change', updatePalette, {signal: events.signal});
  window.addEventListener('resize', resizeSurfaces, {signal: events.signal});
  root.addEventListener('contextrestored', resizeSurfaces, {capture: true, signal: events.signal});
  const clockInterval = toolbar ? window.setInterval(() => {
    if (reducedMotion.matches) requestPaint();
  }, 1000) : null;
  if (compact) {
    consoleEl.addEventListener('click', event => {
      if (event.target.closest('a')) clearPendingLink();
    }, {signal: events.signal});
  } else {
    window.addEventListener('hashchange', () => {
      clearPendingLink();
      pendingLink = readLink();
      applyLink();
    }, {signal: events.signal});
    window.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if ((target?.matches?.('input, select, textarea')) || target?.isContentEditable) return;
      const key = event.key?.toLowerCase();
      if (key === 'w' && !event.shiftKey && !event.repeat) {
        if (openWiki()) event.preventDefault();
      } else if (key === 'm') {
        audio?.toggle();
      }
    }, {signal: events.signal});
  }

  function destroy() {
    events.abort();
    wiki?.destroy();
    analytics?.destroy();
    welcome?.destroy();
    closeCupola();
    xoVoice?.destroy();
    clearPendingLink();
    resize?.disconnect();
    visibility?.disconnect();
    theme.disconnect();
    if (clockInterval !== null) window.clearInterval(clockInterval);
    audio?.destroy();
    loop.destroy();
    unsubscribe();
    engine.destroy();
    backdrop?.remove();
    consoleEl.remove();
    mounted.delete(root);
  }

  mounted.set(root, destroy);
  window.addEventListener('pagehide', event => { if (!event.persisted) destroy(); }, {signal: events.signal});
  audio?.start();
  loop.start();
  engine.start();
  if (!compact && backdropFsm) {
    loadSkyCatalogue().then(cat => {
      if (events.signal.aborted) return;
      skyCatalogue = cat;
      backdropFsm.setCatalogue(cat);
      requestPaint();
    }).catch(() => {
      // Seeded backdrop remains active if catalogue fetch is unavailable.
    });
  }
  if (historyUrl) {
    engine.loadHistory(historyUrl).catch(() => {
      if (events.signal.aborted) return;
      historyNote.textContent = 'Replay history is unavailable.';
      historyNote.hidden = false;
      dirty = true;
      requestPaint();
    }).finally(() => {
      if (events.signal.aborted) return;
      historySettled = true;
      applyLink();
    });
  }
  return destroy;
}

function autoMount() {
  for (const root of document.querySelectorAll('[data-cygnus-live]')) mountLiveDiagrams(root, {initialTiers: OPEN_TIERS});
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoMount, {once: true});
else autoMount();
