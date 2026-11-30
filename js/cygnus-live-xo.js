import { resolveSameOriginUrl } from './cygnus-live-audio.js';

export const XO_WELCOME = {
  officer: 'Ava Crescentia',
  role: 'Executive Officer · Cygnus Observatory',
  title: 'Welcome to Cygnus Observatory',
  intro: 'Follow active workers, review completed batches, and inspect individual targets from this deck.',
  highlights: [
    { label: 'Sky views', detail: 'Use the Astrolabe to locate targets or open the 3D Cupola to look around the sky.' },
    { label: 'Batch history', detail: 'Select a batch or target on the punch card to review the recorded results.' },
    { label: 'Observatory radio', detail: 'Use Organon Sonorum below the Astrolabe for cohesive radio chaining and EQ presets.' },
    { label: 'Panel help', detail: 'Select the question mark in a panel for its controls and readouts.' },
    { label: 'Support the observatory', detail: 'Help keep the live TESS sweep, archive hosting, and soundtrack running via Ko-fi.' },
  ],
};

const officer = 'Ava Crescentia (XO)';
export const XO_HELP = {
  astrolabe: {
    title: 'Astrolabe', officer,
    summary: 'The Astrolabe plots recorded targets and active workers with known sky coordinates.',
    tips: [
      'Switch between 2D Radar and 3D Globe views, scroll inside the frame to zoom, and drag to rotate or orbit.',
      'Use Reset to return to 1× home view, or select a plotted target to inspect its record.',
    ],
  },
  audio: {
    title: 'Organon Sonorum', officer,
    summary: 'The observatory audio deck plays the soundtrack with cohesive radio chaining, equalizer presets, and a live spectrum display.',
    tips: [
      'Pick any theme from the menu, or keep Radio On to chain harmonically compatible themes without repeating paths until every combination is exhausted.',
      'Choose an EQ preset from the dropdown, use the skip button for the next cohesive theme, or press M to mute.',
    ],
  },
  inspector: {
    title: 'Target inspector', officer,
    summary: 'The inspector shows the selected target’s recorded transit measurements and disposition.',
    tips: [
      'Use the arrows to move through targets, or choose Unpin to follow the latest updates.',
      'Open the source record to review the measurements and their uncertainties.',
    ],
  },
  punchcard: {
    title: 'Batch punch card', officer,
    summary: 'Each column represents a batch. The cells show screening outcomes.',
    tips: [
      'Select a column heading to review its batch, or select a target cell to open its record.',
      'Batch summaries can show outcome counts when individual target records are unavailable.',
    ],
  },
  bus: {
    title: 'Worker bus', officer,
    summary: 'Each lane shows a worker’s current target and processing stage.',
    tips: [
      'Select a lane to filter the targets on the sky map.',
      'Choose Clear lane filter to restore all targets.',
    ],
  },
  counters: {
    title: 'Processed statistics', officer,
    summary: 'The counters show screening progress, findings, and completed batches.',
    tips: [
      'Compare totals over the last 24 hours, the last seven days, and the full project.',
      'Findings per hour uses completed batches with recorded processing time.',
    ],
  },
  cupola: {
    title: '3D Cupola', officer,
    summary: 'The Cupola shows recorded targets and active worker beacons against the star catalogue. The readout shows right ascension, declination, and field of view.',
    tips: [
      'Drag the sky or use the arrow keys to look around. Scroll, pinch, or use + and − to zoom.',
      'Select a landmark to slew to it. Use the coordinate grids to orient yourself and Reset to return to the starting view.',
      'Use the tier buttons to show or hide recorded markers. Active worker beacons stay visible.',
      'Select a marker or choose a target from the menu to open its briefer. Choose 2D Deck to return to the live deck.',
    ],
  },
};

