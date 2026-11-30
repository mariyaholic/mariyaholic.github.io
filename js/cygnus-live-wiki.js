import { addElement, setAttributes } from './cygnus-live-xo.js';

const SVG = 'http://www.w3.org/2000/svg';

function entry(id, title, description, keywords = '') { return { id, title, description, keywords }; }

export const WIKI_SECTIONS = [
  {
    id: 'tiers',
    title: 'Tiers & Lifecycle',
    entries: [
      entry('t0', 'T0 · Null / Baseline', 'The screened light curve had no residual transit candidate above the search threshold. A shallow event or one outside the observed cadence and coverage can escape the screen.'),
      entry('t1', 'T1 · Screen Hit / Pending Pixel Vet', 'A dip passed the initial light-curve screen. The same-epoch Target Pixel File (TPF) is needed to test its source and centroid. A deferred hit can enter T1 Recovery.'),
      entry('r1', 'R1 · T1 Recovery Lane', 'The recovery worker puts deferred T1 targets from prior batches through pixel vetting. A new outcome transfers the existing target between tiers. The screened count stays fixed.', 'reprocessing retry'),
      entry('t2', 'T2 · Pixel-Vetted Lead', 'The event survived a single-sector pixel and centroid audit. It remains an unverified lead pending independent observations and a more precise source fit.'),
      entry('triage', 'T2→T3 · Triage Lane', 'Stage A checks ExoFOP records and whether the measured event times match known ephemerides. Stage B tests held-out SPOC 120-s sectors with box least squares (BLS) and Lomb–Scargle periodograms. Stage C fits the calibrated TESS pixel response function (PRF) to locate the dip.', 't2 to t3 independent follow-up held out'),
      entry('t3', 'T3 · Independently Supported Candidate / Deep Follow-up Hold', 'The candidate survived checks in independent held-out sectors and the PRF source-localization test. A deep follow-up hold means the available evidence warrants further work, sometimes with a new observing epoch.'),
      entry('t4', 'T4 · Established / Published Confirmation', 'An external publication or other sufficient independent evidence, such as confirmation across instruments, establishes the identification. The tier requires evidence beyond the live pipeline.'),
      entry('closed', 'Closed · Falsified / Resolved', 'The audit resolved the signal as a known TESS Object of Interest (TOI), a drifted ephemeris, a secondary eclipse or eclipsing binary (EB), an orbit-gap ramp, stellar variability or pulsation, scattered light, a blend, or another documented explanation.', 't2→× rejected'),
      entry('incomplete', 'Incomplete · Eligible for Retry', 'An interruption or a missing archive product prevented completion. The target can be retried and appears separately from the completed screened count.', 'inc'),
    ],
  },
  {
    id: 'instruments',
    title: 'Panels & Instruments',
    entries: [
      entry('sphaera', 'Sphaera Caelestis · Sky Radar and Celestial Globe', 'The 2D radar and 3D globe plot right ascension and declination in ICRS at the live catalog’s J2015.5 epoch. The point color follows the authoritative tier for each target.', 'map'),
      entry('transitus', 'Transitus Lucis · Transit Model and Cupola', 'The star-disk model and 3D Cupola show how a companion could cross the star at the displayed transit depth. T0 shows a search chord only, T1 a hollow dashed potential companion, T2 a semi-solid indicative companion, T3 a strong depiction, and T4 a depiction of an established companion. The images illustrate a model of the observation.'),
      entry('telemetry', 'Sweep Telemetry · Project Counts and History', 'The 24H, 7D, and PROJECT rollups deduplicate screened targets across sweeps and follow-up. The batch-history sparkline opens into the full-screen Analytics Explorer for timeline zoom, tier flows, and breakdowns.'),
      entry('tabula', 'Tabula Stellarum · Deduplicated Punch Card', 'Each unique TESS Input Catalog identifier (TIC) gets one cell in its authoritative tier. R1 marks T1 Recovery, T2→T3 marks triage or promotion, and T2→× marks a lead closed in triage.'),
      entry('ductus', 'Ductus Sidereus · Worker Bus', 'The bus follows active Cloud, Colab, T1 Recovery, and T2→T3 Triage workers through FETCH/GATE → SCREEN/HELD-OUT → NULL/PRF → T2 VET/DISPOSE → DELIVER. The paired labels describe the work done by sweep and follow-up lanes.', 'pipeline stages'),
      entry('organon', 'Organon Sonorum · Observatory Audio', 'The ambient synthesizer generates observatory audio. The radio groups tracks and transitions by harmonic compatibility.'),
    ],
  },
  {
    id: 'glossary',
    title: 'Astronomy & Metrics',
    entries: [
      entry('flux', 'ppm & ppt · Transit Depth', 'Parts per million and parts per thousand express fractional flux loss. 1 ppt = 1,000 ppm = 0.1%. With a central, undiluted transit and a uniformly bright stellar disk, the approximate planet radius is sqrt(depth) × R_star, using depth as a fraction and the stellar radius R_star in the desired radius unit.', 'percent fractional flux drop'),
      entry('time', 'BJD_TDB · Barycentric Transit Time', 'Barycentric Julian Date in Barycentric Dynamical Time expresses the event time in days. The light-travel correction places the observation at the Solar System barycenter so timings can be compared across observers. Batch completion uses UTC.'),
      entry('coordinates', 'ICRS J2015.5 · Sky Coordinates', 'The International Celestial Reference System defines the axes for right ascension and declination in degrees. J2015.5 is the position epoch used by the live catalog and Gaia DR2. Gaia DR3 uses J2016.0, so high-proper-motion sources can need epoch propagation before a match.', 'reference frame gaia dr2 dr3 epoch'),
      entry('spoc', 'SPOC 120-s · Two-minute TESS Products', 'The TESS Science Processing Operations Center provides calibrated two-minute cadence light curves and Target Pixel Files (_tp.fits). The light curve records flux over time. The pixel file retains the image cutout at each cadence for source tests.', 'tpf'),
      entry('sap', 'SAP vs PDCSAP · Flux Reductions', 'Simple Aperture Photometry sums flux inside the chosen aperture. Pre-search Data Conditioning corrects the SAP series for instrumental systematics. Opposite dip signs or large amplitude mismatches flag possible ramps or reduction artifacts.'),
      entry('null', 'Empirical Null (k/N) · False-alarm Check', 'k counts the null-injection or phase-shift trials whose statistic meets or exceeds the observed candidate statistic, out of N trials. A result of 0/N records zero exceedances with finite resolution 1/N. Search-wide false alarm also depends on how many tests were run and how they are related.'),
      entry('prf', 'Calibrated TESS PRF · Pixel Response Function', 'The official UPDATED_2.0 PRF uses 9×9 subpixel sampling. Fits across registration shifts and model uncertainty floors compare the expected pixel pattern of an on-target dip with patterns from nearby blends.'),
      entry('localization', 'Difference-Image Localization · Source Position', 'Subtract out-of-transit pixels from in-transit pixels to isolate the deficit, then fit its centroid and compare it to the target position. A significant displacement fails the source test even inside a coarse aperture.', 'centroid'),
      entry('ceiling', 'archival_ceiling · Public Data Exhausted', 'The lead has exhausted the available public TESS and related archive tests. A new telescope observation is needed to test the remaining explanations.'),
      entry('signature', 'Ed25519 Signed Telemetry · Frame Verification', 'The browser verifies each live frame’s Ed25519 signature against the pinned public key before accepting the telemetry. Verification authenticates the payload and checks its integrity. Scientific evidence is assessed by the observing and vetting tests.', 'cryptographic signature'),
    ],
  },
  {
    id: 'pipeline',
    title: 'Pipeline & Funnel',
    entries: [
      entry('sweep', 'TESS SPOC Catalog → Sweep', 'Cloud and Colab screen the light curves. A completed sweep result enters T0, T1, T2, or closed. An interrupted attempt remains incomplete until retried.'),
      entry('recovery', 'T1 → R1 Recovery', 'Deferred light-curve screen hits return for a pixel audit. The source T1 balance is debited when a recovery result moves the target to another tier.'),
      entry('follow-up', 'T2 → T2→T3 Triage', 'The ExoFOP and ephemeris gate comes first, followed by independent held-out sectors and a calibrated PRF source fit. Triage can promote to T3, close the lead, or hold it in T2 for further evidence.'),
      entry('methods', 'Full Methods & Publication Policy', 'Read the screening methods, evidence standards, and publication rules.'),
      entry('dossiers', 'Published Candidate Dossiers', 'Read the public evidence, provenance, and remaining checks for individual candidates.'),
    ],
  },
];

