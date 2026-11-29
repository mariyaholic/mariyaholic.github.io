export const FIXED_TOPIC = 'cygnus-astraea-live-v7-m98';
export const FIXED_KEY_ID = 'cygnus-live-2026-11-27';
export const PINNED_PUBKEY_SPKI_B64 = 'MCowBQYDK2VwAyEAb5/bQEAnvnzHPS/oge7ib8Au7rX3jTVDiElduTtUFro=';
export const MAX_ENVELOPE_BYTES = 3500;
export const MAX_PENDING_VERIFY = 32;
export const MAX_LIVE_RING = 512;

const FRAME_SCHEMA = 'cygnus.live_frame/2';
const SSE_SCHEMA = 'cygnus.live_frame/3';
const TARGETS_SCHEMA = 'cygnus.live_targets/1';
const MAX_TARGETS_BYTES = 2 * 1024 * 1024;
const HISTORY_SCHEMA = 'cygnus.live_history/1';
const CHUNK_SCHEMA = 'cygnus.live_history_chunk/1';
const RUN = /^[a-zA-Z0-9_-]{1,32}$/;
const CYCLE = /^[a-zA-Z0-9_-]{1,48}$/;
const SLUG = /^[a-zA-Z0-9_.-]{1,128}$/;
const TARGET_SLUG = /^[a-zA-Z0-9_-]{1,64}$/;
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const CYCLE_ORDER = new Intl.Collator('en', { numeric: true });
const TIERS = new Set(['T0', 'T1', 'T2', 'T3', 'closed', 'incomplete']);
const KINDS = new Set(['heartbeat', 'delta', 'batch_done']);
const STAGES = new Set(['idle', 'fetch', 'screen', 'null', 't2_vet', 'deliver']);
const SPEEDS = new Set([1, 5, 20, 60]);
const PUBLIC_LABEL = /^(?:[\p{L}\p{N} _()+,−–·-]|(?<=\d)\.(?=\d))+$/u;
const SENSITIVE_LABEL = /\b(?:localhost|stdout|stderr|traceback|password|credential|bearer)\b|(?:api[_ -]?key|private[_ -]?key|access[_ -]?token)|(?:gh[pousr]_|github_pat_|sk-|AKIA|ASIA)[A-Za-z0-9_-]{12,}|[0-9]+(?:\.[0-9]+){2,}/i;
const PUBLIC_TARGET_SOURCE = /^https:\/\/(?:exofop\.ipac\.caltech\.edu\/tess\/target\.php\?id=[0-9]+|github\.com\/mariyaholic\/ad_astra\/blob\/(?:main|[0-9a-f]{7,40})\/reports\/[a-z0-9-]+\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.(?:md|json))$/;
const LONE_SURROGATE = /[\ud800-\udfff]/u;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const publicKeys = new WeakMap();

export function bytesToBase64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function base64ToBytes(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    throw new TypeError('Invalid base64');
  }
  const bytes = Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
  if (bytesToBase64(bytes) !== value) throw new TypeError('Invalid base64');
  return bytes;
}