const WELCOME_KEY = 'cygnus.live.xo.welcomed.v1';
const DEFAULT_AVATAR = new URL('./img/ava-xo-px.png', import.meta.url).href;
const DEFAULT_VOICE_BASE = new URL('./audio/xo/', import.meta.url).href;
const VOICE_FPS = 10;
const PRONUNCIATIONS = {
  ICRS: 'I C R S', UTC: 'U T C', BJD: 'B J D', XO: 'X O',
  '3D': 'three D', '2D': 'two D',
  T0: 'T zero', T1: 'T one', T2: 'T two', T3: 'T three', T4: 'T four',
  ppm: 'parts per million',
};
const activeHelp = new WeakMap();
export const isXoHelpOpen = document => activeHelp.has(document);
let nextId = 0;

function spokenText(text) {
  return text.replace(/\b(?:ICRS|UTC|BJD|XO|[23]D|T[0-4]|ppm)\b/g, word => PRONUNCIATIONS[word]);
}

export function createXoVoice({ voiceBase = DEFAULT_VOICE_BASE, audio, win = globalThis.window } = {}) {
  const pageBase = win?.document?.baseURI;
  const origin = win?.location?.href ?? globalThis.location?.href ?? pageBase ?? import.meta.url;
  const base = resolveSameOriginUrl(voiceBase, pageBase ?? origin, origin);
  const fetchManifest = win?.fetch?.bind(win) ?? globalThis.fetch;
  const setTimer = win?.setInterval?.bind(win) ?? globalThis.setInterval;
  const clearTimer = win?.clearInterval?.bind(win) ?? globalThis.clearInterval;
  let manifestPromise;
  let active = null;
  let destroyed = false;

  function loadManifest() {
    manifestPromise ??= Promise.resolve().then(async () => {
      const response = await fetchManifest?.(new URL('manifest.json', base).href, {
        credentials: 'same-origin', mode: 'same-origin', redirect: 'error',
      });
      if (!response?.ok || (response.url && !resolveSameOriginUrl(response.url, origin))) return;
      const data = await response.json();
      if (data?.schema === 'cygnus.xo_voice/1' && Array.isArray(data.clips)) return data.clips;
    }).catch(() => {});
    return manifestPromise;
  }

  function releasePlayer(session) {
    const { player } = session;
    if (!player) return;
    session.player = null;
    player.onplaying = player.onended = player.onerror = null;
    player.pause?.();
    player.removeAttribute?.('src');
    player.load?.();
  }

  function clearMeter(session) {
    if (session.timer === null) return false;
    clearTimer(session.timer);
    session.timer = null;
    audio?.setVoiceDucking?.(false);
    return true;
  }

  function finish(session, cancelSpeech = false) {
    if (active !== session) return;
    active = null;
    releasePlayer(session);
    const { utterance } = session;
    if (utterance) {
      utterance.onstart = utterance.onend = utterance.onerror = null;
      if (cancelSpeech) win.speechSynthesis.cancel?.();
    }
    clearMeter(session);
    session.onState?.({ speaking: false, level: 0 });
  }

  function startMeter(session, player) {
    if (active !== session || session.timer !== null || (player && session.player !== player)) return;
    let frame = 0;
    function update() {
      if (active !== session || (player && session.player !== player)) return;
      const envelope = player && session.envelope;
      const sample = envelope?.[Math.floor(player.currentTime * VOICE_FPS)];
      const level = envelope ? (Number.isFinite(sample) ? Math.min(1, Math.max(0, sample)) : 0)
        : 0.28 + 0.11 * Math.sin(frame++ * 0.5);
      session.onState?.({ speaking: true, level });
    }
    session.timer = setTimer(update, 1000 / VOICE_FPS);
    audio?.setVoiceDucking?.(true);
    update();
  }

  function playSpeech(session) {
    const { speechSynthesis, SpeechSynthesisUtterance } = win ?? {};
    if (!speechSynthesis || typeof SpeechSynthesisUtterance !== 'function' || !session.text.trim()) {
      finish(session);
      return;
    }
    try {
      const utterance = new SpeechSynthesisUtterance(spokenText(session.text));
      utterance.lang = 'en-US';
      session.utterance = utterance;
      utterance.onstart = () => startMeter(session);
      utterance.onend = utterance.onerror = () => finish(session);
      speechSynthesis.speak(utterance);
    } catch {
      finish(session);
    }
  }

  function stop() {
    if (active) finish(active, true);
  }

  function speak(clipId, fallbackText = '', onState) {
    if (destroyed) return;
    stop();
    if (destroyed || active) return;
    const session = { clipId, text: fallbackText, onState, timer: null };
    active = session;
    if (base && typeof clipId === 'string' && /^[a-z][a-z0-9-]*$/.test(clipId)) {
      loadManifest().then(clips => {
        if (active !== session) return;
        const envelope = clips?.find(clip => clip?.id === clipId)?.envelope;
        if (Array.isArray(envelope) && envelope.length) session.envelope = envelope;
      });
      if (typeof win?.Audio === 'function') {
        let player;
        const fallback = () => {
          if (active !== session || session.player !== player) return;
          releasePlayer(session);
          if (clearMeter(session)) session.onState?.({ speaking: false, level: 0 });
          if (active === session) playSpeech(session);
        };
        try {
          player = session.player = new win.Audio();
          const extension = player.canPlayType?.('audio/ogg; codecs="vorbis"') ? 'ogg' : 'm4a';
          player.onplaying = () => startMeter(session, player);
          player.onended = () => { if (session.player === player) finish(session); };
          player.onerror = fallback;
          player.src = new URL(`ava-${clipId}.${extension}`, base).href;
          player.play()?.then(player.onplaying, fallback);
        } catch {
          fallback();
        }
        return;
      }
    }
    playSpeech(session);
  }

  return {
    speak, stop,
    isSpeaking: clipId => active !== null && (clipId === undefined || active.clipId === clipId),
    destroy() {
      destroyed = true;
      stop();
    },
  };
}

