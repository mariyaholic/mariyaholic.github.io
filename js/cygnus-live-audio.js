const STORAGE_KEY = 'cygnus.live.audio';
const TRACK_KEY = 'cygnus.live.track';
const EQ_PRESET_KEY = 'cygnus.live.eq_preset';
const RADIO_MODE_KEY = 'cygnus.live.radio';
const MIX_VERSION_KEY = 'cygnus.live.mix_version';
const LEGACY_TRACK_ALIASES = new Map([['flash-glass-meridian', 'ds41-glass-meridian']]);
const DEFAULT_TRACK = {
  id: 'nocturnus-cygni',
  group: 'celestial_lore',
  title: 'Nocturnus Cygni · Deneb, Watcher on the Cross',
  mode: 'D Lydian',
  bpm: 66,
  root_hz: 587.33,
  key_pc: 2,
  energy: 0.32,
  rubato: 0.13,
  scale_ratios: [1, 1.12246, 1.25992, 1.49831, 1.88775],
};
const TIER_DEGREE = new Map([['T0', 0], ['T1', 2], ['T2', 3], ['T3', 4]]);
const CROSSFADE_SECONDS = 0.35;
const CLEAN_CUT_FADE_SECONDS = 0.14;
const BGM_LEVEL = 0.56;
const VOICE_DUCK_FACTOR = 0.53;
const UNLOCK_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'click'];
const FETCH_OPTIONS = { credentials: 'same-origin', mode: 'same-origin', redirect: 'error' };
const NOTE_TO_PC = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
};

export const EQ_PRESETS = Object.freeze([
  Object.freeze({ id: 'flat', label: 'FLAT', low: 0, mid: 0, high: 0 }),
  Object.freeze({ id: 'observatory', label: 'DEEP SPACE', low: 3.5, mid: -2.0, high: 2.5 }),
  Object.freeze({ id: 'warm', label: 'WARM', low: 4.5, mid: 1.0, high: -3.0 }),
  Object.freeze({ id: 'crisp', label: 'CRISP', low: -1.5, mid: 1.5, high: 4.5 }),
  Object.freeze({ id: 'sub', label: 'SUB BASS', low: 6.5, mid: -1.5, high: 0.5 }),
  Object.freeze({ id: 'night', label: 'NIGHT', low: 2.0, mid: -3.5, high: -2.0 }),
]);
const EQ_PRESET_MAP = new Map(EQ_PRESETS.map(preset => [preset.id, preset]));

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

function readStorage(storage, key) {
  try {
    return storage?.getItem?.(key);
  } catch {
    return null;
  }
}

function writeStorage(storage, key, value) {
  try {
    storage?.setItem?.(key, value);
  } catch {
    // Ignore storage write errors.
  }
}

function browserStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export function resolveSameOriginUrl(value, baseUrl, originBase = baseUrl) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const resolved = new URL(value, baseUrl);
    if (resolved.origin !== new URL(originBase).origin || !['https:', 'http:'].includes(resolved.protocol) ||
        resolved.username || resolved.password) return null;
    return resolved.href;
  } catch {
    return null;
  }
}

function withExtension(base, extension) {
  const url = new URL(base);
  url.pathname += extension;
  return url.href;
}

function candidateAudioUrls(audioBase) {
  const probe = typeof globalThis.Audio === 'function' ? new globalThis.Audio() : null;
  const prefersOgg = !probe || Boolean(probe.canPlayType?.('audio/ogg; codecs="opus"'));
  const order = prefersOgg ? ['.ogg', '.m4a'] : ['.m4a', '.ogg'];
  return order.map(ext => withExtension(audioBase, ext));
}

function inferKeyPc(track) {
  if (Number.isInteger(track?.key_pc) && track.key_pc >= 0 && track.key_pc < 12) return track.key_pc;
  const token = String(track?.mode || '').trim().split(/\s+/)[0];
  if (Object.hasOwn(NOTE_TO_PC, token)) return NOTE_TO_PC[token];
  if (Number.isFinite(track?.root_hz) && track.root_hz > 0) {
    const midi = Math.round(69 + 12 * Math.log2(track.root_hz / 440));
    return ((midi % 12) + 12) % 12;
  }
  return 2;
}

function inferEnergy(track) {
  if (Number.isFinite(track?.energy)) return clamp(track.energy, 0, 1);
  const bpm = Number.isFinite(track?.bpm) ? track.bpm : 84;
  return clamp((bpm - 52) / 86, 0.15, 0.95);
}

function modeFamily(mode) {
  const text = String(mode || '').toLowerCase();
  if (text.includes('phrygian')) return 'phrygian';
  if (text.includes('harmonic')) return 'minor';
  if (text.includes('dorian')) return 'dorian';
  return 'lydian';
}

function fifthsPosition(pc) {
  // Circle-of-fifths index (0..11) for pitch class 0..11 (C=0, G=1, D=2, ...).
  return (((pc * 7) % 12) + 12) % 12;
}