function searchText(value) {
  return String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replaceAll('→', ' to ').replace(/[–—_-]/g, ' ').trim();
}

// Matches are flat and retain the section identity so a caller can group cross-tab results.
export function filterWikiEntries(query, tabId) {
  const terms = searchText(query).split(/\s+/).filter(Boolean);
  return WIKI_SECTIONS.filter(section => !tabId || tabId === 'all' || section.id === tabId)
    .flatMap(section => section.entries.filter(item => {
      const haystack = searchText(`${section.title} ${item.title} ${item.description} ${item.keywords}`);
      return terms.every(term => haystack.includes(term));
    }).map(item => ({ ...item, sectionId: section.id, sectionTitle: section.title })));
}

export function add(parent, tag, className, text, attrs) {
  const properties = {};
  if (className) properties.className = className;
  if (text) properties.textContent = text;
  return addElement(parent, tag, properties, null, attrs);
}

export function style(el, properties) {
  for (const [name, value] of Object.entries(properties)) el.style.setProperty(name, value);
}

export function svgAdd(parent, name, attrs, text, doc = parent.ownerDocument) {
  const el = doc.createElementNS?.(SVG, name) ?? doc.createElement(name);
  setAttributes(el, attrs);
  if (text) el.textContent = text;
  parent?.append(el);
  return el;
}