function addElement(parent, tag, properties) {
  const element = parent.ownerDocument.createElement(tag);
  Object.assign(element, properties);
  parent.append(element);
  return element;
}

function escapePressed(event) {
  return event.key === 'Escape' && !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.altKey;
}

function addIdentity(parent, avatarUrl) {
  const identity = addElement(parent, 'div', { className: 'cl-xo-identity' });
  const portrait = addElement(identity, 'div', { className: 'cl-xo-portrait' });
  portrait.dataset.speaking = 'false';
  const avatar = addElement(portrait, 'img', {
    className: 'cl-xo-avatar', width: 104, height: 104, alt: 'Ava Crescentia, Executive Officer',
  });
  avatar.src = avatarUrl ?? DEFAULT_AVATAR;
  const meter = addElement(portrait, 'span', { className: 'cl-xo-comm-meter' });
  meter.setAttribute('aria-hidden', 'true');
  return { portrait, label: addElement(identity, 'div') };
}

function addVoiceButton(parent, { voice, clipId, text, portrait, idleLabel, stopLabel, signal }) {
  const button = addElement(parent, 'button', {
    className: 'cl-xo-speak-btn', type: 'button', textContent: idleLabel, disabled: !voice,
  });
  button.setAttribute('aria-pressed', 'false');
  function updateButton(active) {
    const pressed = String(active);
    if (button.getAttribute('aria-pressed') === pressed) return;
    button.setAttribute('aria-pressed', pressed);
    button.textContent = active ? stopLabel : idleLabel;
  }
  button.addEventListener('click', () => {
    if (!voice) return;
    if (voice.isSpeaking(clipId)) {
      voice.stop();
      return;
    }
    voice.speak(clipId, text, ({ speaking, level }) => {
      portrait.dataset.speaking = String(speaking);
      portrait.style.setProperty('--cl-xo-level', String(level));
      updateButton(voice.isSpeaking(clipId));
    });
    updateButton(voice.isSpeaking(clipId));
  }, { signal });
}

