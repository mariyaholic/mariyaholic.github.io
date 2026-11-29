export const XO_WELCOME = {
  officer: 'Ava Crescentia',
  role: 'Executive Officer · Cygnus Observatory',
  title: 'Welcome to Cygnus Observatory',
  intro: 'Follow active workers, review completed batches, and inspect individual targets from this deck.',
  highlights: [
    { label: 'Sky views', detail: 'Use the Astrolabe to locate targets or open the 3D Cupola to look around the sky.' },
    { label: 'Batch history', detail: 'Select a batch or target on the punch card to review the recorded results.' },
    { label: 'Panel help', detail: 'Select the question mark in a panel for its controls and readouts.' },
  ],
};

const officer = 'Ava Crescentia (XO)';
export const XO_HELP = {
  astrolabe: {
    title: 'Astrolabe', officer,
    summary: 'The Astrolabe plots recorded targets and active workers with known sky coordinates.',
    tips: [
      'Switch between the radar and globe views. Drag the globe to rotate it.',
      'Select a plotted target or choose one from the target menu to inspect its record.',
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
      'Choose Clear lane filter to restore the full view.',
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
const activeHelp = new WeakMap();
let nextId = 0;

function addElement(parent, tag, properties) {
  const element = parent.ownerDocument.createElement(tag);
  Object.assign(element, properties);
  parent.append(element);
  return element;
}

function escapePressed(event) {
  return event.key === 'Escape' && !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.altKey;
}

export function createXoWelcome(container, { storage, onClose } = {}) {
  const document = container.ownerDocument;
  const events = new AbortController();
  const { officer, role, title, intro, highlights } = XO_WELCOME;
  const el = addElement(container, 'section', { className: 'cl-xo-welcome', hidden: true });
  const heading = addElement(el, 'header', { className: 'cl-xo-welcome-head' });
  const headingId = `cl-xo-welcome-${++nextId}`;
  addElement(heading, 'h2', { id: headingId, textContent: title });
  const dismiss = addElement(heading, 'button', { className: 'cl-xo-welcome-close', type: 'button', textContent: '×' });
  dismiss.setAttribute('aria-label', 'Dismiss welcome briefing');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-labelledby', headingId);
  addElement(el, 'p', { className: 'cl-xo-officer', textContent: officer });
  addElement(el, 'p', { className: 'cl-xo-role', textContent: role });
  addElement(el, 'p', { className: 'cl-xo-intro', textContent: intro });
  const list = addElement(el, 'dl', { className: 'cl-xo-highlights' });
  for (const { label, detail } of highlights) {
    const item = addElement(list, 'div');
    addElement(item, 'dt', { textContent: label });
    addElement(item, 'dd', { textContent: detail });
  }
  const begin = addElement(el, 'button', { className: 'cl-xo-begin', type: 'button', textContent: 'Begin Watch' });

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
    if (!isOpen() || activeHelp.has(document) || !escapePressed(event)) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }, listenerOptions);
  if (!dismissed) open();
  return {
    el, open, close, isOpen,
    destroy() {
      events.abort();
      if (isOpen()) hide();
      el.remove();
    },
  };
}

export function attachXoHelp(headerEl, key, { root = headerEl, signal, onToggle } = {}) {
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
  addElement(heading, 'h2', { id: `${id}-title`, textContent: title });
  const dismiss = addElement(heading, 'button', { className: 'cl-xo-popover-close', type: 'button', textContent: '×' });
  dismiss.setAttribute('aria-label', 'Close XO help');
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-labelledby', `${id}-title`);
  popover.setAttribute('aria-describedby', `${id}-summary`);
  addElement(popover, 'p', { className: 'cl-xo-officer', textContent: officer });
  addElement(popover, 'p', { className: 'cl-xo-summary', id: `${id}-summary`, textContent: summary });
  const list = addElement(popover, 'ul', { className: 'cl-xo-tips' });
  for (const tip of tips) addElement(list, 'li', { textContent: tip });

  const isOpen = () => !popover.hidden;
  function close() {
    if (!isOpen()) return;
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