export function trackCohesionScore(fromTrack, toTrack) {
  if (!fromTrack || !toTrack) return 0;
  if (fromTrack.id === toTrack.id) return 0;
  const f1 = fifthsPosition(inferKeyPc(fromTrack));
  const f2 = fifthsPosition(inferKeyPc(toTrack));
  const rawDist = Math.abs(f1 - f2);
  const fifthsDist = Math.min(rawDist, 12 - rawDist);
  const harmonicBase = Math.max(0.15, 1 - fifthsDist * 0.145);
  const sameFamily = modeFamily(fromTrack.mode) === modeFamily(toTrack.mode) ? 0.06 : 0;
  const harmonic = clamp(harmonicBase + sameFamily, 0, 1);

  const bpm1 = Math.max(30, Number(fromTrack.bpm) || 84);
  const bpm2 = Math.max(30, Number(toTrack.bpm) || 84);
  const lowBpm = Math.min(bpm1, bpm2);
  const highBpm = Math.max(bpm1, bpm2);
  const directRatio = lowBpm / highBpm;
  const halfDoubleRatio = Math.min((lowBpm * 2) / highBpm, highBpm / (lowBpm * 2));
  const tempo = clamp(Math.max(directRatio, halfDoubleRatio * 0.92), 0, 1);

  const energyDiff = Math.abs(inferEnergy(fromTrack) - inferEnergy(toTrack));
  const energyScore = clamp(1 - energyDiff * 1.15, 0, 1);

  const groupScore = fromTrack.group === toTrack.group ? 0.85 : 0.72;
  return Number((0.45 * harmonic + 0.30 * tempo + 0.17 * energyScore + 0.08 * groupScore).toFixed(4));
}

export function createCohesiveRadio(tracks = [], { random = Math.random, openingSequence = [] } = {}) {
  let list = Array.isArray(tracks) ? [...tracks] : [];
  let byId = new Map(list.map(track => [track.id, track]));
  let opening = Array.isArray(openingSequence) ? [...openingSequence] : [];
  const usedEdges = new Set();
  const cycleVisited = new Set();
  let loopsCompleted = 0;
  let lastCohesion = null;

  function setTracks(nextTracks, nextOpening = opening) {
    list = Array.isArray(nextTracks) ? [...nextTracks] : [];
    byId = new Map(list.map(track => [track.id, track]));
    opening = Array.isArray(nextOpening) ? nextOpening.filter(id => byId.has(id)) : [];
    const valid = new Set(byId.keys());
    for (const id of [...cycleVisited]) {
      if (!valid.has(id)) cycleVisited.delete(id);
    }
    for (const edge of [...usedEdges]) {
      const [from, to] = edge.split('->');
      if (!valid.has(from) || !valid.has(to)) usedEdges.delete(edge);
    }
  }

  function totalEdges() {
    return list.length > 1 ? list.length * (list.length - 1) : 0;
  }

  function rankedCandidates(currentId, { commit = false } = {}) {
    if (list.length <= 1) return { track: list[0] || null, cohesion: 1 };
    const current = byId.get(currentId) || list[0];
    const visited = new Set(cycleVisited);
    visited.add(current.id);
    if (visited.size >= list.length) {
      visited.clear();
      visited.add(current.id);
    }
    const seqIdx = opening.indexOf(current.id);
    const seqNextId = seqIdx >= 0 && seqIdx + 1 < opening.length ? opening[seqIdx + 1] : null;
    if (seqNextId && byId.has(seqNextId) && !visited.has(seqNextId) && !usedEdges.has(`${current.id}->${seqNextId}`)) {
      const seqTrack = byId.get(seqNextId);
      const seqCohesion = trackCohesionScore(current, seqTrack);
      if (commit) {
        cycleVisited.clear();
        for (const id of visited) cycleVisited.add(id);
        cycleVisited.add(seqTrack.id);
        usedEdges.add(`${current.id}->${seqTrack.id}`);
        lastCohesion = seqCohesion;
      }
      return { track: seqTrack, cohesion: seqCohesion };
    }
    const others = list.filter(track => track.id !== current.id);
    const unvisited = others.filter(track => !visited.has(track.id));
    const unusedUnvisited = unvisited.filter(track => !usedEdges.has(`${current.id}->${track.id}`));
    const unusedAny = others.filter(track => !usedEdges.has(`${current.id}->${track.id}`));

    let pool = unusedUnvisited;
    let exhaustedAll = false;
    if (!pool.length) pool = unusedAny;
    if (!pool.length) {
      // Every outgoing transition from current has been used; reset only when full graph or outgoing edges exhaust.
      exhaustedAll = true;
      pool = unvisited.length ? unvisited : others;
    }

    const scored = pool.map(track => ({
      track,
      cohesion: trackCohesionScore(current, track),
      unvisited: !visited.has(track.id),
      outDegreeRemaining: others.filter(other => other.id !== track.id && !usedEdges.has(`${track.id}->${other.id}`)).length,
    }));
    scored.sort((a, b) =>
      (b.cohesion - a.cohesion) ||
      (Number(b.unvisited) - Number(a.unvisited)) ||
      (b.outDegreeRemaining - a.outDegreeRemaining) ||
      a.track.id.localeCompare(b.track.id));

    // Allow subtle non-permanent variation among equally cohesive top neighbors while keeping transitions smooth.
    const topScore = scored[0].cohesion;
    const band = scored.filter(item => topScore - item.cohesion <= 0.035).slice(0, 3);
    const pickIndex = commit && band.length > 1 && typeof random === 'function'
      ? Math.min(band.length - 1, Math.floor(clamp(random(), 0, 0.999999) * band.length))
      : 0;
    const chosen = band[pickIndex] || scored[0];

    if (commit) {
      if (exhaustedAll || (totalEdges() > 0 && usedEdges.size >= totalEdges())) {
        usedEdges.clear();
        loopsCompleted += 1;
      }
      cycleVisited.clear();
      for (const id of visited) cycleVisited.add(id);
      cycleVisited.add(chosen.track.id);
      usedEdges.add(`${current.id}->${chosen.track.id}`);
      lastCohesion = chosen.cohesion;
    }
    return { track: chosen.track, cohesion: chosen.cohesion };
  }

  function recordManualVisit(fromId, toId) {
    if (!byId.has(toId)) return;
    if (fromId && byId.has(fromId) && fromId !== toId) {
      cycleVisited.add(fromId);
      usedEdges.add(`${fromId}->${toId}`);
      lastCohesion = trackCohesionScore(byId.get(fromId), byId.get(toId));
    }
    cycleVisited.add(toId);
    if (cycleVisited.size >= list.length && list.length > 1) {
      cycleVisited.clear();
      cycleVisited.add(toId);
    }
  }

  return {
    setTracks,
    peekNext(currentId) { return rankedCandidates(currentId, { commit: false }); },
    advance(currentId) { return rankedCandidates(currentId, { commit: true }); },
    recordManualVisit,
    getStats() {
      return {
        usedEdges: usedEdges.size,
        totalEdges: totalEdges(),
        cycleVisited: cycleVisited.size,
        trackCount: list.length,
        loopsCompleted,
        lastCohesion,
      };
    },
  };
}

