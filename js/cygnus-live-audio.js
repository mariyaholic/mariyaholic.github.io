const STORAGE_KEY = 'cygnus.live.audio';
const TRACK_KEY = 'cygnus.live.track';
const DEFAULT_TRACK = {
  id: 'nocturnus-cygni',
  group: 'celestial_lore',
  title: 'Nocturnus Cygni · Deneb, Watcher on the Cross',
  mode: 'D Lydian',
  bpm: 60,
  root_hz: 587.33,
  scale_ratios: [1, 1.12246, 1.25992, 1.49831, 1.88775],
};
const TIER_DEGREE = new Map([['T0', 0], ['T1', 2], ['T2', 3], ['T3', 4]]);
const CROSSFADE_SECONDS = 0.35;
const BGM_LEVEL = 0.56;
const VOICE_DUCK_FACTOR = 0.53;
const UNLOCK_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'click'];
const FETCH_OPTIONS = { credentials: 'same-origin', mode: 'same-origin', redirect: 'error' };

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
    if (base && midi && musicxml) {
      const { id, group, title, mode, bpm, root_hz, scale_ratios } = track;
      const genre = typeof track.genre === 'string' && track.genre.trim() ? track.genre.trim() : null;
      tracks.set(id, { id, group, title, genre, mode, bpm, root_hz, scale_ratios: [...scale_ratios], base, midi, musicxml });
    }
  }
  const defaultTrack = tracks.get(data.default_track);
  return defaultTrack ? { groups: [...groups.values()], tracks, defaultTrack } : null;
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
} = {}) {
  const legacyBase = resolveSameOriginUrl(audioBase, originBase);
  const manifestAddress = manifestUrl === null && legacyBase
    ? new URL('manifest.json', legacyBase).href
    : resolveSameOriginUrl(manifestUrl, originBase);
  let enabled = readStorage(storage, STORAGE_KEY) !== 'off';
  let destroyed = false;
  let ctx = null;
  let masterGain = null;
  let bgmGain = null;
  let voiceDucking = false;
  let bgmFilter = null;
  let sfxGain = null;
  let catalog = { groups: [], tracks: new Map() };
  let catalogPromise = null;
  let catalogRequest = null;
  let activeTrack = null;
  let loop = null;
  let outgoing = null;
  let request = null;
  let decodeQueue = Promise.resolve();
  let unlockBound = false;
  let hidden = Boolean(doc?.hidden);
  let lastPingAt = -Infinity;
  let lastStageAt = -Infinity;
  let lastTelemetry = { targetsPerSec: 0, activeWorkers: 0, live: false, playing: false, health: 'CONNECTING' };

  function notify() {
    onChange?.(getState());
  }

  function getState() {
    return {
      enabled,
      running: Boolean(ctx && ctx.state === 'running'),
      loaded: Boolean(loop),
      supported: typeof AudioContextCtor === 'function',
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
    const cutoff = computeFilterCutoff(lastTelemetry);
    const now = ctx.currentTime;
    try {
      bgmFilter.frequency.setTargetAtTime(cutoff, now, Math.max(0.05, rampS));
    } catch {
      bgmFilter.frequency.value = cutoff;
    }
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
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;

    bgmGain = ctx.createGain();
    bgmGain.gain.value = targetBgmLevel();
    bgmFilter = ctx.createBiquadFilter();
    bgmFilter.type = 'lowpass';
    bgmFilter.frequency.value = computeFilterCutoff(lastTelemetry);
    bgmFilter.Q.value = 0.65;

    sfxGain = ctx.createGain();
    sfxGain.gain.value = 0.85;

    bgmGain.connect(bgmFilter);
    bgmFilter.connect(masterGain);
    sfxGain.connect(masterGain);
    if (compressor) {
      masterGain.connect(compressor);
      compressor.connect(ctx.destination);
    } else {
      masterGain.connect(ctx.destination);
    }
    ctx.addEventListener?.('statechange', () => {
      if (destroyed) return;
      if (ctx.state === 'running') handleRunning();
      else {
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

  function startLoopIfReady(previous = null) {
    if (!enabled || destroyed || ctx?.state !== 'running' || !loop || loop.source) return false;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    const fading = Boolean(previous?.source);
    source.buffer = loop.buffer;
    source.loop = true;
    source.connect(gain);
    gain.connect(bgmGain);
    gain.gain.setValueAtTime(fading ? 0 : 1, now);
    source.start(now);
    loop.buffer = null;
    loop.source = source;
    loop.gain = gain;

    if (fading) {
      const end = now + CROSSFADE_SECONDS;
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
        const track = { ...DEFAULT_TRACK, base: legacyBase, midi: withExtension(legacyBase, '.mid'),
          musicxml: withExtension(legacyBase, '.musicxml') };
        parsed = {
          groups: [{ group_id: track.group, label: 'Celestial Lore' }],
          tracks: new Map([[track.id, track]]),
          defaultTrack: track,
        };
      }
      if (parsed) {
        catalog = parsed;
        activeTrack = catalog.tracks.get(readStorage(storage, TRACK_KEY)) || parsed.defaultTrack;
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
      loop = { track: job.track, buffer, source: null, gain: null };
      activeTrack = job.track;
      if (job.persist) writeStorage(storage, TRACK_KEY, activeTrack.id);
      if (!startLoopIfReady(previous)) releaseLoop(previous);
      notify();
      return true;
    });
    decodeQueue = task.then(() => {}, () => {});
    return task;
  }

  async function fetchScore(job) {
    for (const url of candidateAudioUrls(job.track.base)) {
      if (request !== job) return false;
      try {
        const response = await fetchFn(url, { ...FETCH_OPTIONS, signal: job.controller.signal });
        if (request !== job) return false;
        if (!usableResponse(response)) continue;
        const bytes = await response.arrayBuffer();
        if (request !== job) return false;
        return await decodeScore(job, bytes);
      } catch {
        // Try the other codec while this track is still requested.
      }
    }
    return false;
  }

  function requestScore(track, persist = false) {
    if (destroyed || !ctx || !fetchFn) return Promise.resolve(false);
    if (request?.track === track) {
      request.persist ||= persist;
      return request.promise;
    }
    cancelRequest();
    if (loop?.track === track) {
      if (persist) writeStorage(storage, TRACK_KEY, track.id);
      return Promise.resolve(true);
    }
    const job = { track, persist, controller: new AbortController() };
    request = job;
    job.promise = Promise.resolve().then(() => fetchScore(job)).finally(() => {
      if (request === job) request = null;
    });
    return job.promise;
  }

  async function selectTrack(trackId) {
    await loadCatalog();
    const track = catalog.tracks.get(trackId);
    if (destroyed || !track) return false;
    activeTrack = track;
    writeStorage(storage, TRACK_KEY, track.id);
    if (request && request.track.id !== track.id) {
      request.controller?.abort?.();
      request = null;
    }
    if (!enabled || !ctx || ctx.state !== 'running') {
      if (loop && loop.track.id !== track.id) {
        releaseLoop(loop);
        loop = null;
      }
      notify();
      return true;
    }
    return requestScore(track, true);
  }

  function handleRunning() {
    if (destroyed || !enabled || ctx?.state !== 'running') return;
    unbindUnlock();
    applyMasterGain(0.35);
    startLoopIfReady();
    loadCatalog().then(() => {
      if (enabled && ctx?.state === 'running' && activeTrack && (!loop || loop.track.id !== activeTrack.id) && !request) {
        requestScore(activeTrack);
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
    masterGain = bgmGain = bgmFilter = sfxGain = null;
  }

  return {
    getState,
    getCatalog,
    selectTrack,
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