export function bytesToBase64url(bytes) {
  return bytesToBase64(bytes).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function base64urlToBytes(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]*$/.test(value)) {
    throw new TypeError('Invalid base64url');
  }
  const base64 = value.replaceAll('-', '+').replaceAll('_', '/');
  return base64ToBytes(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
}

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const matches = (value, pattern) => typeof value === 'string' && pattern.test(value);
const validCycle = (value) => matches(value, CYCLE) && !SENSITIVE_LABEL.test(value);
const integer = (value, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= min && value <= max;
const text = (value, max) => typeof value === 'string' &&
  (value.length <= max || (value.length <= 2 * max && [...value].length <= max)) &&
  !/[\u0000-\u001f\u007f-\u009f\ud800-\udfff]/u.test(value);
const label = (value, max) => text(value, max) && PUBLIC_LABEL.test(value) && !SENSITIVE_LABEL.test(value);
const ra = (value) => Number.isFinite(value) && value >= 0 && value < 360;
const dec = (value) => Number.isFinite(value) && value >= -90 && value <= 90;
const nullable = (value, test) => value === null || test(value);

function utcMillis(value) {
  if (!matches(value, UTC)) return NaN;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString() === value.replace('Z', '.000Z')
    ? ms : NaN;
}

function sanitizeCounts(value) {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (!entries.every(([key, count]) => TIERS.has(key) && integer(count))) return null;
  return Object.fromEntries(entries);
}

function sanitizeList(value, max, sanitize) {
  if (!Array.isArray(value) || value.length > max) return null;
  const items = value.map(sanitize);
  return items.includes(null) ? null : items;
}

function sanitizeWorker(value) {
  if (!isRecord(value)) return null;
  const { lane, target, stage, ra_deg, dec_deg } = value;
  if (!integer(lane) || !nullable(target, (name) => label(name, 80)) ||
      !STAGES.has(stage) || !nullable(ra_deg, ra) || !nullable(dec_deg, dec)) return null;
  return { lane, target, stage, ra_deg, dec_deg };
}

function sanitizeBatch(value) {
  if (!isRecord(value)) return null;
  const { cycle, finished_utc, elapsed_s } = value;
  const counts = sanitizeCounts(value.counts);
  if (!validCycle(cycle) || !Number.isFinite(utcMillis(finished_utc)) ||
      !Number.isFinite(elapsed_s) || elapsed_s < 0 || !counts) return null;
  return { cycle, finished_utc, elapsed_s, counts };
}

function sanitizeWorkerEvent(value) {
  const worker = sanitizeWorker(value);
  if (!worker) return null;
  const { slug, tic, cycle, updated_utc } = value;
  if (!nullable(slug, (id) => matches(id, TARGET_SLUG) && !SENSITIVE_LABEL.test(id)) ||
      !nullable(tic, (id) => integer(id, 1)) || !validCycle(cycle) ||
      !Number.isFinite(utcMillis(updated_utc))) return null;
  return { ...worker, slug, tic, cycle, updated_utc };
}

function publicTargetSource(value) {
  return text(value, 256) && PUBLIC_TARGET_SOURCE.test(value) && !value.includes('..') &&
    !SENSITIVE_LABEL.test(value.split('/reports/')[1]?.replaceAll('/', ' ') ?? '');
}

function sanitizeTarget(value) {
  if (!isRecord(value)) return null;
  const {
    slug, name, tic, batch, ra_deg, dec_deg, frame, epoch, tier, disposition,
    depth_ppm, depth_err_ppm, event_bjd, time_scale, tmag, period_days, loc, source_url,
  } = value;
  if (!matches(slug, TARGET_SLUG) || SENSITIVE_LABEL.test(slug) || !label(name, 80) || !integer(tic, 1) ||
      !validCycle(batch) || !ra(ra_deg) || !dec(dec_deg) ||
      frame !== 'ICRS' || epoch !== 'J2015.5' || time_scale !== 'BJD_TDB' ||
      !TIERS.has(tier) || !nullable(disposition, (item) => label(item, 64)) ||
      !nullable(loc, (item) => label(item, 32)) || !nullable(source_url, publicTargetSource) ||
      ![depth_ppm, depth_err_ppm, event_bjd, tmag, period_days].every(
        (item) => nullable(item, Number.isFinite),
      )) return null;
  return {
    slug, name, tic, batch, ra_deg, dec_deg, frame, epoch, tier, disposition,
    depth_ppm, depth_err_ppm, event_bjd, time_scale, tmag, period_days, loc, source_url,
  };
}

const rejected = (reason) => ({ ok: false, reason });

export function validateFrameBody(value, {
  nowMs = Date.now(), checkFreshness = true, maxAgeS = 3600, maxFutureS = 120,
  schema = FRAME_SCHEMA,
} = {}) {
  if (!isRecord(value) || (schema !== FRAME_SCHEMA && schema !== SSE_SCHEMA)) return rejected('schema');
  const {
    run, seq, utc, kind, expected_interval_s, session, host, processed_targets,
    target_goal, n_batches, spoc_sectors, current_cycle,
  } = value;
  const time = utcMillis(utc);
  if (!matches(run, RUN) || !integer(seq, 1) || !Number.isFinite(time) ||
      !KINDS.has(kind) || !integer(expected_interval_s, schema === SSE_SCHEMA ? 2 : 30, 1800) ||
      !label(session, 40) || !label(host, 40) || !integer(processed_targets, 0, 100000) ||
      !integer(target_goal, 1, 100000) || !integer(n_batches, 0, 10000) ||
      !nullable(spoc_sectors, (count) => integer(count, 0, 500)) ||
      (current_cycle !== '' && !validCycle(current_cycle))) return rejected('schema');

  const tier_totals = sanitizeCounts(value.tier_totals);
  const workers = sanitizeList(value.workers, 16, sanitizeWorker);
  const recent_batches = sanitizeList(value.recent_batches, 8, sanitizeBatch);
  const targets = Object.hasOwn(value, 'targets') ? sanitizeList(value.targets, 20, sanitizeTarget) : [];
  const recentEvents = Object.hasOwn(value, 'recent_events')
    ? schema === SSE_SCHEMA && sanitizeList(value.recent_events, 16, sanitizeWorkerEvent) : undefined;
  if (!tier_totals || !workers || !recent_batches || !targets) return rejected('schema');
  if (recentEvents === false || recentEvents === null) return rejected('schema');
  if (checkFreshness && (nowMs - time > maxAgeS * 1000 || time - nowMs > maxFutureS * 1000)) {
    return rejected('stale');
  }
  return {
    ok: true,
    body: {
      run, seq, utc, kind, expected_interval_s, session, host, processed_targets,
      target_goal, n_batches, spoc_sectors, tier_totals, current_cycle, workers, recent_batches, targets,
      ...(recentEvents ? { recent_events: recentEvents } : {}),
    },
  };
}

function verificationKey(subtle, spki) {
  let cache = publicKeys.get(subtle);
  if (cache?.importKey !== subtle.importKey) {
    cache = { importKey: subtle.importKey, keys: new Map() };
    publicKeys.set(subtle, cache);
  }
  const { keys } = cache;
  if (!keys.has(spki)) {
    if (keys.size >= 8) keys.delete(keys.keys().next().value);
    const key = subtle.importKey('spki', base64ToBytes(spki), 'Ed25519', false, ['verify']);
    keys.set(spki, key);
    key.catch(() => {
      if (keys.get(spki) === key) keys.delete(spki);
    });
  }
  return keys.get(spki);
}

export async function verifySignedEnvelope(envelopeRaw, options = {}) {
  const expectedKid = options.expectedKid ?? options.kid ?? FIXED_KEY_ID;
  const pubkeySpkiB64 = options.pubkeySpkiB64 ?? PINNED_PUBKEY_SPKI_B64;
  if (typeof envelopeRaw !== 'string') return rejected('schema');
  if (envelopeRaw.length > MAX_ENVELOPE_BYTES ||
      encoder.encode(envelopeRaw).byteLength > MAX_ENVELOPE_BYTES) return rejected('oversized');

  let envelope;
  try {
    envelope = JSON.parse(envelopeRaw);
  } catch {
    return rejected('schema');
  }
  if (!isRecord(envelope) || (envelope.schema !== FRAME_SCHEMA && envelope.schema !== SSE_SCHEMA) ||
      envelope.kid !== expectedKid ||
      typeof envelope.payload !== 'string' || LONE_SURROGATE.test(envelope.payload) ||
      typeof envelope.sig !== 'string') {
    return rejected('schema');
  }

  const subtle = globalThis.crypto?.subtle;
  if (!subtle?.importKey || !subtle.verify) return rejected('crypto_unavailable');

  let signature;
  try {
    if (envelope.sig.length !== 86) return rejected('invalid_sig');
    signature = base64urlToBytes(envelope.sig);
  } catch {
    return rejected('invalid_sig');
  }

  try {
    const key = await verificationKey(subtle, pubkeySpkiB64);
    if (!await subtle.verify('Ed25519', key, signature, encoder.encode(envelope.payload))) {
      return rejected('invalid_sig');
    }
  } catch {
    return rejected('crypto_unavailable');
  }

  let body;
  try {
    body = JSON.parse(envelope.payload);
  } catch {
    return rejected('schema');
  }
  return validateFrameBody(body, { ...options, schema: envelope.schema });
}

const LINK_FIELDS = ['run', 'batch', 'target', 'mode'];
const LINK_PATTERNS = { run: RUN, batch: CYCLE, target: SLUG, mode: /^(live|replay)$/ };

export function parseDeepLink(hashStr) {
  const hash = typeof hashStr === 'string' && hashStr.startsWith('#') ? hashStr.slice(1) : '';
  const params = new URLSearchParams(hash);
  return Object.fromEntries(LINK_FIELDS.map((key) => {
    const values = params.getAll(key);
    return [key, values.length === 1 && matches(values[0], LINK_PATTERNS[key]) ? values[0] : null];
  }));
}

export function formatDeepLink(link = {}) {
  const params = new URLSearchParams();
  for (const key of LINK_FIELDS) {
    if (matches(link[key], LINK_PATTERNS[key])) params.set(key, link[key]);
  }
  return params.size ? `#${params}` : '';
}

async function readHistory(fetchFn, manifestUrl, signal) {
  const subtle = globalThis.crypto?.subtle;
  if (typeof subtle?.digest !== 'function') throw new Error('crypto_unavailable');
  const get = async (url) => {
    const response = await fetchFn(url, { signal });
    if (!response.ok) throw new Error(`History fetch failed (${response.status})`);
    return response;
  };
  const manifest = await (await get(manifestUrl)).json();
  if (!isRecord(manifest) || manifest.schema !== HISTORY_SCHEMA ||
      !Number.isFinite(utcMillis(manifest.generated_utc)) ||
      !matches(manifest.default_run, RUN) || !Array.isArray(manifest.runs)) {
    throw new Error('Invalid history manifest');
  }
  const directory = manifestUrl.split(/[?#]/, 1)[0].replace(/[^/]*$/, '');
  const history = new Map();

  for (const entry of manifest.runs) {
    if (!isRecord(entry)) throw new Error('Invalid history run');
    const { run, title, total_targets, recorded_targets, n_batches, chunks } = entry;
    const tier_totals = sanitizeCounts(entry.tier_totals);
    if (!matches(run, RUN) || history.has(run) || !text(title, 256) ||
        ![total_targets, recorded_targets, n_batches].every((count) => integer(count)) ||
        !tier_totals || !Array.isArray(chunks)) throw new Error('Invalid history run');
    const batches = [];
    const targets = [];

    for (const ref of chunks) {
      if (!isRecord(ref) || !matches(ref.id, SLUG) ||
          !matches(ref.path, /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.json$/) ||
          !matches(ref.sha256, /^[a-fA-F0-9]{64}$/) ||
          !integer(ref.n_targets) || !integer(ref.n_batches)) {
        throw new Error('Invalid history chunk reference');
      }
      const bytes = await (await get(directory + ref.path)).arrayBuffer();
      const digest = new Uint8Array(await subtle.digest('SHA-256', bytes));
      const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (hex !== ref.sha256.toLowerCase()) throw new Error(`History SHA-256 mismatch for ${ref.id}`);
      const chunk = JSON.parse(decoder.decode(bytes));
      if (!isRecord(chunk) || chunk.schema !== CHUNK_SCHEMA || chunk.run !== run ||
          !Array.isArray(chunk.batches) || chunk.batches.length !== ref.n_batches ||
          !Array.isArray(chunk.targets) || chunk.targets.length !== ref.n_targets) {
        throw new Error(`Invalid history chunk ${ref.id}`);
      }
      const chunkTargets = sanitizeList(chunk.targets, ref.n_targets, sanitizeTarget);
      if (!chunkTargets) throw new Error(`Invalid history targets in ${ref.id}`);
      const offset = targets.length;
      for (const target of chunkTargets) targets.push(target);
      for (const value of chunk.batches) {
        const batch = sanitizeBatch(value);
        if (!batch || !integer(value.index) || !Array.isArray(value.target_indices) ||
            !value.target_indices.every((index) => integer(index, 0, chunkTargets.length - 1))) {
          throw new Error(`Invalid history batch in ${ref.id}`);
        }
        batches.push({
          ...batch,
          index: value.index,
          target_indices: value.target_indices.map((index) => index + offset),
        });
      }
    }

    batches.sort((a, b) => a.index - b.index);
    const summary = { run, title, total_targets, recorded_targets, n_batches, tier_totals };
    history.set(run, { summary, batches, targets });
  }
  if (!history.has(manifest.default_run)) throw new Error('Unknown default history run');
  return { history, defaultRun: manifest.default_run };
}

export function createLiveEngine({
  EventSourceCtor = globalThis.EventSource,
  fetchFn = (...args) => globalThis.fetch(...args),
  nowFn = Date.now,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
  randomFn = Math.random,
  pubkeySpkiB64 = PINNED_PUBKEY_SPKI_B64,
  kid = FIXED_KEY_ID,
  topic = FIXED_TOPIC,
  streamUrl = globalThis.document?.querySelector?.('[data-cygnus-live][data-stream-url]')?.dataset?.streamUrl,
  checkFreshness = true,
  historyUrl,
} = {}) {
  if (!matches(topic, /^[a-zA-Z0-9_-]{1,64}$/)) throw new TypeError('Invalid ntfy topic');
  const directUrl = streamUrl ? new URL(streamUrl, globalThis.document?.baseURI) : null;
  if (directUrl && (!['https:', 'http:'].includes(directUrl.protocol) || directUrl.username || directUrl.password)) {
    throw new TypeError('Invalid live stream URL');
  }
  const targetsUrl = directUrl && new URL(directUrl.origin);
  if (targetsUrl) {
    const path = directUrl.pathname.replace(/\/events\/?$/, '/targets');
    targetsUrl.pathname = path === directUrl.pathname ? '/targets' : path;
  }

  let cursorMode = 'LIVE';
  let connState = 'CONNECTING';
  let activeRun = null;
  let frameIndex = -1;
  let activeBatch = null;
  let activeTarget = null;
  let activeTargetBatch = null;
  let selectedWorkerLane = null;
  let replaySpeed = 1;
  let expectedIntervalS = directUrl ? 2 : 360;
  let lastVerifiedUtc = null;
  let historyLoaded = false;

  const stats = {
    accepted: 0, droppedInvalidSig: 0, droppedSchema: 0, droppedReplay: 0,
    droppedOverflow: 0, droppedStale: 0, reconnects: 0,
  };
  const listeners = new Set();
  const liveRing = [];
  const liveCatalogs = new Map();
  const runSeqByRun = new Map();
  const pending = [];
  let frames = [];
  let history = new Map();
  let usingHistory = false;
  let historyLoad = null;
  let started = false;
  let destroyed = false;
  let verifying = false;
  let source = null;
  let staleTimer = null;
  let reconnectTimer = null;
  let replayTimer = null;
  let retryDelay = 2000;
  let lastAcceptedNtfyId = null;
  let lastAcceptedDirectId = null;
  let lastCatalogAttempt = null;
  const catalogLoads = new Map();

  function getState() {
    const recorded = usingHistory ? history.get(activeRun) : null;
    const current = frames[frameIndex];
    const bufferPosition = frameIndex >= 0 ? frameIndex + 1 : 0;
    const rawSeq = runSeqByRun.get(activeRun) ?? 0;
    const currentRawSeq = Number.isSafeInteger(current?.seq) ? current.seq : 0;
    // live_stream serve stamps seq with Unix epoch ms so restarts stay monotonic; never display timestamps as counts.
    const isEpochSeq = rawSeq >= 1_000_000_000 || currentRawSeq >= 1_000_000_000;
    const liveBatches = Math.max(
      Number.isSafeInteger(current?.n_batches) ? current.n_batches : 0,
      liveCatalogs.get(activeRun)?.liveBatchCatalog.size ?? 0,
    );
    const currentSeq = isEpochSeq ? bufferPosition : (currentRawSeq || bufferPosition);
    const totalFrames = isEpochSeq
      ? Math.max(liveBatches, frames.length)
      : Math.max(rawSeq, currentSeq, frames.length);
    const runStats = recorded ? {
      frameSeq: bufferPosition,
      totalFrames: frames.length,
      bufferedFrames: frames.length,
      verifiedTotal: recorded.batches.length,
      sessionVerified: recorded.batches.length,
      dropped: 0,
    } : {
      frameSeq: cursorMode === 'LIVE' ? totalFrames : currentSeq,
      totalFrames,
      bufferedFrames: frames.length,
      verifiedTotal: isEpochSeq ? Math.max(liveBatches, stats.accepted) : Math.max(totalFrames, stats.accepted),
      sessionVerified: stats.accepted,
      dropped: stats.droppedInvalidSig + stats.droppedSchema + stats.droppedReplay +
        stats.droppedOverflow + stats.droppedStale,
    };
    const runs = new Map(Array.from(history, ([run, record]) => [run, { ...record.summary, history: true }]));
    const latestLiveByRun = new Map(liveRing.map(frame => [frame.run, frame]));
    for (const frame of latestLiveByRun.values()) {
      const existing = runs.get(frame.run);
      runs.set(frame.run, existing ? { ...existing, live: true } : {
        run: frame.run,
        live: true,
        title: frame.run,
        total_targets: frame.target_goal,
        recorded_targets: frame.processed_targets,
        n_batches: frame.n_batches,
        tier_totals: frame.tier_totals,
      });
    }
    let historyTotals = null;
    let historyProcessed = null;
    let completedBatches = null;
    if (recorded && frameIndex >= 0) {
      const elapsedBatches = frames.slice(0, frameIndex + 1);
      completedBatches = elapsedBatches;
      const sums = {};
      let anyCounts = false;
      for (const batch of elapsedBatches) {
        if (!batch?.counts) continue;
        anyCounts = true;
        for (const [tier, value] of Object.entries(batch.counts)) {
          if (Number.isFinite(value)) sums[tier] = (sums[tier] ?? 0) + value;
        }
      }
      if (anyCounts) {
        historyTotals = sums;
        historyProcessed = ['T0', 'T1', 'T2', 'T3', 'closed'].reduce((sum, key) => sum + (sums[key] ?? 0), 0);
      }
    }
    const activeTimed = (completedBatches ?? current?.recent_batches ?? [])
      .filter((entry) => Number.isFinite(entry?.elapsed_s) && entry.elapsed_s > 0);
    const countFindings = (counts) => counts ? (counts.T1 ?? 0) + (counts.T2 ?? 0) + (counts.T3 ?? 0) : 0;
    const countScreened = (counts) => counts
      ? (counts.T0 ?? 0) + (counts.T1 ?? 0) + (counts.T2 ?? 0) + (counts.T3 ?? 0) + (counts.closed ?? 0)
      : 0;
    let elapsedSeconds = 0;
    let timedFindings = 0;
    let timedTargets = 0;
    for (const entry of activeTimed) {
      elapsedSeconds += entry.elapsed_s;
      timedFindings += countFindings(entry.counts);
      timedTargets += countScreened(entry.counts);
    }
    const activeUtc = (recorded ? current?.finished_utc : current?.utc) ?? null;
    const refMs = Math.max(
      nowFn(),
      Number.isFinite(utcMillis(lastVerifiedUtc ?? '')) ? utcMillis(lastVerifiedUtc) : 0,
      Number.isFinite(utcMillis(activeUtc ?? '')) ? utcMillis(activeUtc) : 0,
    );
    const seenBatches = new Map();
    for (const [run, record] of history) {
      for (const entry of record.batches) seenBatches.set(`${run}/${entry.cycle}`, { run, entry });
    }
    for (const [run, { liveBatchCatalog }] of liveCatalogs) {
      for (const entry of liveBatchCatalog.values()) seenBatches.set(`${run}/${entry.cycle}`, { run, entry });
    }
    const day = { findings: 0, targets: 0, batches: 0 };
    const week = { findings: 0, targets: 0, batches: 0 };
    const historySeries = [];
    for (const { run, entry } of seenBatches.values()) {
      const { cycle, finished_utc: finishedUtc, elapsed_s: elapsedS, counts } = entry;
      const finishedMs = utcMillis(finishedUtc);
      if (!Number.isFinite(finishedMs)) continue;
      const targets = countScreened(counts);
      const findings = countFindings(counts);
      historySeries.push({
        cycle, run, finishedUtc, finishedMs, elapsedS, targets, findings,
        ratePerHr: elapsedS > 0 ? (findings / elapsedS) * 3600 : null,
      });
      const ageMs = refMs - finishedMs;
      if (ageMs < -300_000) continue;
      if (ageMs <= 86_400_000) {
        day.findings += findings;
        day.targets += targets;
        day.batches += 1;
      }
      if (ageMs <= 7 * 86_400_000) {
        week.findings += findings;
        week.targets += targets;
        week.batches += 1;
      }
    }
    historySeries.sort((a, b) => a.finishedMs - b.finishedMs || CYCLE_ORDER.compare(a.cycle, b.cycle) ||
      a.cycle.localeCompare(b.cycle, 'en') || a.run.localeCompare(b.run, 'en'));
    let cumulativeTargets = 0;
    let cumulativeFindings = 0;
    const targetsByRun = new Map();
    for (const point of historySeries) {
      cumulativeTargets += point.targets;
      cumulativeFindings += point.findings;
      const runTargets = (targetsByRun.get(point.run) ?? 0) + point.targets;
      targetsByRun.set(point.run, runTargets);
      point.cumulativeTargets = cumulativeTargets;
      point.cumulativeFindings = cumulativeFindings;
      point.runCumulativeTargets = runTargets;
    }
    const project = { findings: 0, targets: 0, batches: 0, runs: runs.size };
    for (const [run, summary] of runs) {
      const liveHead = latestLiveByRun.get(run);
      const tierTotals = liveHead?.tier_totals ?? summary.tier_totals;
      const totalTargets = liveHead ? liveHead.processed_targets : summary.total_targets;
      const nBatches = liveHead ? liveHead.n_batches : summary.n_batches;
      project.findings += countFindings(tierTotals);
      project.targets += Math.max(countScreened(tierTotals), Number.isFinite(totalTargets) ? totalTargets : 0);
      project.batches += Number.isFinite(nBatches) ? nBatches : 0;
    }
    const rollups = {
      rateFindingsPerHr: elapsedSeconds > 0 ? (timedFindings / elapsedSeconds) * 3600 : null,
      rateTargetsPerHr: elapsedSeconds > 0 ? (timedTargets / elapsedSeconds) * 3600 : null,
      timedBatches: activeTimed.length,
      elapsedSeconds,
      day,
      week,
      project,
      historySeries,
    };
    const catalog = liveCatalogs.get(activeRun);
    const batches = recorded?.batches ?? Array.from(catalog?.liveBatchCatalog.values() ?? []).sort((a, b) =>
      a.finished_utc.localeCompare(b.finished_utc) || CYCLE_ORDER.compare(a.cycle, b.cycle) ||
      a.cycle.localeCompare(b.cycle, 'en'));
    const targets = recorded?.targets ?? Array.from(catalog?.liveTargetCatalog.values() ?? []);
    const activeCycles = recorded || !catalog ? [] : Array.from(catalog.activeCycles.values())
      .filter(cycle => !catalog.liveBatchCatalog.has(cycle)).sort(CYCLE_ORDER.compare);
    return structuredClone({
      cursorMode, connState, activeRun, usingHistory, frameIndex, frameCount: frames.length, activeBatch,
      activeCycles,
      activeTarget, activeTargetBatch, selectedWorkerLane, replaySpeed,
      activeUtc,
      processed: historyProcessed ?? current?.processed_targets ?? null,
      goal: current?.target_goal ?? recorded?.summary.total_targets ?? null,
      workers: current?.workers ?? [],
      recentEvents: current?.recent_events ?? [],
      batches,
      completedBatches: completedBatches ?? current?.recent_batches ?? [],
      targets,
      tierTotals: historyTotals ?? recorded?.summary.tier_totals ?? current?.tier_totals ?? {},
      spocSectors: current?.spoc_sectors ?? null,
      host: current?.host ?? null,
      session: current?.session ?? null,
      expectedIntervalS, lastVerifiedUtc, stats, runStats, rollups, runs: [...runs.values()], historyLoaded,
    });
  }

  function notify() {
    if (listeners.size === 0) return;
    const snapshot = getState();
    for (const listener of [...listeners]) {
      try {
        listener(structuredClone(snapshot));
      } catch (error) {
        globalThis.reportError?.(error);
      }
    }
  }

  function framesForRun(run) {
    return liveRing.filter((frame) => frame.run === run);
  }

  function findTarget(run, slug, batch, recorded = null) {
    if (recorded) return recorded.targets.find((entry) => entry.slug === slug && (batch == null || entry.batch === batch));
    const targets = liveCatalogs.get(run)?.liveTargetCatalog;
    if (!targets) return;
    if (batch != null) return targets.get(`${batch}/${slug}`);
    for (const entry of targets.values()) {
      if (entry.slug === slug) return entry;
    }
  }

  function hasLiveBatch(run, cycle) {
    const catalog = liveCatalogs.get(run);
    return Boolean(catalog && (catalog.liveBatchCatalog.has(cycle) ||
      Array.from(catalog.activeCycles.values()).includes(cycle) ||
      Array.from(catalog.liveTargetCatalog.values()).some((target) => target.batch === cycle)));
  }

  function pinTarget(target) {
    activeTarget = target?.slug ?? null;
    activeTargetBatch = target?.batch ?? null;
  }

  function seek(index) {
    frameIndex = frames.length ? Math.min(Math.max(index, 0), frames.length - 1) : -1;
    const current = frames[frameIndex];
    activeBatch = (usingHistory ? current?.cycle : current?.current_cycle) || null;
    if (selectedWorkerLane !== null && !current?.workers?.some((worker) => worker.lane === selectedWorkerLane)) {
      selectedWorkerLane = null;
    }
    const recorded = usingHistory ? history.get(activeRun) : null;
    if (activeTarget && !findTarget(activeRun, activeTarget, activeTargetBatch, recorded)) pinTarget(null);
  }

  function followHead() {
    const head = liveRing.at(-1);
    const run = head?.run ?? null;
    if (activeRun !== run) pinTarget(null);
    activeRun = run;
    usingHistory = false;
    frames = framesForRun(run);
    seek(frames.length - 1);
  }

  function refreshTimeline() {
    if (usingHistory || !activeRun) return;
    const current = frames[frameIndex];
    const retained = framesForRun(activeRun);
    const index = current ? retained.indexOf(current) : 0;
    // A held frame can outlive its entry in the live ring.
    if (index >= 0) {
      frames = retained;
      frameIndex = frames.length ? index : -1;
    } else {
      frames = [current, ...retained.slice(-(MAX_LIVE_RING - 1))];
      frameIndex = 0;
    }
  }

  function stopReplay() {
    if (replayTimer !== null) clearIntervalFn(replayTimer);
    replayTimer = null;
  }

  function hold(mode = 'PAUSED') {
    stopReplay();
    cursorMode = mode;
  }

  function scheduleReplay() {
    stopReplay();
    replayTimer = setIntervalFn(() => {
      if (cursorMode !== 'REPLAY') return;
      seek(frameIndex + 1);
      if (frameIndex === frames.length - 1) hold();
      notify();
    }, 1000 / replaySpeed);
  }

  function stopStaleTimer() {
    if (staleTimer !== null) clearTimeoutFn(staleTimer);
    staleTimer = null;
  }

  function armStaleTimer(ageMs = 0) {
    if (connState === 'STALE' && ageMs >= 2 * expectedIntervalS * 1000 && staleTimer !== null) return;
    stopStaleTimer();
    const remaining = 2 * expectedIntervalS * 1000 - ageMs;
    const stale = () => {
      connState = 'STALE';
      staleTimer = setTimeoutFn(offline, Math.min(30000, 2 * expectedIntervalS * 1000));
    };
    if (remaining <= 0) stale();
    else staleTimer = setTimeoutFn(() => {
      stale();
      notify();
    }, remaining);
  }

  function sameTelemetryState(prev, next) {
    if (!prev || !next || prev.run !== next.run) return false;
    if (prev.processed_targets !== next.processed_targets || prev.target_goal !== next.target_goal ||
        prev.n_batches !== next.n_batches || prev.spoc_sectors !== next.spoc_sectors ||
        prev.current_cycle !== next.current_cycle || prev.host !== next.host || prev.session !== next.session) {
      return false;
    }
    return JSON.stringify([prev.tier_totals, prev.workers, prev.recent_batches, prev.targets, prev.recent_events ?? null]) ===
      JSON.stringify([next.tier_totals, next.workers, next.recent_batches, next.targets, next.recent_events ?? null]);
  }

  function mergeLiveCatalog(run, batches, targets, version = null) {
    if (!liveCatalogs.has(run)) {
      liveCatalogs.set(run, {
        liveBatchCatalog: new Map(), liveTargetCatalog: new Map(), versions: new Map(), activeCycles: new Map(),
      });
    }
    const { liveBatchCatalog, liveTargetCatalog, versions, activeCycles } = liveCatalogs.get(run);
    let changed = false;
    const merge = (catalog, key, row) => {
      const prior = versions.get(key);
      if (version && (prior === null || (prior && (prior.utc > version.utc ||
          (prior.utc === version.utc && prior.seq > version.seq))))) return;
      versions.set(key, version);
      if (version && JSON.stringify(catalog.get(key)) === JSON.stringify(row)) return;
      catalog.set(key, row);
      changed = true;
    };
    for (const batch of batches) merge(liveBatchCatalog, batch.cycle, batch);
    for (const [shard, cycle] of activeCycles) {
      if (liveBatchCatalog.has(cycle)) {
        activeCycles.delete(shard);
        changed = true;
      }
    }
    for (const target of targets) merge(liveTargetCatalog, `${target.batch}/${target.slug}`, target);
    return changed;
  }

  function noteActiveCycles(body) {
    const {activeCycles, liveBatchCatalog} = liveCatalogs.get(body.run);
    const cycles = new Set();
    for (const worker of body.workers) {
      const event = body.recent_events?.findLast((row) =>
        row.lane === worker.lane && row.target === worker.target && row.stage === worker.stage);
      if (event) cycles.add(event.cycle);
    }
    if (body.workers.length) cycles.add(body.current_cycle);
    for (const cycle of cycles) {
      if (!cycle || cycle === 'idle') continue;
      const number = /-b(\d+)$/.exec(cycle)?.[1];
      const shard = number === undefined ? 'other' : Math.floor(Number(number) / 100);
      if (liveBatchCatalog.has(cycle)) {
        if (activeCycles.get(shard) === cycle) activeCycles.delete(shard);
      } else {
        activeCycles.set(shard, cycle);
      }
    }
  }

  async function refreshTargetCatalog(body) {
    const previous = lastCatalogAttempt;
    if (previous?.run === body.run && body.n_batches <= previous.n_batches &&
        body.processed_targets <= previous.processed_targets && nowFn() < previous.retryAt) return;
    if (catalogLoads.size >= 2) return;
    const attempt = {run: body.run, n_batches: body.n_batches, processed_targets: body.processed_targets, retryAt: Infinity};
    lastCatalogAttempt = attempt;
    const load = new AbortController();
    const retry = () => {
      if (lastCatalogAttempt === attempt) attempt.retryAt = nowFn() + 5000;
    };
    const timer = setTimeoutFn(() => {
      catalogLoads.delete(load);
      load.abort();
      retry();
    }, 15000);
    catalogLoads.set(load, timer);
    let success = false;
    try {
      const response = await fetchFn(targetsUrl.href, { signal: load.signal, cache: 'no-cache', redirect: 'error' });
      if (!response.ok || load.signal.aborted) return;
      if (Number(response.headers.get('Content-Length')) > MAX_TARGETS_BYTES) return;
      const raw = await response.text();
      if (load.signal.aborted || raw.length > MAX_TARGETS_BYTES ||
          encoder.encode(raw).byteLength > MAX_TARGETS_BYTES) return;
      const data = JSON.parse(raw);
      const catalogUtc = utcMillis(data?.utc);
      if (data?.schema !== TARGETS_SCHEMA || data.run !== body.run ||
          !Number.isFinite(catalogUtc) || !Array.isArray(data.batches) ||
          data.n_batches !== data.batches.length || !Array.isArray(data.targets)) return;
      const batches = data.batches.map(sanitizeBatch).filter(Boolean);
      const batchCycles = new Set(batches.map(batch => batch.cycle));
      const existingBatches = liveCatalogs.get(body.run)?.liveBatchCatalog;
      const targets = data.targets.map(sanitizeTarget).filter(target =>
        target && (batchCycles.has(target.batch) || existingBatches?.has(target.batch)));
      success = batchCycles.size >= body.n_batches;
      if (mergeLiveCatalog(body.run, batches, targets, {utc: catalogUtc, seq: body.seq})) notify();
    } catch {
      // The stream remains available when the catalog request fails.
    } finally {
      if (catalogLoads.delete(load)) clearTimeoutFn(timer);
      if (!success && !load.signal.aborted) retry();
    }
  }

  function accept(body, ntfyId, direct) {
    if (body.seq <= (runSeqByRun.get(body.run) ?? 0)) {
      stats.droppedReplay += 1;
      return;
    }
    runSeqByRun.set(body.run, body.seq);
    if (ntfyId) lastAcceptedNtfyId = ntfyId;
    if (direct) lastAcceptedDirectId = `${body.run}:${body.seq}`;
    expectedIntervalS = body.expected_interval_s;
    const signedAt = utcMillis(body.utc);
    lastVerifiedUtc = new Date(signedAt).toISOString();
    const age = Math.max(0, nowFn() - signedAt);
    if (age < 2 * expectedIntervalS * 1000) {
      retryDelay = 2000;
      connState = 'FRESH';
    }
    armStaleTimer(age);
    if (direct) void refreshTargetCatalog(body);
    if (body.kind === 'heartbeat' && sameTelemetryState(liveRing.at(-1), body)) {
      return;
    }
    mergeLiveCatalog(body.run, body.recent_batches, body.targets);
    noteActiveCycles(body);
    liveRing.push(body);
    const evicted = liveRing.length > MAX_LIVE_RING ? liveRing.shift() : null;
    stats.accepted += 1;
    if (cursorMode === 'LIVE') followHead();
    else if (!usingHistory && (body.run === activeRun || evicted?.run === activeRun)) refreshTimeline();
  }

  async function drainPending() {
    if (verifying) return;
    verifying = true;
    try {
      while (!destroyed && pending.length) {
        const { envelope, ntfyId, direct, connection } = pending.shift();
        const result = await verifySignedEnvelope(envelope, { pubkeySpkiB64, kid, checkFreshness, nowMs: nowFn() });
        if (destroyed || source !== connection) continue;
        if (result.ok) accept(result.body, ntfyId, direct);
        else if (result.reason === 'stale') stats.droppedStale += 1;
        else if (result.reason === 'invalid_sig' || result.reason === 'crypto_unavailable') stats.droppedInvalidSig += 1;
        else stats.droppedSchema += 1;
        notify();
      }
    } finally {
      verifying = false;
    }
  }

  function receive(event, connection) {
    if (destroyed || source !== connection) return;
    let message;
    try {
      // Account for JSON escaping in the ntfy wrapper before parsing it.
      if (typeof event.data === 'string' && event.data.length <= 6 * MAX_ENVELOPE_BYTES + 4096) {
        message = JSON.parse(event.data);
      }
    } catch {
      // Invalid transport data is counted below.
    }
    if (isRecord(message) && message.event !== undefined && message.event !== 'message') return;
    const direct = directUrl !== null && isRecord(message) && message.event === undefined;
    if (!direct && (!isRecord(message) || message.event !== 'message' || typeof message.message !== 'string' ||
        (message.topic !== undefined && message.topic !== topic))) {
      stats.droppedSchema += 1;
      notify();
      return;
    }
    if (pending.length + Number(verifying) >= MAX_PENDING_VERIFY) {
      stats.droppedOverflow += 1;
      notify();
      return;
    }
    const id = direct ? null : message.id ?? event.lastEventId;
    const ntfyId = matches(id, /^[A-Za-z0-9_-]{1,128}$/) && !/^(all|latest)$/i.test(id) ? id : null;
    pending.push({ envelope: direct ? event.data : message.message, ntfyId, direct, connection });
    void drainPending();
  }

  function closeSource() {
    const connection = source;
    source = null;
    pending.length = 0;
    connection?.close();
    for (const [load, timer] of catalogLoads) {
      clearTimeoutFn(timer);
      load.abort();
    }
    catalogLoads.clear();
    lastCatalogAttempt = null;
  }

  function offline() {
    closeSource();
    stopStaleTimer();
    connState = 'OFFLINE';
    if (typeof EventSourceCtor === 'function') {
      const jitter = Math.max(0, Math.min(1, randomFn())) * retryDelay * 0.25;
      reconnectTimer = setTimeoutFn(() => {
        reconnectTimer = null;
        connect(true);
      }, Math.min(60000, retryDelay + jitter));
      retryDelay = Math.min(60000, retryDelay * 2);
    }
    notify();
  }

  function connect(reconnecting = false) {
    if (destroyed) return;
    if (reconnecting) stats.reconnects += 1;
    if (typeof EventSourceCtor !== 'function') {
      offline();
      return;
    }
    const since = lastAcceptedNtfyId ?? '30m';
    const url = directUrl ? new URL(directUrl) : new URL(`https://ntfy.sh/${topic}/sse?since=${encodeURIComponent(since)}`);
    if (directUrl && lastAcceptedDirectId) url.searchParams.set('since', lastAcceptedDirectId);
    let connection;
    try {
      connection = new EventSourceCtor(url.href);
    } catch {
      offline();
      return;
    }
    source = connection;
    connState = 'CONNECTING';
    connection.onopen = () => {};
    connection.onmessage = (event) => receive(event, connection);
    const disconnect = () => {
      if (source === connection) offline();
    };
    connection.onerror = disconnect;
    connection.onclose = disconnect;
    connection.addEventListener?.('close', disconnect);
    armStaleTimer();
    notify();
  }

  function selectRun(run) {
    if (!matches(run, RUN)) return;
    const recorded = history.get(run);
    const nextFrames = recorded?.batches ?? framesForRun(run);
    if (!recorded && !nextFrames.length) return;
    hold();
    if (activeRun !== run) pinTarget(null);
    activeRun = run;
    usingHistory = Boolean(recorded);
    frames = nextFrames;
    seek(0);
    notify();
  }

  return {
    start() {
      if (started || destroyed) return;
      started = true;
      connect();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (cursorMode === 'REPLAY' || cursorMode === 'SCRUB') hold();
      stopStaleTimer();
      if (reconnectTimer !== null) clearTimeoutFn(reconnectTimer);
      historyLoad?.abort();
      closeSource();
      connState = 'OFFLINE';
      listeners.clear();
    },
    async loadHistory(url = historyUrl) {
      if (destroyed) return;
      if (typeof url !== 'string' || !url) throw new TypeError('A history manifest URL is required');
      historyLoad?.abort();
      const load = new AbortController();
      historyLoad = load;
      try {
        const record = await readHistory(fetchFn, url, load.signal);
        if (load.signal.aborted) return;
        history = record.history;
        historyLoaded = true;
        if (!activeRun || usingHistory) {
          const run = history.has(activeRun) ? activeRun : record.defaultRun;
          selectRun(run);
        } else {
          notify();
        }
      } finally {
        if (historyLoad === load) historyLoad = null;
      }
    },
    selectRun,
    findHistoryRun(slug, batch) {
      for (const [run, record] of history) {
        if (findTarget(run, slug, batch, record)) return run;
      }
      return null;
    },
    selectLiveFrame(run, { batch, target, live }) {
      const candidates = framesForRun(run);
      if (!candidates.length) return false;
      const pinned = target ? findTarget(run, target, batch) : null;
      if (target && !pinned) return false;
      const cycle = batch ?? pinned?.batch;
      const batchIndex = candidates.findIndex((frame) => !cycle || frame.current_cycle === cycle ||
        frame.recent_batches.some((entry) => entry.cycle === cycle));
      if (batchIndex < 0 && !pinned && !hasLiveBatch(run, cycle)) return false;
      const targetIndex = pinned ? candidates.findIndex((frame) => frame.targets.some(
        (entry) => entry.batch === pinned.batch && entry.slug === pinned.slug)) : -1;
      let index = candidates.length - 1;
      if (!live) {
        if (targetIndex >= 0) index = targetIndex;
        else if (!pinned && batchIndex >= 0) index = batchIndex;
      }
      hold(live && candidates[index] === liveRing.at(-1) ? 'LIVE' : 'PAUSED');
      if (activeRun !== run || pinned) pinTarget(pinned);
      activeRun = run;
      usingHistory = false;
      frames = candidates;
      seek(index);
      if (cycle) activeBatch = cycle;
      notify();
      return true;
    },
    selectBatch(cycle) {
      if (cycle === null) {
        activeBatch = null;
      } else {
        if (!matches(cycle, CYCLE)) return;
        const index = frames.findIndex((frame) => (usingHistory ? frame.cycle : frame.current_cycle) === cycle);
        if (index >= 0 && activeBatch !== cycle) {
          hold();
          seek(index);
        } else if (index < 0) {
          if (usingHistory || !hasLiveBatch(activeRun, cycle)) return;
          if (activeBatch !== cycle) hold();
        }
        activeBatch = cycle;
      }
      notify();
    },
    selectTarget(slug, batch) {
      const recorded = usingHistory ? history.get(activeRun) : null;
      const target = slug === null ? null : findTarget(activeRun, slug, batch ?? activeBatch, recorded) ??
        (batch == null ? findTarget(activeRun, slug, null, recorded) : null);
      if (slug !== null && !target) return;
      pinTarget(target);
      notify();
    },
    filterWorker(lane) {
      if (lane !== null && !frames[frameIndex]?.workers?.some((worker) => worker.lane === lane)) return;
      selectedWorkerLane = lane;
      notify();
    },
    pause() {
      hold();
      notify();
    },
    playReplay() {
      if (destroyed || cursorMode === 'REPLAY') return;
      refreshTimeline();
      if (frames.length < 2) {
        hold();
      } else {
        if (frameIndex >= frames.length - 1) seek(0);
        cursorMode = 'REPLAY';
        scheduleReplay();
      }
      notify();
    },
    setSpeed(mult) {
      if (!SPEEDS.has(mult) || replaySpeed === mult) return;
      replaySpeed = mult;
      if (cursorMode === 'REPLAY') scheduleReplay();
      notify();
    },
    beginScrub() {
      if (cursorMode === 'SCRUB') return;
      refreshTimeline();
      hold('SCRUB');
      notify();
    },
    scrubTo(index) {
      if (cursorMode !== 'SCRUB' || !Number.isSafeInteger(index)) return;
      seek(index);
      notify();
    },
    endScrub() {
      if (cursorMode !== 'SCRUB') return;
      hold();
      notify();
    },
    goLive() {
      hold('LIVE');
      followHead();
      notify();
    },
    stepFrame(delta) {
      if (!Number.isSafeInteger(delta)) return;
      refreshTimeline();
      hold();
      seek(frameIndex + delta);
      notify();
    },
    getState,
    subscribe(listener) {
      if (typeof listener !== 'function') throw new TypeError('A state listener is required');
      if (destroyed) return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