export function dialogHeader(container, className, id, title, closeLabel, closeClass) {
  const el = add(container, 'dialog', `cl-panel ${className}`, '', {
    role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': `${id}-title`,
  });
  el.hidden = true;
  const head = add(el, 'header', 'cl-panel-head');
  const heading = add(head, 'h2', '', title);
  heading.id = `${id}-title`;
  const closeButton = add(head, 'button', closeClass, '×', { 'aria-label': closeLabel });
  closeButton.type = 'button';
  return { el, closeButton };
}

export function createDialog(el, focus, { focusSelector, onClose, layout }) {
  style(el, { position: 'fixed', inset: '0', margin: 'auto', 'z-index': '10', overflow: 'auto',
    color: 'var(--cl-ink, #e8eef2)', 'color-scheme': 'dark', ...layout });
  const doc = el.ownerDocument;
  let previousFocus;
  const isOpen = () => !el.hidden;
  function open() {
    if (isOpen()) return;
    previousFocus = doc.activeElement;
    el.hidden = false;
    if (el.showModal) el.showModal();
    else el.setAttribute('open', '');
    focus.focus();
  }

  function close(notify = true) {
    if (!isOpen()) return;
    el.hidden = true;
    if (el.close) el.close();
    else el.removeAttribute('open');
    if (previousFocus?.isConnected) previousFocus.focus();
    previousFocus = null;
    onClose(notify);
  }

  el.addEventListener('cancel', event => {
    event.preventDefault();
    close();
  });
  el.addEventListener('close', () => {
    if (isOpen() && !el.open) close();
  });
  el.addEventListener('keydown', event => {
    if (!isOpen()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Tab') {
      const focusable = [...el.querySelectorAll(focusSelector)]
        .filter(node => node.tabIndex >= 0 && !node.disabled && !node.closest('[hidden]'));
      const first = focusable[0];
      const last = focusable.at(-1);
      if (doc.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }
  });
  return { open, close, isOpen };
}

function drawPipeline(parent) {
  const scroll = add(parent, 'div', 'cl-wiki-pipeline');
  style(scroll, { 'overflow-x': 'auto' });
  scroll.tabIndex = 0;
  scroll.setAttribute('aria-label', 'Scrollable pipeline diagram');
  const svg = svgAdd(scroll, 'svg', {
    viewBox: '0 0 920 410', width: '100%', role: 'img',
    'aria-label': 'The TESS SPOC catalog feeds Cloud and Colab sweep workers. T1 goes to recovery. T2 triage runs the gate, held-out sectors, and PRF fit before promotion, closure, or hold.',
  });
  style(svg, { 'min-width': '43rem', display: 'block' });
  const boxes = {
    catalog: [12, 150, 120, 'TESS SPOC Catalog'],
    sweep: [158, 150, 119, 'Sweep', 'Cloud / Colab'],
    t0: [305, 12, 105, 'T0', '', 'var(--cl-t0, #a7b5bf)'],
    t1: [305, 72, 105, 'T1', '', 'var(--cl-t1, #4ee6b0)'],
    t2: [305, 150, 105, 'T2', '', 'var(--cl-t2, #e8a23b)'],
    closed: [305, 227, 105, 'closed', '', 'var(--cl-closed, #e85d5d)'],
    incomplete: [305, 304, 105, 'incomplete', '', 'var(--cl-inc, #8395a8)'],
    recovery: [443, 72, 132, 'R1 Recovery', '', 'var(--cl-t1, #4ee6b0)'],
    triage: [443, 150, 132, 'T2→T3 Triage', '', 'var(--cl-t2, #e8a23b)'],
    a: [604, 150, 142, 'Stage A', 'ExoFOP / ephemerides'],
    b: [604, 227, 142, 'Stage B', 'Held-out sectors'],
    c: [604, 304, 142, 'Stage C', 'Calibrated PRF'],
    t3: [781, 252, 126, 'T3 · Promoted', '', 'var(--cl-t3, #3cc8e8)'],
    rejected: [781, 304, 126, 'closed', '', 'var(--cl-closed, #e85d5d)'],
    held: [781, 356, 126, 'T2 · Held', '', 'var(--cl-t2, #e8a23b)'],
  };
  const height = 44;
  const ink = 'var(--cl-ink, #e8eef2)';
  const muted = 'var(--cl-muted, #7c8b96)';
  const pairs = [
    ['catalog', 'sweep'], ['sweep', 't0'], ['sweep', 't1'], ['sweep', 't2'], ['sweep', 'closed'],
    ['sweep', 'incomplete'], ['t1', 'recovery'], ['t2', 'triage'], ['triage', 'a'],
    ['a', 'b'], ['b', 'c'], ['c', 't3'], ['c', 'rejected'], ['c', 'held'],
  ];
  for (const [from, to] of pairs) {
    const [sx, sy, sw] = boxes[from];
    const [tx, ty, tw] = boxes[to];
    const vertical = sx === tx;
    const x = vertical ? sx + sw / 2 : sx + sw;
    const y = vertical ? sy + height : sy + height / 2;
    const endX = vertical ? tx + tw / 2 : tx;
    const endY = vertical ? ty : ty + height / 2;
    const midX = (x + endX) / 2;
    const route = vertical ? `M${x} ${y}V${endY}` : `M${x} ${y}C${midX} ${y} ${midX} ${endY} ${endX} ${endY}`;
    const arrow = vertical ? `M${endX - 4} ${endY - 6}l4 6 4 -6` : `M${endX - 6} ${endY - 4}l6 4 -6 4`;
    svgAdd(svg, 'path', { d: `${route} ${arrow}`, fill: 'none', stroke: muted, 'stroke-width': 1.5 });
  }
  for (const [x, y, width, label, detail, color = ink] of Object.values(boxes)) {
    svgAdd(svg, 'rect', { x, y, width, height, rx: 3, fill: 'var(--cl-well, #090c10)', stroke: color });
    svgAdd(svg, 'text', { x: x + width / 2, y: y + (detail ? 18 : 27), fill: color,
      'text-anchor': 'middle', 'font-size': 14 }, label);
    if (detail) svgAdd(svg, 'text', { x: x + width / 2, y: y + 34, fill: muted,
      'text-anchor': 'middle', 'font-size': 12 }, detail);
  }
}

let wikiId = 0;

export function createObservatoryWiki(container, {
  methodsUrl = '/methods/', candidatesUrl = '/candidates/', onClose = null,
} = {}) {
  const doc = container.ownerDocument;
  const id = `cl-wiki-${++wikiId}`;
  const { el, closeButton } = dialogHeader(container, 'cl-wiki', id,
    'Observatory Field Guide', 'Close observatory field guide', 'cl-wiki-close');
  const label = add(el, 'label', '', 'Search the field guide');
  label.htmlFor = `${id}-search`;
  const search = add(el, 'input', 'cl-wiki-search');
  search.type = 'search';
  search.id = label.htmlFor;
  style(search, { display: 'block', width: '100%', 'box-sizing': 'border-box', 'margin-bottom': '.75rem' });
  const tabs = add(el, 'div', 'cl-controls cl-mode-switch cl-wiki-tabs', '', {
    role: 'tablist', 'aria-label': 'Field guide sections',
  });
  style(tabs, { display: 'flex', 'flex-wrap': 'wrap', gap: '.3rem' });
  const status = add(el, 'p', 'cl-wiki-status', '', { role: 'status' });
  const panel = add(el, 'section', 'cl-wiki-entries', '', { role: 'tabpanel' });
  panel.id = `${id}-panel`;
  panel.tabIndex = 0;

  const sections = [{ id: 'all', title: 'All results' }, ...WIKI_SECTIONS];
  const tabButtons = new Map();
  let activeTab = 'tiers';
  let lastSectionTab = activeTab;
  let query = '';
  let destroyed = false;

  for (const section of sections) {
    const tab = add(tabs, 'button', '', '', { role: 'tab', 'aria-controls': panel.id });
    tab.type = 'button';
    tab.id = `${id}-tab-${section.id}`;
    tab.addEventListener('click', () => selectTab(section.id));
    tabButtons.set(section.id, tab);
  }

  function selectTab(tabId) {
    if (!tabButtons.has(tabId) || (tabId === 'all' && !query.trim())) return;
    activeTab = tabId;
    if (tabId !== 'all') lastSectionTab = tabId;
    render();
  }

  function linkHref(value, fallback) {
    try {
      const base = doc.location?.href ?? 'https://cygnus.invalid/';
      const url = new URL(value, base);
      if (/^https?:$/.test(url.protocol) && !url.pathname.startsWith('//')) {
        if (url.origin === new URL(base).origin) return `${url.pathname}${url.search}${url.hash}`;
        if (url.origin === 'https://cygnus-sky.pages.dev') return url.href;
      }
    } catch {
      // Invalid route options fall back to the site path.
    }
    return fallback;
  }

  function render() {
    const searching = Boolean(query.trim());
    const matches = filterWikiEntries(query);
    const counts = new Map();
    for (const { sectionId } of matches) counts.set(sectionId, (counts.get(sectionId) ?? 0) + 1);
    for (const section of sections) {
      const tab = tabButtons.get(section.id);
      const selected = activeTab === section.id;
      const count = section.id === 'all' ? matches.length : (counts.get(section.id) ?? 0);
      tab.hidden = section.id === 'all' && !searching;
      tab.textContent = searching ? `${section.title} (${count})` : section.title;
      tab.setAttribute('aria-selected', String(selected));
      tab.setAttribute('aria-pressed', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    panel.setAttribute('aria-labelledby', tabButtons.get(activeTab).id);
    panel.replaceChildren();
    const visible = activeTab === 'all' ? matches : matches.filter(item => item.sectionId === activeTab);
    status.textContent = searching ? `${visible.length} ${visible.length === 1 ? 'match' : 'matches'}` : '';
    status.hidden = !searching;
    if (activeTab === 'pipeline' && !searching) drawPipeline(panel);
    let lastSection;
    for (const item of visible) {
      if (activeTab === 'all' && item.sectionId !== lastSection) {
        add(panel, 'h3', '', item.sectionTitle);
        lastSection = item.sectionId;
      }
      const section = add(panel, 'article', 'cl-wiki-entry');
      const heading = add(section, activeTab === 'all' ? 'h4' : 'h3');
      if (item.id === 'methods' || item.id === 'dossiers') {
        const path = item.id === 'methods' ? linkHref(methodsUrl, '/methods/') : linkHref(candidatesUrl, '/candidates/');
        const anchor = add(heading, 'a', '', item.title); anchor.setAttribute('href', path); if (path.startsWith('https://')) { anchor.setAttribute('target', '_blank'); anchor.setAttribute('rel', 'noopener noreferrer'); }
      } else heading.textContent = item.title;
      add(section, 'p', '', item.description);
    }
  }

  function setSearch(value) {
    const wasSearching = Boolean(query.trim());
    query = String(value ?? '');
    search.value = query;
    if (query.trim() && !wasSearching) activeTab = 'all';
    if (!query.trim() && activeTab === 'all') activeTab = lastSectionTab;
    render();
  }

  const { open: show, close, isOpen } = createDialog(el, search, {
    focusSelector: 'button, input, a[href], [tabindex]',
    onClose: notify => { if (notify) onClose?.(); },
    layout: { width: 'min(60rem, 94vw)', 'max-height': '90vh', 'background-color': 'var(--cl-deck, #0c0f13)',
      font: '1rem/1.5 var(--cl-display, Strait, sans-serif)' },
  });
  function open(tabId) {
    if (destroyed) return;
    selectTab(tabId);
    show();
  }

  search.addEventListener('input', () => setSearch(search.value));
  closeButton.addEventListener('click', () => close());
  el.addEventListener('keydown', event => {
    if (!isOpen() || event.defaultPrevented) return;
    const visibleTabs = [...tabButtons].filter(([, button]) => !button.hidden);
    const index = visibleTabs.findIndex(([, button]) => event.target === button);
    if (index !== -1 && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const next = { Home: 0, End: visibleTabs.length - 1, ArrowLeft: index - 1, ArrowRight: index + 1 };
      const [tabId, button] = visibleTabs[(next[event.key] + visibleTabs.length) % visibleTabs.length];
      selectTab(tabId);
      button.focus();
    }
  });
  render();

  return {
    el, open, close: () => close(), isOpen, setSearch,
    destroy() {
      close(false);
      destroyed = true;
      el.remove();
    },
  };
}
