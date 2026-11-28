const STORAGE_KEY = 'cygnus.live.audio';
const LYDIAN_STAGE_HZ = [587.33, 659.25, 739.99, 880.0, 1108.73]; // D5, E5, F#5, A5, C#6
const TIER_PING_HZ = { T0: 587.33, T1: 739.99, T2: 880.0, T3: 1108.73, T4: 1174.66 };
const UNLOCK_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'click'];

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

function readStoredPreference(storage) {
  try {
    const raw = storage?.getItem?.(STORAGE_KEY);
    if (raw === 'off') return false;
    if (raw === 'on') return true;
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
  return true; // On by default with one-click mute.
}

function writeStoredPreference(storage, enabled) {
  try {
    storage?.setItem?.(STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // Ignore storage write errors.
  }
}

function resolveSameOriginUrl(baseUrl, ext, originBase) {
  if (!baseUrl) return null;
  try {
    const base = new URL(originBase || globalThis.location?.href || 'https://example.invalid/');
    const resolved = new URL(`${baseUrl}${ext}`, base);
    if (resolved.origin !== base.origin || !['https:', 'http:'].includes(resolved.protocol)) return null;
    return resolved.href;
  } catch {
    return null;
  }
}

function candidateAudioUrls(audioBase, originBase) {
  const probe = typeof globalThis.Audio === 'function' ? new globalThis.Audio() : null;
  const prefersOgg = !probe || Boolean(probe.canPlayType?.('audio/ogg; codecs="opus"'));
  const order = prefersOgg ? ['.ogg', '.m4a'] : ['.m4a', '.ogg'];
  return order.map(ext => resolveSameOriginUrl(audioBase, ext, originBase)).filter(Boolean);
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
  originBase = globalThis.location?.href,
  AudioContextCtor = globalThis.AudioContext || globalThis.webkitAudioContext || null,
  fetchFn = globalThis.fetch ? (...args) => globalThis.fetch(...args) : null,
  storage = globalThis.localStorage,
  win = globalThis.window,
  doc = globalThis.document,
  onChange = null,
} = {}) {
  let enabled = readStoredPreference(storage);
  let destroyed = false;
  let ctx = null;
  let masterGain = null;
  let bgmGain = null;
  let bgmFilter = null;
  let sfxGain = null;
  let bgmSource = null;
  let bgmBuffer = null;
  let loadPromise = null;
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
      loaded: Boolean(bgmBuffer),
      supported: typeof AudioContextCtor === 'function',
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
    bgmGain.gain.value = 0.56;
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
    if (typeof ctx.addEventListener === 'function') {
      ctx.addEventListener('statechange', () => {
        if (!destroyed && ctx?.state === 'running') {
          unbindUnlock();
          applyMasterGain(0.35);
          startLoopIfReady();
        }
        notify();
      });
    }
    return ctx;
  }

  function startLoopIfReady() {
    if (!enabled || destroyed || !ctx || !bgmBuffer || bgmSource) return;
    const source = ctx.createBufferSource();
    source.buffer = bgmBuffer;
    source.loop = true;
    source.connect(bgmGain);
    source.start(0);
    bgmSource = source;
    applyMasterGain(0.45);
  }

  function stopLoop() {
    if (!bgmSource) return;
    try {
      bgmSource.stop();
      bgmSource.disconnect();
    } catch {
      // Source may already be stopped.
    }
    bgmSource = null;
  }

  async function loadScore() {
    if (bgmBuffer || loadPromise || !audioBase || !fetchFn) return bgmBuffer;
    const context = ensureGraph();
    if (!context) return null;
    const urls = candidateAudioUrls(audioBase, originBase);
    if (!urls.length) return null;
    loadPromise = (async () => {
      for (const url of urls) {
        if (destroyed) return null;
        try {
          const response = await fetchFn(url, { credentials: 'same-origin' });
          if (!response?.ok) continue;
          const bytes = await response.arrayBuffer();
          if (destroyed || !ctx) return null;
          const decoded = await ctx.decodeAudioData(bytes.slice(0));
          if (destroyed) return null;
          bgmBuffer = decoded;
          if (enabled) startLoopIfReady();
          notify();
          return decoded;
        } catch {
          // Try next codec candidate.
        }
      }
      return null;
    })();
    return loadPromise;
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
    loadScore();
    if (context.state === 'running') {
      unbindUnlock();
      startLoopIfReady();
      applyMasterGain(0.35);
      notify();
      return;
    }
    bindUnlock();
    try {
      const pending = context.resume?.();
      if (pending && typeof pending.then === 'function') {
        pending.then(() => {
          if (destroyed || !enabled) return;
          if (context.state === 'running') {
            unbindUnlock();
            startLoopIfReady();
            applyMasterGain(0.35);
            notify();
          }
        }).catch(() => {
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
    const base = TIER_PING_HZ[tier] || TIER_PING_HZ.T0;
    const amp = 0.02 + 0.035 * clamp(Number.isFinite(freshness) ? freshness : 1, 0, 1);
    playTone({ freq: base, duration: 0.16, gain: amp, type: 'sine', attack: 0.005 });
    playTone({ freq: base * 1.5, duration: 0.11, gain: amp * 0.25, type: 'sine', attack: 0.006 });
    return true;
  }

  function playStageStep(stageIndex = 0) {
    if (!sfxReady()) return false;
    const nowMs = ctx.currentTime * 1000;
    if (nowMs - lastStageAt < 150) return false;
    lastStageAt = nowMs;
    const idx = clamp(Math.floor(stageIndex), 0, LYDIAN_STAGE_HZ.length - 1);
    return playTone({ freq: LYDIAN_STAGE_HZ[idx], duration: 0.095, gain: 0.028, type: 'sine', attack: 0.003 });
  }

  function playTransitDip(depthPpm) {
    const dipHz = computeTransitDipHz(depthPpm);
    if (!dipHz || !sfxReady()) return false;
    const now = ctx.currentTime;
    const base = 587.33; // D5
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
    if (persist) writeStoredPreference(storage, enabled);
    if (enabled) {
      tryResume();
      if (feedback) playSwitchClick(true);
    } else {
      unbindUnlock();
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
    if (enabled) tryResume();
    notify();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    unbindUnlock();
    if (doc?.removeEventListener) {
      doc.removeEventListener('visibilitychange', handleVisibility);
    }
    stopLoop();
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
    start,
    setEnabled,
    toggle,
    updateTelemetry,
    playFramePing,
    playStageStep,
    playTransitDip,
    playSwitchClick,
    destroy,
  };
}