function parseCatalog(data, manifestUrl, originBase) {
  if (data?.schema !== 'cygnus.live_audio/1' || !Array.isArray(data.groups) || !Array.isArray(data.tracks)) {
    return null;
  }
  const groups = new Map();
  const tracks = new Map();
  for (const group of data.groups) {
    const id = group?.group_id ?? group?.id;
    if (typeof id === 'string' && id && typeof group.label === 'string' && !groups.has(id)) {
      groups.set(id, { group_id: id, label: group.label });
    }
  }
  for (const track of data.tracks) {
    if (!track || typeof track.id !== 'string' || !track.id || tracks.has(track.id) ||
        !groups.has(track.group) || typeof track.title !== 'string' || typeof track.mode !== 'string' ||
        !Number.isFinite(track.bpm) || track.bpm <= 0 || !Number.isFinite(track.root_hz) || track.root_hz <= 0 ||
        !Array.isArray(track.scale_ratios) || track.scale_ratios.length !== 5 ||
        !track.scale_ratios.every(ratio => Number.isFinite(ratio) && ratio > 0)) continue;
    const base = resolveSameOriginUrl(track.base, manifestUrl, originBase);
    const midi = resolveSameOriginUrl(track.midi, manifestUrl, originBase);
    const musicxml = resolveSameOriginUrl(track.musicxml, manifestUrl, originBase);
    const cut_base = track.cut_base ? resolveSameOriginUrl(track.cut_base, manifestUrl, originBase) : null;
    if (base && midi && musicxml) {
      const { id, group, title, mode, bpm, root_hz, scale_ratios } = track;
      const genre = typeof track.genre === 'string' && track.genre.trim() ? track.genre.trim() : null;
      const key_pc = inferKeyPc(track);
      const energy = inferEnergy(track);
      const rubato = Number.isFinite(track.rubato) ? clamp(track.rubato, 0, 0.3) : 0.08;
      const duration_s = Number.isFinite(track.duration_s) && track.duration_s > 0 ? track.duration_s : null;
      const cut_duration_s = Number.isFinite(track.cut_duration_s) && track.cut_duration_s > 0 ? track.cut_duration_s : null;
      const cut_points_s = Array.isArray(track.cut_points_s)
        ? track.cut_points_s.filter(v => Number.isFinite(v) && v >= 0)
        : [];
      tracks.set(id, {
        id, group, title, genre, mode, bpm, root_hz, key_pc, energy, rubato,
        duration_s, cut_duration_s, cut_points_s,
        scale_ratios: [...scale_ratios], base, cut_base, midi, musicxml,
      });
    }
  }
  const defaultTrack = tracks.get(data.default_track);
  const openingSequence = Array.isArray(data.opening_sequence)
    ? data.opening_sequence.filter(id => typeof id === 'string' && tracks.has(id))
    : [];
  return defaultTrack ? { groups: [...groups.values()], tracks, defaultTrack, openingSequence } : null;
}

export function computeFilterCutoff({ targetsPerSec = 0, activeWorkers = 0, live = false, playing = false, health = 'CONNECTING' } = {}) {
  const rate = Number.isFinite(targetsPerSec) && targetsPerSec > 0 ? targetsPerSec : 0;
  const workers = Number.isFinite(activeWorkers) && activeWorkers > 0 ? activeWorkers : 0;
  const active = live || playing;
  if (!active || health === 'OFFLINE' || health === 'DISCONNECTED') return 1350;
  if (rate <= 0 && workers === 0) return health === 'FRESH' ? 2100 : 1550;
  const logFactor = clamp(Math.log10(1 + rate * 45) / Math.log10(46), 0, 1);
  const workerBoost = clamp(workers * 240, 0, 1200);
  return Math.round(clamp(2200 + logFactor * 5800 + workerBoost, 1350, 9600));
}

export function computeTransitDipHz(depthPpm) {
  if (!Number.isFinite(depthPpm) || depthPpm <= 0) return 0;
  return clamp(34 * Math.log10(1 + depthPpm / 100), 6, 210);
}