export function createXoWelcome(container, { storage, onClose, avatarUrl, voice } = {}) {
  const document = container.ownerDocument;
  const events = new AbortController();
  const { officer, role, title, intro, highlights } = XO_WELCOME;
  const el = addElement(container, 'section', { className: 'cl-xo-welcome', hidden: true });
  const heading = addElement(el, 'header', { className: 'cl-xo-welcome-head' });
  const { portrait, label } = addIdentity(heading, avatarUrl);
  const headingId = `cl-xo-welcome-${++nextId}`;
  addElement(label, 'h2', { id: headingId, textContent: title });
  addElement(label, 'p', { className: 'cl-xo-officer', textContent: officer });
  addElement(label, 'p', { className: 'cl-xo-role', textContent: role });
  const dismiss = addElement(heading, 'button', { className: 'cl-xo-welcome-close', type: 'button', textContent: '×' });
  dismiss.setAttribute('aria-label', 'Dismiss welcome briefing');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-labelledby', headingId);
  addElement(el, 'p', { className: 'cl-xo-intro', textContent: intro });
  const list = addElement(el, 'dl', { className: 'cl-xo-highlights' });
  for (const { label, detail } of highlights) {
    const item = addElement(list, 'div');
    addElement(item, 'dt', { textContent: label });
    addElement(item, 'dd', { textContent: detail });
  }
  const actions = addElement(el, 'div', { className: 'cl-xo-welcome-actions' });
  const begin = addElement(actions, 'button', { className: 'cl-xo-begin', type: 'button', textContent: 'Begin Watch' });
  addVoiceButton(actions, {
    voice, clipId: 'welcome', text: [title, intro, ...highlights.map(item => item.detail)].join(' '),
    portrait, idleLabel: 'Voice Briefing', stopLabel: 'Stop Voice', signal: events.signal,
  });
  const support = addElement(actions, 'a', {
    className: 'cl-xo-kofi',
    href: 'https://ko-fi.com/O5O5YFZ0W',
    target: '_blank',
    rel: 'noopener noreferrer',
    textContent: 'Support on Ko-fi ↗',
  });
  support.setAttribute('href', 'https://ko-fi.com/O5O5YFZ0W');
  support.setAttribute('target', '_blank');
  support.setAttribute('rel', 'noopener noreferrer');
  support.setAttribute('aria-label', 'Support Cygnus Observatory on Ko-fi');

  let dismissed = false;
  let returnFocus;
  try {
    if (storage === undefined) storage = document.defaultView?.localStorage;
    dismissed = Boolean(storage?.getItem(WELCOME_KEY));
  } catch {
    // The briefing is still available when browser storage is blocked.
  }

  const isOpen = () => !el.hidden;
  function open() {
    if (events.signal.aborted || isOpen()) return;
    returnFocus = document.activeElement;
    el.hidden = false;
    begin.focus({ preventScroll: true });
  }
  function hide() {
    const restoreFocus = el.contains(document.activeElement);
    el.hidden = true;
    if (restoreFocus && returnFocus?.isConnected !== false) returnFocus?.focus({ preventScroll: true });
    returnFocus = null;
  }
  function close() {
    if (!isOpen()) return;
    voice?.stop();
    hide();
    try {
      storage?.setItem(WELCOME_KEY, '1');
    } catch {
      // Dismissal applies to the current visit even when storage is blocked.
    }
    onClose?.();
  }
  const listenerOptions = { signal: events.signal };
  dismiss.addEventListener('click', close, listenerOptions);
  begin.addEventListener('click', close, listenerOptions);
  document.addEventListener('keydown', event => {
    if (!isOpen() || isXoHelpOpen(document) || !escapePressed(event)) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }, listenerOptions);
  if (!dismissed) open();
  return {
    el, open, close, isOpen,
    destroy() {
      events.abort();
      voice?.stop();
      if (isOpen()) hide();
      el.remove();
    },
  };
}

export function attachXoHelp(headerEl, key, { root = headerEl, signal, onToggle, avatarUrl, voice } = {}) {
  if (!Object.hasOwn(XO_HELP, key) || signal?.aborted) return null;
  const document = headerEl.ownerDocument;
  const { title, officer, summary, tips } = XO_HELP[key];
  const events = new AbortController();
  const id = `cl-xo-help-${++nextId}`;
  const el = addElement(headerEl, 'button', { className: 'cl-xo-help-btn', type: 'button', textContent: '?' });
  el.setAttribute('aria-label', `Ask Ava Crescentia about ${title}`);
  el.setAttribute('aria-haspopup', 'dialog');
  el.setAttribute('aria-expanded', 'false');
  el.setAttribute('aria-controls', id);

  const popover = addElement(root, 'section', { className: 'cl-xo-popover', id, hidden: true });
  const heading = addElement(popover, 'header', { className: 'cl-xo-popover-head' });
  const { portrait, label } = addIdentity(heading, avatarUrl);
  addElement(label, 'h2', { id: `${id}-title`, textContent: title });
  addElement(label, 'p', { className: 'cl-xo-officer', textContent: officer });
  const actions = addElement(heading, 'div', { className: 'cl-xo-popover-actions' });
  addVoiceButton(actions, {
    voice, clipId: key, text: [title + '.', summary, ...tips].join(' '),
    portrait, idleLabel: 'Voice', stopLabel: 'Stop', signal: events.signal,
  });
  const dismiss = addElement(actions, 'button', { className: 'cl-xo-popover-close', type: 'button', textContent: '×' });
  dismiss.setAttribute('aria-label', 'Close XO help');
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-labelledby', `${id}-title`);
  popover.setAttribute('aria-describedby', `${id}-summary`);
  addElement(popover, 'p', { className: 'cl-xo-summary', id: `${id}-summary`, textContent: summary });
  const list = addElement(popover, 'ul', { className: 'cl-xo-tips' });
  for (const tip of tips) addElement(list, 'li', { textContent: tip });

  const isOpen = () => !popover.hidden;
  function close() {
    if (!isOpen()) return;
    if (voice?.isSpeaking(key)) voice.stop();
    const restoreFocus = popover.contains(document.activeElement);
    activeHelp.delete(document);
    el.setAttribute('aria-expanded', 'false');
    popover.hidden = true;
    if (restoreFocus) el.focus({ preventScroll: true });
    onToggle?.(false);
  }
  function open() {
    if (events.signal.aborted || isOpen()) return;
    activeHelp.get(document)?.();
    activeHelp.set(document, close);
    el.setAttribute('aria-expanded', 'true');
    popover.hidden = false;
    dismiss.focus({ preventScroll: true });
    onToggle?.(true);
  }
  function destroy() {
    events.abort();
    signal?.removeEventListener('abort', destroy);
    if (voice?.isSpeaking(key)) voice.stop();
    if (isOpen()) activeHelp.delete(document);
    popover.hidden = true;
    popover.remove();
    el.remove();
  }
  const listenerOptions = { signal: events.signal };
  el.addEventListener('click', () => isOpen() ? close() : open(), listenerOptions);
  dismiss.addEventListener('click', close, listenerOptions);
  document.addEventListener('pointerdown', event => {
    if (isOpen() && !popover.contains(event.target) && !el.contains(event.target)) close();
  }, { signal: events.signal, capture: true });
  root.addEventListener('keydown', event => {
    if (!isOpen() || !escapePressed(event)) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }, { ...listenerOptions, capture: true });
  signal?.addEventListener('abort', destroy, { once: true });
  return { el, popover, open, close, isOpen, destroy };
}