export function createObservatoryAudio({
  audioBase = null,
  manifestUrl = null,
  originBase = globalThis.location?.href || 'https://example.invalid/',
  AudioContextCtor = globalThis.AudioContext || globalThis.webkitAudioContext || null,
  fetchFn = globalThis.fetch ? (...args) => globalThis.fetch(...args) : null,
  storage = browserStorage(),
  win = globalThis.window,
  doc = globalThis.document,
  onChange = null,
  random = Math.random,
} = {}) {
  const legacyBase = resolveSameOriginUrl(audioBase, originBase);
  const manifestAddress = manifestUrl === null && legacyBase
    ? new URL('manifest.json', legacyBase).href
    : resolveSameOriginUrl(manifestUrl, originBase);
  let enabled = readStorage(storage, STORAGE_KEY) !== 'off';
  const storedEq = readStorage(storage, EQ_PRESET_KEY);
  let eqPreset = EQ_PRESET_MAP.has(storedEq) ? storedEq : 'flat';
  const initPreset = EQ_PRESET_MAP.get(eqPreset) || EQ_PRESETS[0];
  let eqBands = { low: initPreset.low, mid: initPreset.mid, high: initPreset.high };
  let cutoffOffset = 0;
  let resonance = 0.65;
  let playbackRate = 1.0;
  let radioMode = readStorage(storage, RADIO_MODE_KEY) !== 'off';
  let mixVersion = readStorage(storage, MIX_VERSION_KEY) === 'cut' ? 'cut' : 'full';
  let destroyed = false;
  let ctx = null;
  let masterGain = null;
  let bgmGain = null;
  let voiceDucking = false;
  let bgmFilter = null;
  let eqLow = null;
  let eqMid = null;
  let eqHigh = null;
  let analyser = null;
  let analyserBuf = null;
  let sfxGain = null;
  let catalog = { groups: [], tracks: new Map() };
  const radio = createCohesiveRadio([], { random });
  let catalogPromise = null;
  let catalogRequest = null;
  let activeTrack = null;
  let loop = null;
  let outgoing = null;
  let request = null;
  let radioTimer = null;
  let decodeQueue = Promise.resolve();
  let unlockBound = false;
  let hidden = Boolean(doc?.hidden);
  let lastPingAt = -Infinity;
  let lastStageAt = -Infinity;
  let lastTelemetry = { targetsPerSec: 0, activeWorkers: 0, live: false, playing: false, health: 'CONNECTING' };

  function notify() {
    onChange?.(getState());
  }

  function effectiveCutoffHz() {
    return Math.round(clamp(computeFilterCutoff(lastTelemetry) + cutoffOffset, 280, 14000));
  }

  function getState() {
    return {
      enabled,
      running: Boolean(ctx && ctx.state === 'running'),
      loaded: Boolean(loop),
      supported: typeof AudioContextCtor === 'function',
    };
  }

  function getSynthState() {
    const preview = activeTrack && catalog.tracks.size > 1 ? radio.peekNext(activeTrack.id) : { track: null, cohesion: null };
    return {
      eqPreset,
      eqBands: { ...eqBands },
      cutoffOffset,
      resonance,
      rate: playbackRate,
      filterHz: effectiveCutoffHz(),
      radioMode,
      mixVersion,
      radioStats: radio.getStats(),
      nextTrackId: preview.track?.id ?? null,
      nextTrackTitle: preview.track?.title ?? null,
      nextCohesion: preview.cohesion,
    };
  }

  function getCatalog() {
    return {
      groups: catalog.groups.map(group => ({ ...group })),
      tracks: [...catalog.tracks.values()].map(track => ({ ...track, scale_ratios: [...track.scale_ratios] })),
      activeTrackId: activeTrack?.id ?? null,
    };
  }

  function targetMasterLevel() {
    if (!enabled || destroyed) return 0;
    return hidden ? 0.16 : 0.85;
  }

  function applyMasterGain(rampS = 0.2) {
    if (!ctx || !masterGain) return;
    const now = ctx.currentTime;
    const target = targetMasterLevel();
    try {
      masterGain.gain.cancelScheduledValues?.(now);
      masterGain.gain.setTargetAtTime(target, now, Math.max(0.015, rampS / 3));
    } catch {
      masterGain.gain.value = target;
    }
  }

  function targetBgmLevel() {
    return BGM_LEVEL * (voiceDucking ? VOICE_DUCK_FACTOR : 1);
  }

  function setVoiceDucking(active) {
    const duck = Boolean(active);
    if (destroyed || voiceDucking === duck) return;
    voiceDucking = duck;
    if (!ctx || !bgmGain) return;
    const now = ctx.currentTime;
    const gain = bgmGain.gain;
    const level = targetBgmLevel();
    try {
      if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(now);
      else gain.cancelScheduledValues?.(now);
      if (gain.setTargetAtTime) gain.setTargetAtTime(level, now, (duck ? 0.18 : 0.35) / 3);
      else gain.value = level;
    } catch {
      gain.value = level;
    }
  }

  function applyFilter(rampS = 0.7) {
    if (!ctx || !bgmFilter) return;
    const cutoff = effectiveCutoffHz();
    const now = ctx.currentTime;
    try {
      bgmFilter.frequency.setTargetAtTime(cutoff, now, Math.max(0.05, rampS));
    } catch {
      bgmFilter.frequency.value = cutoff;
    }
    try {
      if (bgmFilter.Q?.setTargetAtTime) bgmFilter.Q.setTargetAtTime(resonance, now, 0.08);
      else if (bgmFilter.Q) bgmFilter.Q.value = resonance;
    } catch {
      if (bgmFilter.Q) bgmFilter.Q.value = resonance;
    }
  }

  function applyEq(rampS = 0.12) {
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const [node, db] of [[eqLow, eqBands.low], [eqMid, eqBands.mid], [eqHigh, eqBands.high]]) {
      if (!node?.gain) continue;
      try {
        if (node.gain.setTargetAtTime) node.gain.setTargetAtTime(db, now, Math.max(0.02, rampS));
        else node.gain.value = db;
      } catch {
        node.gain.value = db;
      }
    }
  }

  function applyPlaybackRate() {
    if (!ctx || !loop?.source?.playbackRate) return;
    const now = ctx.currentTime;
    try {
      if (loop.source.playbackRate.setTargetAtTime) {
        loop.source.playbackRate.setTargetAtTime(playbackRate, now, 0.08);
      } else {
        loop.source.playbackRate.value = playbackRate;
      }
    } catch {
      loop.source.playbackRate.value = playbackRate;
    }
  }

  function clearRadioTimer() {
    if (radioTimer !== null) {
      win?.clearTimeout?.(radioTimer);
      radioTimer = null;
    }
  }

  function scheduleRadioChain(durationS) {
    clearRadioTimer();
    if (!radioMode || !enabled || destroyed || ctx?.state !== 'running' || catalog.tracks.size <= 1) return;
    if (!win?.setTimeout || !Number.isFinite(durationS) || durationS < 4) return;
    const waitMs = Math.max(2500, Math.round(((durationS / playbackRate) - CROSSFADE_SECONDS) * 1000));
    radioTimer = win.setTimeout(() => {
      radioTimer = null;
      if (!destroyed && enabled && radioMode && ctx?.state === 'running' && catalog.tracks.size > 1) {
        nextCohesiveTrack({ cut: true });
      }
    }, waitMs);
  }

  function ensureGraph() {
    if (ctx || destroyed || typeof AudioContextCtor !== 'function') return ctx;
    try {
      ctx = new AudioContextCtor();
    } catch {
      return null;
    }
    const compressor = ctx.createDynamicsCompressor?.();
    if (compressor) {
      if (compressor.threshold) compressor.threshold.value = -14;
      if (compressor.knee) compressor.knee.value = 18;
      if (compressor.ratio) compressor.ratio.value = 4;
      if (compressor.attack) compressor.attack.value = 0.006;
      if (compressor.release) compressor.release.value = 0.18;
    }
    // Preserve gain creation order: masterGain (0), bgmGain (1), sfxGain (2).
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;

    bgmGain = ctx.createGain();
    bgmGain.gain.value = targetBgmLevel();

    sfxGain = ctx.createGain();
    sfxGain.gain.value = 0.85;

    bgmFilter = ctx.createBiquadFilter();
    bgmFilter.type = 'lowpass';
    bgmFilter.frequency.value = effectiveCutoffHz();
    bgmFilter.Q.value = resonance;

    eqLow = ctx.createBiquadFilter();
    eqLow.type = 'lowshelf';
    eqLow.frequency.value = 110;
    if (eqLow.gain) eqLow.gain.value = eqBands.low;

    eqMid = ctx.createBiquadFilter();
    eqMid.type = 'peaking';
    eqMid.frequency.value = 950;
    if (eqMid.Q) eqMid.Q.value = 0.9;
    if (eqMid.gain) eqMid.gain.value = eqBands.mid;

    eqHigh = ctx.createBiquadFilter();
    eqHigh.type = 'highshelf';
    eqHigh.frequency.value = 5200;
    if (eqHigh.gain) eqHigh.gain.value = eqBands.high;

    analyser = ctx.createAnalyser?.() || null;
    if (analyser) {
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.82;
      analyserBuf = new Uint8Array(analyser.frequencyBinCount || 64);
    }

    bgmGain.connect(eqLow);
    eqLow.connect(eqMid);
    eqMid.connect(eqHigh);
    eqHigh.connect(bgmFilter);
    bgmFilter.connect(masterGain);
    sfxGain.connect(masterGain);

    let tail = masterGain;
    if (analyser) {
      tail.connect(analyser);
      tail = analyser;
    }
    if (compressor) {
      tail.connect(compressor);
      compressor.connect(ctx.destination);
    } else {
      tail.connect(ctx.destination);
    }
    ctx.addEventListener?.('statechange', () => {
      if (destroyed) return;
      if (ctx.state === 'running') handleRunning();
      else {
        clearRadioTimer();
        finishFade(true);
        notify();
      }
    });
    return ctx;
  }

  function releaseLoop(voice, stop = true) {
    if (!voice) return;
    if (voice.source) {
      voice.source.onended = null;
      if (stop) voice.source.stop();
      voice.source.disconnect();
      voice.gain.disconnect();
      voice.source.buffer = null;
    }
    voice.source = voice.gain = voice.buffer = null;
  }

  function finishFade(interrupted = false) {
    if (!outgoing) return;
    const fade = outgoing;
    outgoing = null;
    releaseLoop(fade.voice, interrupted);
    if (interrupted && loop?.gain) {
      const now = ctx.currentTime;
      loop.gain.gain.cancelScheduledValues(now);
      loop.gain.gain.setValueAtTime(1, now);
    }
    fade.finish();
  }

  function startLoopIfReady(previous = null, fadeDuration = CROSSFADE_SECONDS) {
    if (!enabled || destroyed || ctx?.state !== 'running' || !loop || loop.source) return false;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    const fading = Boolean(previous?.source);
    const bufDuration = loop.buffer?.duration || loop.track?.duration_s || 0;
    source.buffer = loop.buffer;
    source.loop = true;
    if (source.playbackRate) source.playbackRate.value = playbackRate;
    source.connect(gain);
    gain.connect(bgmGain);
    gain.gain.setValueAtTime(fading ? 0 : 1, now);
    source.start(now);
    loop.duration = bufDuration;
    loop.buffer = null;
    loop.source = source;
    loop.gain = gain;

    if (fading) {
      const end = now + Math.max(0.04, fadeDuration);
      let finish;
      const done = new Promise(resolve => { finish = resolve; });
      const transition = { voice: previous, done, finish };
      outgoing = transition;
      previous.source.onended = () => {
        if (outgoing === transition) finishFade();
      };
      previous.gain.gain.setValueAtTime(1, now);
      previous.gain.gain.linearRampToValueAtTime(0, end);
      gain.gain.linearRampToValueAtTime(1, end);
      previous.source.stop(end);
    } else {
      releaseLoop(previous);
    }
    scheduleRadioChain(bufDuration);
    return true;
  }

  function usableResponse(response) {
    return response?.ok && (!response.url || Boolean(resolveSameOriginUrl(response.url, originBase)));
  }

  function loadCatalog() {
    if (catalogPromise) return catalogPromise;
    catalogPromise = Promise.resolve().then(async () => {
      if (destroyed) return;
      let parsed = null;
      if (manifestAddress && fetchFn) {
        const controller = new AbortController();
        catalogRequest = controller;
        try {
          const response = await fetchFn(manifestAddress, { ...FETCH_OPTIONS, signal: controller.signal });
          if (!destroyed && usableResponse(response) && typeof response.json === 'function') {
            parsed = parseCatalog(await response.json(), manifestAddress, originBase);
          }
        } catch {
          // Older deployments can still serve the original single-track loop.
        } finally {
          catalogRequest = null;
        }
      }
      if (destroyed) return;
      if (!parsed && legacyBase) {
        const track = { ...DEFAULT_TRACK, base: legacyBase, cut_base: null,
          midi: withExtension(legacyBase, '.mid'),
          musicxml: withExtension(legacyBase, '.musicxml') };
        parsed = {
          groups: [{ group_id: track.group, label: 'Celestial Lore' }],
          tracks: new Map([[track.id, track]]),
          defaultTrack: track,
        };
      }
      if (parsed) {
        catalog = parsed;
        radio.setTracks([...parsed.tracks.values()], parsed.openingSequence);
        const saved = readStorage(storage, TRACK_KEY);
        const migrated = LEGACY_TRACK_ALIASES.get(saved) || saved;
        activeTrack = catalog.tracks.get(migrated) || parsed.defaultTrack;
        if (activeTrack) radio.recordManualVisit(null, activeTrack.id);
        notify();
      }
    });
    return catalogPromise;
  }

  function cancelRequest() {
    const stale = request;
    request = null;
    stale?.controller.abort();
  }

  function decodeScore(job, bytes) {
    // The retiring source owns the second buffer until its onended event.
    const task = decodeQueue.then(async () => {
      if (request !== job) return false;
      if (outgoing) await outgoing.done;
      if (request !== job) return false;
      const buffer = await ctx.decodeAudioData(bytes);
      if (request !== job) return false;
      const previous = loop;
      loop = { track: job.track, version: job.version, buffer, source: null, gain: null, duration: buffer?.duration || 0 };
      activeTrack = job.track;
      if (job.persist) writeStorage(storage, TRACK_KEY, activeTrack.id);
      if (!startLoopIfReady(previous, job.fadeS)) releaseLoop(previous);
      notify();
      return true;
    });
    decodeQueue = task.then(() => {}, () => {});
    return task;
  }

  async function fetchScore(job) {
    const primaryBase = job.version === 'cut' && job.track.cut_base ? job.track.cut_base : job.track.base;
    const bases = primaryBase === job.track.base ? [job.track.base] : [primaryBase, job.track.base];
    for (const base of bases) {
      for (const url of candidateAudioUrls(base)) {
        if (request !== job) return false;
        try {
          const response = await fetchFn(url, { ...FETCH_OPTIONS, signal: job.controller.signal });
          if (request !== job) return false;
          if (!usableResponse(response)) continue;
          const bytes = await response.arrayBuffer();
          if (request !== job) return false;
          return await decodeScore(job, bytes);
        } catch {
          // Try the next codec or fallback version while this track is still requested.
        }
      }
    }
    return false;
  }

  function requestScore(track, { persist = false, version = mixVersion, fadeS = CROSSFADE_SECONDS } = {}) {
    if (destroyed || !ctx || !fetchFn) return Promise.resolve(false);
    if (request?.track === track && request?.version === version) {
      request.persist ||= persist;
      return request.promise;
    }
    cancelRequest();
    if (loop?.track === track && loop?.version === version) {
      if (persist) writeStorage(storage, TRACK_KEY, track.id);
      return Promise.resolve(true);
    }
    const job = { track, version, fadeS, persist, controller: new AbortController() };
    request = job;
    job.promise = Promise.resolve().then(() => fetchScore(job)).finally(() => {
      if (request === job) request = null;
    });
    return job.promise;
  }

  async function selectTrack(trackId, { fadeS = CROSSFADE_SECONDS, fromRadio = false } = {}) {
    await loadCatalog();
    const resolvedId = LEGACY_TRACK_ALIASES.get(trackId) || trackId;
    const track = catalog.tracks.get(resolvedId);
    if (destroyed || !track) return false;
    const prevId = activeTrack?.id ?? null;
    activeTrack = track;
    if (!fromRadio) radio.recordManualVisit(prevId, track.id);
    writeStorage(storage, TRACK_KEY, track.id);
    clearRadioTimer();
    if (request && (request.track.id !== track.id || request.version !== mixVersion)) {
      request.controller?.abort?.();
      request = null;
    }
    if (!enabled || !ctx || ctx.state !== 'running') {
      if (loop && (loop.track.id !== track.id || loop.version !== mixVersion)) {
        releaseLoop(loop);
        loop = null;
      }
      notify();
      return true;
    }
    return requestScore(track, { persist: true, version: mixVersion, fadeS });
  }

  async function nextCohesiveTrack({ cut = false } = {}) {
    await loadCatalog();
    if (destroyed || !catalog.tracks.size) return false;
    const currentId = activeTrack?.id || catalog.defaultTrack?.id;
    const pick = radio.advance(currentId);
    if (!pick?.track) return false;
    const fadeS = cut ? CLEAN_CUT_FADE_SECONDS : CROSSFADE_SECONDS;
    return selectTrack(pick.track.id, { fadeS, fromRadio: true });
  }

  function setEqPreset(presetId) {
    const preset = EQ_PRESET_MAP.get(presetId);
    if (!preset || destroyed) return false;
    eqPreset = preset.id;
    eqBands = { low: preset.low, mid: preset.mid, high: preset.high };
    writeStorage(storage, EQ_PRESET_KEY, eqPreset);
    applyEq();
    notify();
    return true;
  }

  function setEqBands({ low, mid, high } = {}) {
    if (destroyed) return;
    eqBands = {
      low: Number.isFinite(low) ? clamp(low, -9, 9) : eqBands.low,
      mid: Number.isFinite(mid) ? clamp(mid, -9, 9) : eqBands.mid,
      high: Number.isFinite(high) ? clamp(high, -9, 9) : eqBands.high,
    };
    const matched = EQ_PRESETS.find(p =>
      Math.abs(p.low - eqBands.low) < 0.05 &&
      Math.abs(p.mid - eqBands.mid) < 0.05 &&
      Math.abs(p.high - eqBands.high) < 0.05);
    eqPreset = matched ? matched.id : 'custom';
    applyEq();
    notify();
  }

  function setSynthParams({ cutoffOffset: nextCutoff, resonance: nextQ, rate: nextRate } = {}) {
    if (destroyed) return;
    if (Number.isFinite(nextCutoff)) cutoffOffset = clamp(nextCutoff, -2400, 3200);
    if (Number.isFinite(nextQ)) resonance = clamp(nextQ, 0.5, 8.0);
    if (Number.isFinite(nextRate)) playbackRate = clamp(nextRate, 0.85, 1.15);
    applyFilter(0.12);
    applyPlaybackRate();
    if (loop?.duration && radioMode) scheduleRadioChain(loop.duration);
    notify();
  }

  function setRadioMode(next) {
    const desired = Boolean(next);
    if (destroyed) return radioMode;
    radioMode = desired;
    writeStorage(storage, RADIO_MODE_KEY, radioMode ? 'on' : 'off');
    if (radioMode && loop?.duration && enabled && ctx?.state === 'running') {
      scheduleRadioChain(loop.duration);
    } else {
      clearRadioTimer();
    }
    notify();
    return radioMode;
  }

  async function setMixVersion(next) {
    const desired = next === 'cut' ? 'cut' : 'full';
    if (destroyed || desired === mixVersion) return mixVersion;
    mixVersion = desired;
    writeStorage(storage, MIX_VERSION_KEY, mixVersion);
    if (activeTrack && enabled && ctx?.state === 'running') {
      await requestScore(activeTrack, { persist: true, version: mixVersion, fadeS: CLEAN_CUT_FADE_SECONDS });
    } else if (loop && loop.version !== mixVersion) {
      releaseLoop(loop);
      loop = null;
    }
    notify();
    return mixVersion;
  }

  function getSpectrum(bins = 24) {
    const count = Math.max(4, Math.min(64, Math.floor(bins) || 24));
    const out = new Float32Array(count);
    if (!analyser || !analyserBuf || !enabled || ctx?.state !== 'running') return out;
    try {
      analyser.getByteFrequencyData(analyserBuf);
      const step = Math.max(1, Math.floor(analyserBuf.length / count));
      for (let i = 0; i < count; i++) {
        let sum = 0;
        const start = i * step;
        const end = Math.min(analyserBuf.length, start + step);
        for (let j = start; j < end; j++) sum += analyserBuf[j];
        out[i] = (sum / Math.max(1, end - start)) / 255;
      }
    } catch {
      // Ignore analyser read failures.
    }
    return out;
  }

  function handleRunning() {
    if (destroyed || !enabled || ctx?.state !== 'running') return;
    unbindUnlock();
    applyMasterGain(0.35);
    applyEq(0.05);
    applyFilter(0.2);
    startLoopIfReady();
    loadCatalog().then(() => {
      if (enabled && ctx?.state === 'running' && activeTrack &&
          (!loop || loop.track.id !== activeTrack.id || loop.version !== mixVersion) && !request) {
        requestScore(activeTrack, { version: mixVersion });
      }
    });
    notify();
  }

  function unbindUnlock() {
    if (!unlockBound || !win?.removeEventListener) return;
    unlockBound = false;
    for (const type of UNLOCK_EVENTS) {
      win.removeEventListener(type, handleFirstInteraction, true);
    }
  }

  function bindUnlock() {
    if (unlockBound || destroyed || !win?.addEventListener) return;
    unlockBound = true;
    for (const type of UNLOCK_EVENTS) {
      win.addEventListener(type, handleFirstInteraction, { capture: true, passive: true });
    }
  }

  function tryResume() {
    if (!enabled || destroyed) return;
    const context = ensureGraph();
    if (!context) return;
    if (context.state === 'running') {
      handleRunning();
      return;
    }
    bindUnlock();
    try {
      const pending = context.resume?.();
      if (pending && typeof pending.then === 'function') {
        pending.then(handleRunning).catch(() => {
          // Autoplay blocked until first interaction; unlock listeners stay armed.
        });
      }
    } catch {
      // Wait for first interaction.
    }
  }

  function handleFirstInteraction() {
    if (!enabled || destroyed) {
      unbindUnlock();
      return;
    }
    tryResume();
  }

  function handleVisibility() {
    hidden = Boolean(doc?.hidden);
    applyMasterGain(0.25);
  }

  if (doc?.addEventListener) {
    doc.addEventListener('visibilitychange', handleVisibility);
  }

  function sfxReady() {
    return Boolean(enabled && !destroyed && !hidden && ctx && sfxGain && ctx.state === 'running');
  }

  function playTone({ freq, endFreq = freq, duration = 0.12, gain = 0.035, type = 'sine', attack = 0.004 }) {
    if (!sfxReady()) return false;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain, now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(env);
    env.connect(sfxGain);
    osc.start(now);
    osc.stop(now + duration + 0.015);
    return true;
  }

  function playFramePing({ freshness = 1, dropped = false, tier = 'T0' } = {}) {
    if (!sfxReady()) return false;
    const nowMs = ctx.currentTime * 1000;
    if (nowMs - lastPingAt < 180) return false;
    lastPingAt = nowMs;
    if (dropped) {
      return playTone({ freq: 118, endFreq: 72, duration: 0.055, gain: 0.06, type: 'triangle', attack: 0.003 });
    }
    const tuning = activeTrack || DEFAULT_TRACK;
    const ratio = tier === 'T4' ? 2 : tuning.scale_ratios[TIER_DEGREE.get(tier) ?? 0];
    const base = tuning.root_hz * ratio;
    const amp = 0.02 + 0.035 * clamp(Number.isFinite(freshness) ? freshness : 1, 0, 1);
    playTone({ freq: base, duration: 0.16, gain: amp, type: 'sine', attack: 0.005 });
    playTone({ freq: base * tuning.scale_ratios[3], duration: 0.11, gain: amp * 0.25, type: 'sine', attack: 0.006 });
    return true;
  }

  function playStageStep(stageIndex = 0) {
    if (!sfxReady()) return false;
    const nowMs = ctx.currentTime * 1000;
    if (nowMs - lastStageAt < 150) return false;
    lastStageAt = nowMs;
    const tuning = activeTrack || DEFAULT_TRACK;
    const idx = clamp(Math.floor(stageIndex) || 0, 0, tuning.scale_ratios.length - 1);
    const freq = tuning.root_hz * tuning.scale_ratios[idx];
    return playTone({ freq, duration: 0.095, gain: 0.028, type: 'sine', attack: 0.003 });
  }

  function playTransitDip(depthPpm) {
    const dipHz = computeTransitDipHz(depthPpm);
    if (!dipHz || !sfxReady()) return false;
    const now = ctx.currentTime;
    const base = (activeTrack || DEFAULT_TRACK).root_hz;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(220, base - dipHz), now + 0.11);
    osc.frequency.exponentialRampToValueAtTime(base, now + 0.24);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.036, now + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
    osc.connect(env);
    env.connect(sfxGain);
    osc.start(now);
    osc.stop(now + 0.28);
    return true;
  }

  function playSwitchClick(bright = true) {
    return playTone({
      freq: bright ? 1650 : 1120,
      endFreq: bright ? 920 : 640,
      duration: 0.018,
      gain: 0.038,
      type: 'triangle',
      attack: 0.001,
    });
  }

  function setEnabled(next, { persist = true, feedback = false } = {}) {
    const desired = Boolean(next);
    if (desired === enabled && (!desired || ctx?.state === 'running')) return enabled;
    enabled = desired;
    if (persist) writeStorage(storage, STORAGE_KEY, enabled ? 'on' : 'off');
    if (enabled) {
      tryResume();
      if (feedback) playSwitchClick(true);
    } else {
      clearRadioTimer();
      unbindUnlock();
      if (request && !request.persist) cancelRequest();
      if (feedback) playSwitchClick(false);
      applyMasterGain(0.08);
      if (ctx && typeof ctx.suspend === 'function' && ctx.state === 'running') {
        try {
          const p = ctx.suspend();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {
          // Ignore suspend errors.
        }
      }
    }
    notify();
    return enabled;
  }

  function toggle() {
    return setEnabled(!enabled, { persist: true, feedback: true });
  }

  function updateTelemetry(metrics = {}) {
    lastTelemetry = { ...lastTelemetry, ...metrics };
    applyFilter(0.75);
  }

  function start() {
    loadCatalog();
    if (enabled) tryResume();
    notify();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    clearRadioTimer();
    voiceDucking = false;
    if (ctx && bgmGain) {
      const gain = bgmGain.gain;
      const now = ctx.currentTime;
      gain.cancelScheduledValues?.(now);
      if (gain.setValueAtTime) gain.setValueAtTime(BGM_LEVEL, now);
      else gain.value = BGM_LEVEL;
    }
    unbindUnlock();
    if (doc?.removeEventListener) {
      doc.removeEventListener('visibilitychange', handleVisibility);
    }
    catalogRequest?.abort();
    cancelRequest();
    finishFade(true);
    releaseLoop(loop);
    loop = null;
    if (ctx && typeof ctx.close === 'function') {
      try {
        const p = ctx.close();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        // Ignore close errors.
      }
    }
    ctx = null;
    masterGain = bgmGain = bgmFilter = eqLow = eqMid = eqHigh = analyser = analyserBuf = sfxGain = null;
  }

  return {
    getState,
    getSynthState,
    getCatalog,
    selectTrack,
    nextCohesiveTrack,
    setEqPreset,
    setEqBands,
    setSynthParams,
    setRadioMode,
    setMixVersion,
    getSpectrum,
    start,
    setEnabled,
    setVoiceDucking,
    toggle,
    updateTelemetry,
    playFramePing,
    playStageStep,
    playTransitDip,
    playSwitchClick,
    destroy,
  };
}
