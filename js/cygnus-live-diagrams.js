import {createLiveEngine, parseDeepLink, formatDeepLink} from './cygnus-live-engine.js';

const OUTCOMES = {
  T0: ['0', 't0'],
  T1: ['1', 't1'],
  T2: ['2', 't2'],
  T3: ['3', 't3'],
  closed: ['×', 'closed'],
  incomplete: ['–', 'inc'],
};
const STAGES = [['fetch', 'FETCH'], ['screen', 'SCREEN'], ['null', 'NULL'], ['t2_vet', 'T2 VET'], ['deliver', 'DELIVER']];
const TOKENS = ['bg', 'well', 'grid', 'amber', 'mint', 'ink', 'muted', 't0', 't1', 't2', 't3', 'closed', 'inc', 'font'];
const TAU = 2 * Math.PI;
const PAGE_SIZE = 12;

function node(tag, attrs = {}, label) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  if (label != null) el.textContent = label;
  return el;
}

function button(label, click, attrs = {}) {
  const el = node('button', {type: 'button', ...attrs}, label);
  el.addEventListener('click', click);
  return el;
}

function panel(title, className = '') {
  const el = node('section', {class: `cl-panel ${className}`, 'aria-label': title});
  const heading = node('div', {class: 'cl-panel-head'});
  heading.append(node('h2', {}, title));
  el.append(heading);
  return [el, heading];
}

function canvas(layer = false) {
  return node('canvas', {class: layer ? 'cl-layer' : '', 'aria-hidden': 'true'});
}

function palette(root) {
  const style = getComputedStyle(root);
  return Object.fromEntries(TOKENS.map(name => [name, style.getPropertyValue(`--cl-${name}`).trim()]));
}

function surface(canvasEl) {
  const bounds = canvasEl.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return null;
  const dpr = window.devicePixelRatio || 1;
  const width = Math.round(bounds.width * dpr);
  const height = Math.round(bounds.height * dpr);
  if (canvasEl.width !== width) canvasEl.width = width;
  if (canvasEl.height !== height) canvasEl.height = height;
  const ctx = canvasEl.getContext('2d');
  if (!ctx) return null;
  const sx = width / bounds.width;
  const sy = height / bounds.height;
  ctx.setTransform(sx, 0, 0, sy, 0, 0);
  return {ctx, bounds, sx, sy, width: bounds.width, height: bounds.height};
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
function targetId(target) { return target?.slug ?? target; }
function targetName(target) { return target.name || target.slug; }

function outcome(target) {
  if (/^(?:closed|reject)(?:$|[ _-])/i.test(target.disposition || '')) return 'closed';
  if (/^incomplete(?:$|[ _-])/i.test(target.disposition || '')) return 'incomplete';
  const disposition = target.disposition?.toUpperCase();
  if (Object.hasOwn(OUTCOMES, disposition)) return disposition;
  return Object.hasOwn(OUTCOMES, target.tier) ? target.tier : 'incomplete';
}

function targetLabel(target) {
  const id = target.tic == null ? target.slug : `TIC ${target.tic}`;
  return `${targetName(target)} · ${id} · ${target.tier || 'Tier unavailable'} · ${target.disposition || 'Disposition unavailable'}`;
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
  const frame = state.frameCount ? Math.max(0, state.frameIndex + 1) : 0;
  return `F${String(frame).padStart(3, '0')}/${String(state.frameCount || 0).padStart(3, '0')}`;
}

function workerTarget(worker, target) {
  return [target.slug, target.name, String(target.tic), `TIC ${target.tic}`].includes(worker?.target);
}

function createPunchCard(view, fullUrl) {
  const {compact, root} = view;
  const [el, head] = compact ? [node('div'), null] : panel('Batch Punch Card');
  const well = node('div', {class: 'cl-surface cl-card'});
  const layer = canvas(true);
  const scroll = node('div', {class: 'cl-card-scroll'});
  const grid = node('div', {class: 'cl-punch-grid', role: 'group', 'aria-label': 'Recorded batch targets'});
  const preview = node('p', {class: 'cl-preview'});
  const legend = node('div', {class: 'cl-legend', 'aria-label': 'Outcome legend'});
  for (const [key, [glyph]] of Object.entries(OUTCOMES)) {
    const entry = node('span');
    entry.append(node('b', {class: 'cl-glyph', 'data-outcome': key, 'aria-hidden': 'true'}, glyph), key);
    legend.append(entry);
  }
  if (head) head.append(legend);
  scroll.append(grid);
  well.append(layer, scroll);
  el.append(well, preview);
  scroll.addEventListener('scroll', () => view.requestPaint(), {passive: true});
  const cellTargets = new WeakMap();
  const empty = node('p', {}, 'Waiting for recorded targets.');
  let columns = [];
  let revealed = null;

  function makeCell() {
    const cell = compact && fullUrl ? node('a', {class: 'cl-punch-cell cl-glyph'}) :
      button('', event => view.pin(cellTargets.get(event.currentTarget)), {class: 'cl-punch-cell cl-glyph'});
    view.bindPreview(cell, () => cellTargets.get(cell));
    return cell;
  }

  function updateCell(cell, target) {
    const key = outcome(target);
    cellTargets.set(cell, target);
    cell.textContent = OUTCOMES[key][0];
    cell.dataset.outcome = key;
    cell.setAttribute('aria-label', targetLabel(target));
    cell.title = targetLabel(target);
    if (compact && fullUrl) {
      const url = new URL(fullUrl);
      url.hash = formatDeepLink({
        run: runId(view.state.activeRun), batch: target.batch || undefined, target: target.slug,
        mode: isLive(view.state) ? 'live' : 'replay',
      });
      cell.href = url.href;
    } else {
      cell.setAttribute('aria-pressed', String(view.pinned?.slug === target.slug));
    }
  }

  function update(model) {
    if (compact) {
      keyed(grid, model.targets, targetId, makeCell, updateCell);
      columns = [];
    } else {
      columns = model.columns;
      keyed(grid, columns, col => col.cycle, () => {
        const col = node('div', {class: 'cl-punch-column'});
        const header = button('', () => {
          const cycle = col.dataset.key;
          view.navigate(() => view.engine.selectBatch(batchId(view.state.activeBatch) === cycle ? null : cycle));
        }, {class: 'cl-batch-button'});
        col.append(header, node('div'));
        return col;
      }, (col, entry, index) => {
        const [header, cells] = col.children;
        header.textContent = String(index + 1).padStart(2, '0');
        header.title = entry.cycle;
        header.setAttribute('aria-label', `Batch ${index + 1} · ${entry.cycle}`);
        header.setAttribute('aria-pressed', String(entry.cycle === batchId(view.state.activeBatch)));
        keyed(cells, entry.targets, targetId, makeCell, updateCell);
      });
    }
    if (grid.childElementCount) empty.remove();
    else if (!empty.parentNode) scroll.append(empty);
    const selected = view.pinned;
    const id = selected ? `${selected.batch}/${selected.slug}` : null;
    if (!compact && selected && id !== revealed) {
      const cell = grid.querySelector('.cl-punch-cell[aria-pressed="true"]');
      if (cell) {
        const bounds = scroll.getBoundingClientRect();
        const rect = cell.getBoundingClientRect();
        scroll.scrollLeft += Math.min(0, rect.left - bounds.left) +
          Math.max(0, rect.right - bounds.left - scroll.clientWidth);
        scroll.scrollTop += Math.min(0, rect.top - bounds.top) +
          Math.max(0, rect.bottom - bounds.top - scroll.clientHeight);
      }
    }
    revealed = id;
  }

  function paint(colors, current) {
    preview.textContent = current ? targetLabel(current) :
      (compact ? 'Select a target to open it in the observatory.' : 'Focus or hover a cell to preview. Select it to pin.');
    const p = surface(layer);
    if (!p) return;
    well.setAttribute('data-drawn', '');
    fill(p, 0, 0, p.width, p.height, colors.bg);
    const right = p.bounds.left + scroll.clientWidth;
    const bottom = p.bounds.top + scroll.clientHeight;
    const visible = rect => rect.right > p.bounds.left && rect.left < right &&
      rect.bottom > p.bounds.top && rect.top < bottom;
    if (!compact) {
      const maxRows = Math.max(0, ...columns.map(col => col.targets.length));
      for (const col of grid.children) {
        const header = col.firstElementChild.getBoundingClientRect();
        if (header.right <= p.bounds.left || header.left >= right) continue;
        const x = header.left - p.bounds.left;
        const top = header.bottom - p.bounds.top;
        for (let row = 0; row < maxRows; row++) {
          const y = top + row * header.height;
          if (y + header.height < 0 || y >= scroll.clientHeight) continue;
          fill(p, x + header.width - 1, y, 1, header.height, colors.grid);
          fill(p, x, y + header.height - 1, header.width, 1, colors.grid);
        }
      }
    }
    for (const cell of grid.querySelectorAll('.cl-punch-cell')) {
      const rect = cell.getBoundingClientRect();
      if (!visible(rect)) continue;
      const [glyph, color] = OUTCOMES[cell.dataset.outcome];
      const x = rect.left - p.bounds.left;
      const y = rect.top - p.bounds.top;
      const active = cellTargets.get(cell)?.slug === current?.slug;
      fill(p, x + 2, y + 2, rect.width - 4, rect.height - 4, active ? colors[color] : colors.well);
      fill(p, x + 2, y + rect.height - 4, rect.width - 4, 2, colors[color]);
      text(p, glyph, x + rect.width / 2, y + rect.height / 2, 12,
        active ? colors.bg : colors[color], colors.font, 'center');
    }
  }

  return {el, surface: well, update, paint};
}

function createBus(view) {
  const [el, head] = panel('ASCII Instrument Bus');
  const clear = button('Clear worker filter', () => view.navigate(() => view.engine.filterWorker(null)));
  head.append(clear);
  const well = node('div', {class: 'cl-surface cl-bus'});
  const layer = canvas(true);
  const grid = node('div', {class: 'cl-bus-grid cl-bus-head', 'aria-hidden': 'true'});
  const lanes = node('div', {class: 'cl-bus-rows'});
  const empty = node('p', {class: 'cl-caption'}, 'Waiting for worker telemetry.');
  grid.append(node('span', {}, 'LANE'), ...STAGES.map(([, name]) => node('span', {}, name)));
  well.append(layer, grid, lanes);
  el.append(well, empty);
  const dots = canvas();
  let dotsKey = '';

  function update(model) {
    empty.hidden = model.workers.length > 0;
    clear.hidden = view.state.selectedWorkerLane == null;
    keyed(lanes, model.workers, worker => worker.lane, worker => {
      const row = button('', () => {
        const lane = Number(row.dataset.key);
        view.navigate(() => view.engine.filterWorker(view.state.selectedWorkerLane === lane ? null : lane));
      }, {class: 'cl-lane cl-bus-grid'});
      const title = node('span', {class: 'cl-lane-label'});
      title.append(node('strong'), node('span'));
      row.append(title, ...STAGES.map(() => node('span', {class: 'cl-register', 'aria-hidden': 'true'})));
      return row;
    }, (row, worker) => {
      const stage = STAGES.findIndex(([id]) => id === worker.stage);
      const label = stage < 0 ? (worker.stage === 'idle' ? 'IDLE' : 'Stage unavailable') : STAGES[stage][1];
      row.setAttribute('aria-label', `Lane ${worker.lane} · ${label}${worker.target ? ' · ' + worker.target : ''}`);
      row.setAttribute('aria-pressed', String(view.state.selectedWorkerLane === worker.lane));
      const [title, ...registers] = row.children;
      title.firstElementChild.textContent = `L${String(worker.lane).padStart(2, '0')} ${label}`;
      title.lastElementChild.textContent = worker.target || '';
      for (const [i, register] of registers.entries()) register.dataset.lit = String(i <= stage);
    });
  }

  function paint(colors) {
    const p = surface(layer);
    if (!p) return;
    well.setAttribute('data-drawn', '');
    const {ctx, bounds, width, height, sx, sy} = p;
    const key = [layer.width, layer.height, sx, sy, colors.bg, colors.mint].join('|');
    if (key !== dotsKey) {
      dots.width = layer.width;
      dots.height = layer.height;
      const offscreen = dots.getContext('2d');
      offscreen.setTransform(sx, 0, 0, sy, 0, 0);
      fill({ctx: offscreen, sx, sy}, 0, 0, width, height, colors.bg);
      offscreen.globalAlpha = .22;
      for (let y = 4; y < height; y += 6) {
        for (let x = 4; x < width; x += 6) fill({ctx: offscreen, sx, sy}, x, y, 1, 1, colors.mint);
      }
      dotsKey = key;
    }
    ctx.drawImage(dots, 0, 0, width, height);
    for (const lane of lanes.children) {
      const r = lane.getBoundingClientRect();
      const x = r.left - bounds.left;
      const y = r.top - bounds.top;
      const right = x + r.width;
      const bottom = y + r.height;
      text(p, '╔', x, y + 6, 12, colors.amber, colors.font);
      text(p, '╗', right - 8, y + 6, 12, colors.amber, colors.font);
      text(p, '╚', x, bottom - 6, 12, colors.amber, colors.font);
      text(p, '╝', right - 8, bottom - 6, 12, colors.amber, colors.font);
      for (let top = y + 14; top < bottom - 9; top += 9) {
        text(p, '║', x, top, 12, colors.amber, colors.font);
        text(p, '║', right - 8, top, 12, colors.amber, colors.font);
      }
      for (let offset = 8; offset < 27 && offset < r.width - 20; offset += 7) {
        text(p, '═', x + offset, y + 6, 12, colors.amber, colors.font);
        text(p, '═', right - 8 - offset, bottom - 6, 12, colors.amber, colors.font);
      }
      for (const register of lane.querySelectorAll('.cl-register')) {
        const bar = register.getBoundingClientRect();
        fill(p, bar.left - bounds.left, bar.top - bounds.top, bar.width, bar.height,
          register.dataset.lit === 'true' ? colors.mint : colors.grid);
      }
    }
  }

  return {el, surface: well, update, paint};
}

function createAstrolabe(view) {
  const [el, head] = panel('Polar Sky Astrolabe');
  const frame = node('span', {class: 'cl-frame'});
  const well = node('div', {class: 'cl-surface cl-sky'});
  const plate = canvas();
  const label = node('label', {class: 'cl-sky-select'}, 'Sky target');
  const picker = node('select');
  const emptyOption = node('option', {value: '', disabled: ''}, 'Select a plotted target');
  const choices = node('optgroup', {label: 'Plotted targets'});
  picker.append(emptyOption, choices);
  label.append(picker);
  well.append(plate);
  head.append(frame);
  el.append(well, label, node('p', {class: 'cl-caption'}, 'Right ascension increases clockwise. Declination runs from the south pole at the center to the north pole at the rim.'));
  let targets = [];
  let points = [];
  let stages = new Map();
  let pulseStart = null;

  function closest(event) {
    const bounds = plate.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    let result;
    let radius = 10;
    for (const point of points) {
      const distance = Math.hypot(point.x - x, point.y - y);
      if (distance < radius) {
        radius = distance;
        result = point.target;
      }
    }
    return result;
  }

  plate.addEventListener('pointermove', event => {
    const target = closest(event);
    well.toggleAttribute('data-point', Boolean(target));
    view.preview(plate, target);
  });
  plate.addEventListener('pointerleave', () => {
    well.removeAttribute('data-point');
    view.preview(plate, null);
  });
  plate.addEventListener('click', event => view.pin(closest(event)));
  picker.addEventListener('change', () => view.pin(targets.find(target => target.slug === picker.value)));

  function update(model) {
    targets = model.visible.filter(target => Number.isFinite(target.ra_deg) && Number.isFinite(target.dec_deg));
    keyed(choices, targets, targetId, () => node('option'), (option, target) => {
      option.value = target.slug;
      option.textContent = targetLabel(target);
    });
    picker.disabled = !targets.length;
    const next = new Map(model.workers.map(worker => [worker.lane, worker.stage]));
    if ([...next].some(([lane, stage]) => stages.has(lane) && stages.get(lane) !== stage)) {
      pulseStart = performance.now();
    }
    stages = next;
    frame.textContent = frameLabel(view.state);
  }

  function paint(colors, current, now) {
    picker.value = targets.some(target => target.slug === view.pinned?.slug) ? view.pinned.slug : '';
    const p = surface(plate);
    if (!p) return false;
    const {ctx, width, height} = p;
    const cx = Math.round(width / 2);
    const cy = Math.round(height / 2);
    const radius = Math.min(cx, cy) - 36;
    if (radius <= 0) return false;
    function polar(deg, distance) {
      const angle = deg * Math.PI / 180;
      return {x: cx + distance * Math.sin(angle), y: cy - distance * Math.cos(angle)};
    }
    function ring(distance, color) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.arc(cx, cy, distance, 0, TAU);
      ctx.stroke();
    }
    fill(p, 0, 0, width, height, colors.bg);
    ctx.lineWidth = 1;
    for (let dec = -45; dec <= 90; dec += 45) ring(radius * (dec + 90) / 180, colors.grid);
    ring(radius + 6, colors.grid);
    for (let ra = 0; ra < 360; ra += 15) {
      const major = ra % 90 === 0;
      const from = polar(ra, major ? 0 : radius - 4);
      const to = polar(ra, radius + (major ? 5 : 0));
      ctx.strokeStyle = colors.grid;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      if (major) {
        const mark = polar(ra, radius + 20);
        text(p, ra === 0 ? '0°/360°' : `${ra}°`, mark.x, mark.y, 10, colors.muted, colors.font, 'center');
      }
    }
    for (let dec = -90; dec <= 90; dec += 45) {
      const mark = polar(48, radius * (dec + 90) / 180);
      text(p, `${dec > 0 ? '+' : ''}${dec}°`, mark.x + 5, mark.y + 8, 9, colors.muted, colors.font);
    }
    points = targets.map(target => ({...polar(target.ra_deg, radius * (target.dec_deg + 90) / 180), target}));
    // Paint the active point last so it remains visible in a crowded field.
    const ordered = points.filter(point => point.target.slug !== current?.slug);
    const selected = points.find(point => point.target.slug === current?.slug);
    if (selected) ordered.push(selected);
    for (const point of ordered) {
      const color = colors[OUTCOMES[outcome(point.target)][1]];
      const size = point === selected ? 7 : 4;
      fill(p, point.x - size / 2, point.y - size / 2, size, size, color);
      if (point === selected) {
        for (const offset of [-1, 1]) {
          fill(p, point.x - 6, point.y + offset * 6, 13, 1, colors.ink);
        }
      }
    }
    text(p, 'SOURCE', 7, height - 12, 10, colors.mint, colors.font);
    text(p, 'SINK', width - 7, height - 12, 10, colors.mint, colors.font, 'right');
    const reduced = view.reducedMotion.matches;
    const progress = pulseStart == null ? 1 : Math.min(1, Math.max(0, (now - pulseStart) / 900));
    if (reduced || progress < 1) {
      const pulse = polar(reduced ? 90 : 270 + 180 * progress, radius + 6);
      fill(p, pulse.x - 2, pulse.y - 2, 5, 5, colors.mint);
    }
    return !reduced && progress < 1;
  }

  return {el, surface: well, update, paint};
}

function createInspector(view) {
  const [el, head] = panel('Stippled Transit Inspector', 'cl-inspector');
  const steps = node('div', {class: 'cl-step', role: 'group', 'aria-label': 'Step through targets'});
  const prev = button('←', () => view.stepTarget(-1), {'aria-label': 'Previous target'});
  const next = button('→', () => view.stepTarget(1), {'aria-label': 'Next target'});
  const well = node('div', {class: 'cl-surface cl-silhouette'});
  const plate = canvas();
  const title = node('h3');
  const caption = node('p', {class: 'cl-caption'});
  const measurements = node('dl');
  const fields = ['Transit depth', 'Event time', 'Coordinates', 'Original tier', 'Disposition', 'Archive'];
  const values = fields.map(field => {
    const dd = node('dd');
    measurements.append(node('dt', {}, field), dd);
    return dd;
  });
  const archive = node('a', {rel: 'noreferrer'}, 'Open source record');
  let lastPaint = '';

  steps.append(prev, next);
  head.append(steps);
  well.append(plate);
  el.append(well, caption, title, measurements);
  el.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      view.stepTarget(event.key === 'ArrowLeft' ? -1 : 1);
    }
  });

  function update(target) {
    const selected = view.model.visible.findIndex(row => row.slug === view.pinned?.slug);
    prev.disabled = selected <= 0;
    next.disabled = selected >= view.model.visible.length - 1;
    title.textContent = target ? targetName(target) : 'Choose a target';
    measurements.hidden = !target;
    if (!target) {
      caption.textContent = '';
      return;
    }
    const depth = Number.isFinite(target.depth_ppm) ? String(target.depth_ppm) : null;
    const err = Number.isFinite(target.depth_err_ppm) ? String(target.depth_err_ppm) : null;
    const depthText = depth == null ? 'Unavailable' : `${depth}${err == null ? '' : ' ± ' + err} ppm`;
    values[0].textContent = depthText;
    values[1].textContent = Number.isFinite(target.event_bjd) ?
      `${target.event_bjd} ${target.time_scale || 'BJD_TDB'}` : 'Unavailable';
    values[2].textContent = Number.isFinite(target.ra_deg) && Number.isFinite(target.dec_deg) ?
      `RA ${target.ra_deg}°, Dec ${target.dec_deg}° · ${target.frame || 'ICRS'} ${target.epoch || 'J2015.5'}` : 'Unavailable';
    values[3].textContent = target.tier || 'Unavailable';
    values[4].textContent = target.disposition || 'Unavailable';
    const archiveUrl = safeUrl(target.source_url);
    if (archiveUrl) {
      archive.href = archiveUrl.href;
      if (archive.parentNode !== values[5]) values[5].replaceChildren(archive);
    } else {
      values[5].textContent = 'Unavailable';
    }
    caption.textContent = target.depth_ppm > 0 ?
      'The silhouette assumes a uniform, undiluted stellar disk. Its radius scales with the square root of the transit depth.' :
      'A positive recorded depth is required to scale the silhouette.';
  }

  function paint(colors, target) {
    const p = surface(plate);
    if (!p) return;
    const {width, height} = p;
    const depth = target?.depth_ppm;
    const art = target ? 'transit' : 'idle';
    const key = [plate.width, plate.height, width, height, art, depth, colors.bg, colors.ink, colors.grid].join('|');
    if (key === lastPaint) return;
    lastPaint = key;
    const cx = width / 2;
    const cy = height / 2;
    const star = Math.min(width, height) * .4;
    const planet = Number.isFinite(depth) && depth > 0 ? Math.sqrt(depth / 1e6) * star : 0;
    fill(p, 0, 0, width, height, colors.bg);
    if (target && !planet) return;
    const body = Math.min(width, height) * .23;
    const spread = target ? star : body * 1.95;
    let seed = 731;
    for (let y = Math.ceil(cy - spread); y < cy + spread; y += 2) {
      for (let x = Math.ceil(cx - spread); x < cx + spread; x += 2) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const dx = x - cx;
        const dy = y - cy;
        const r = Math.hypot(dx, dy);
        const u = (.94 * dx - .34 * dy) / body;
        const v = (.34 * dx + .94 * dy) / (body * .3);
        const ringRadius = Math.hypot(u, v);
        const ring = ringRadius > 1.24 && ringRadius < 1.95 && (r > body || v > 0);
        const density = target ? (r < star && r >= planet ? .55 : 0) :
          (ring ? .64 : r < body ? .72 - .4 * (dx / body + 1) / 2 : 0);
        if (seed / 2 ** 32 < density) fill(p, x, y, 1, 1, colors.ink);
      }
    }
    if (target && planet > 0) {
      const {ctx} = p;
      ctx.strokeStyle = colors.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, planet, 0, TAU);
      ctx.stroke();
    }
  }

  return {el, surface: well, update, paint};
}

function createToolbar(view) {
  const el = node('div', {class: 'cl-toolbar', role: 'group', 'aria-label': 'Observatory playback'});
  const controls = node('div', {class: 'cl-controls'});
  const modeBadge = node('span', {class: 'cl-badge'});
  const play = button('Play', () => view.navigate(() =>
    playing(view.state) ? view.engine.pause() : view.engine.playReplay()));
  const speed = node('div', {class: 'cl-speed', role: 'group', 'aria-label': 'Replay speed'});
  const rates = [1, 5, 20, 60].map(mult => {
    const control = button(`${mult}x`, () => view.navigate(() => view.engine.setSpeed(mult)));
    speed.append(control);
    return [mult, control];
  });
  const goLive = button('Go live', () => view.navigate(() => view.engine.goLive()));
  const run = node('label', {class: 'cl-run'}, 'Run');
  const select = node('select');
  const scrub = node('label', {class: 'cl-scrub'}, 'Frame');
  const slider = node('input', {type: 'range', min: '0', max: '0', step: '1', value: '0'});
  const frame = node('span', {class: 'cl-frame', 'aria-hidden': 'true'});
  const health = node('div', {class: 'cl-health'});
  const healthBadge = node('span', {class: 'cl-badge'});
  const security = node('span');
  let scrubbing = false;
  let pointer = false;

  run.append(select);
  scrub.append(slider, frame);
  health.append(healthBadge, security);
  controls.append(modeBadge, play, speed, goLive, run);
  el.append(controls, scrub, health);

  select.addEventListener('change', () => view.navigate(() => {
    if (view.state.selectedWorkerLane != null) view.engine.filterWorker(null);
    if (select.value === 'v7') view.engine.goLive();
    else view.engine.selectRun(select.value);
  }));

  function begin() {
    if (scrubbing) return;
    scrubbing = true;
    view.navigate(() => view.engine.beginScrub());
  }

  function end() {
    if (!scrubbing) return;
    pointer = false;
    scrubbing = false;
    view.navigate(() => view.engine.endScrub());
  }

  slider.addEventListener('pointerdown', () => {
    pointer = true;
    begin();
  });
  slider.addEventListener('input', () => {
    begin();
    view.engine.scrubTo(Number(slider.value));
  });
  slider.addEventListener('change', () => { if (!pointer) end(); });
  slider.addEventListener('blur', end);
  window.addEventListener('pointerup', end, {signal: view.events.signal});
  window.addEventListener('pointercancel', end, {signal: view.events.signal});
  slider.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      view.navigate(() => view.engine.stepFrame(event.key === 'ArrowLeft' ? -1 : 1));
    }
  });

  function update() {
    const state = view.state;
    const live = isLive(state);
    modeBadge.textContent = live ? 'LIVE' : 'REPLAY';
    modeBadge.dataset.mode = live ? 'live' : 'replay';
    play.textContent = playing(state) ? 'Pause' : 'Play';
    play.disabled = !playing(state) && state.frameCount < 2;
    goLive.disabled = live;
    for (const [mult, control] of rates) {
      control.setAttribute('aria-pressed', String(mult === state.replaySpeed));
    }
    const runs = new Map(list(state.runs).map(entry => [runId(entry), entry]));
    const currentRun = runId(state.activeRun);
    const ids = new Set(['v6', 'pre-v6', 'v7', ...runs.keys()]);
    if (currentRun) ids.add(currentRun);
    keyed(select, [...ids], id => id, () => node('option'), (option, id) => {
      option.value = id;
      option.textContent = id === 'v7' ? 'v7 live' : id;
      if (runs.get(id)?.title) option.title = runs.get(id).title;
      option.disabled = id !== 'v7' && !runs.has(id) && id !== currentRun;
    });
    select.value = currentRun || (live ? 'v7' : '');
    slider.disabled = !state.frameCount;
    slider.max = String(Math.max(0, state.frameCount - 1));
    if (!scrubbing) slider.value = String(Math.max(0, state.frameIndex));
    frame.textContent = frameLabel(state);
    slider.setAttribute('aria-valuetext', frame.textContent);
    updateHealth(healthBadge, security, state);
  }

  return {el, update};
}

function isLive(state) { return state.cursorMode?.toLowerCase() === 'live'; }
function playing(state) { return isLive(state) || state.cursorMode === 'REPLAY'; }

function updateHealth(badge, counters, state) {
  const health = String(state.connState || 'connecting').toLowerCase();
  badge.dataset.health = health;
  badge.textContent = health.toUpperCase();
  badge.setAttribute('aria-label', `Connection health · ${badge.textContent}`);
  const stats = state.stats || {};
  const dropped = Object.entries(stats).reduce((total, [key, count]) =>
    key.startsWith('dropped') && Number.isInteger(count) ? total + count : total, 0);
  counters.textContent = `${stats.accepted ?? 0} verified · ${dropped} dropped`;
  badge.title = state.lastVerifiedUtc ? `Last verified ${state.lastVerifiedUtc}` : '';
}

function createSummary(view, fullUrl) {
  const el = node('div', {class: 'cl-summary'});
  const totals = node('span');
  const environment = node('span');
  const compactHealth = node('div', {class: 'cl-health'});
  const badge = node('span', {class: 'cl-badge'});
  const counters = node('span');
  compactHealth.append(badge, counters);
  el.append(totals, environment);
  if (view.compact) {
    el.append(compactHealth);
    if (fullUrl) el.append(node('a', {href: fullUrl.href}, 'Open observatory'));
  }
  function update(model) {
    const state = view.state;
    const counts = Object.entries(OUTCOMES).flatMap(([key]) =>
      Number.isInteger(state.tierTotals?.[key]) ? [`${key} ${state.tierTotals[key]}`] : []);
    totals.textContent = counts.join(' · ') || `${model.targets.length} recorded targets`;
    const context = [state.host, state.session];
    if (Number.isInteger(state.spocSectors)) context.push(`${state.spocSectors} SPOC sectors`);
    environment.hidden = !context.some(Boolean);
    environment.textContent = context.filter(Boolean).join(' · ');
    if (view.compact) updateHealth(badge, counters, state);
  }
  return {el, update};
}

function createTargetTable(view) {
  const [el, head] = panel('Recorded Targets', 'cl-targets');
  const clear = button('Clear batch filter', () => view.navigate(() => view.engine.selectBatch(null)));
  head.append(clear);
  const wrap = node('div', {class: 'cl-table-wrap'});
  const table = node('table');
  const caption = node('caption');
  const heading = node('tr');
  heading.append(...['Target', 'Disposition', 'Batch', 'Depth (ppm)'].map(column =>
    node('th', {scope: 'col'}, column)));
  const thead = node('thead');
  thead.append(heading);
  const tbody = node('tbody');
  table.append(caption, thead, tbody);
  wrap.append(table);
  const step = node('div', {class: 'cl-step', role: 'group', 'aria-label': 'Target pages'});
  const pageNumber = node('span');
  const prev = button('Previous', () => view.navigate(() => changePage(-1)));
  const next = button('Next', () => view.navigate(() => changePage(1)));
  step.append(prev, pageNumber, next);
  el.append(wrap, step);
  let page = 0;
  let filter;
  const rowTargets = new WeakMap();

  function changePage(delta) {
    page += delta;
    update(view.model);
    // Keep the navigation operable when the activated control reaches an end.
    if (document.activeElement === document.body) (delta < 0 ? next : prev).focus();
  }

  function update(model) {
    const key = [runId(view.state.activeRun), batchId(view.state.activeBatch), view.state.selectedWorkerLane].join('|');
    if (key !== filter) page = 0;
    filter = key;
    const {visible} = model;
    clear.hidden = view.state.activeBatch == null;
    const pages = Math.ceil(visible.length / PAGE_SIZE);
    page = Math.max(0, Math.min(page, pages - 1));
    prev.disabled = page === 0;
    next.disabled = page >= pages - 1;
    pageNumber.textContent = pages ? `Page ${page + 1}/${pages}` : 'Page 0/0';
    const start = page * PAGE_SIZE;
    caption.textContent = visible.length ? `${start + 1}–${Math.min(start + PAGE_SIZE, visible.length)} of ${visible.length} targets` :
      'No targets in this view.';
    keyed(tbody, visible.slice(start, start + PAGE_SIZE), targetId, () => {
      const row = node('tr');
      const targetCell = node('th', {scope: 'row'});
      const pin = button('', () => view.pin(rowTargets.get(row)));
      view.bindPreview(pin, () => rowTargets.get(row));
      targetCell.append(pin);
      row.append(targetCell, node('td'), node('td'), node('td'));
      return row;
    }, (row, target) => {
      rowTargets.set(row, target);
      const [name, disposition, batch, depth] = row.children;
      const control = name.firstElementChild;
      control.textContent = targetName(target);
      control.setAttribute('aria-label', targetLabel(target));
      control.setAttribute('aria-pressed', String(target.slug === view.pinned?.slug));
      disposition.textContent = [target.tier, target.disposition].filter(Boolean).join(' · ') || '—';
      batch.textContent = target.batch || '—';
      depth.textContent = Number.isFinite(target.depth_ppm) ? String(target.depth_ppm) : '—';
    });
  }

  return {el, update};
}

function modelFor(state) {
  const workers = list(state.workers);
  const targets = list(state.targets);
  const columns = new Map(list(state.batches).map(batch => [batch.cycle, {cycle: batch.cycle, targets: []}]));
  for (const target of targets) {
    if (!target.batch) continue;
    if (!columns.has(target.batch)) columns.set(target.batch, {cycle: target.batch, targets: []});
    columns.get(target.batch).targets.push(target);
  }
  const activeBatch = batchId(state.activeBatch);
  const worker = workers.find(entry => entry.lane === state.selectedWorkerLane);
  const visible = targets.filter(target => (!activeBatch || target.batch === activeBatch) &&
    (state.selectedWorkerLane == null || workerTarget(worker, target)));
  return {workers, targets, columns: [...columns.values()], visible};
}

const mounted = new WeakMap();

export function mountLiveDiagrams(root) {
  if (mounted.has(root)) return mounted.get(root);
  const compact = root.dataset.mode === 'compact';
  const historyUrl = root.dataset.historyUrl;
  const fullUrl = safeUrl(root.dataset.fullUrl, document.baseURI);
  const engine = createLiveEngine({historyUrl});
  const events = new AbortController();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const consoleEl = node('div', {class: compact ? 'cl-console cl-console-compact' : 'cl-console'});
  const status = node('p', {class: 'cl-sr-only', 'aria-live': 'polite', 'aria-atomic': 'true'});
  const historyNote = node('p', {class: 'cl-caption'});
  historyNote.hidden = true;
  let pointerPreview = null;
  let pendingLink = compact ? null : readLink();
  let pendingLinkTimer = null;
  let applyingLink = false;
  let historySettled = !historyUrl;
  let autoPromoteCompact = compact;
  let dirty = true;
  let inspectorDirty = true;
  let paintRequest = 0;

  const view = {
    root, compact, engine, events, reducedMotion, state: engine.getState(), requestPaint, pin,
    get model() { return model; },
    get pinned() {
      const slug = targetId(view.state.activeTarget);
      const batch = batchId(view.state.activeBatch);
      return model.targets.find(target => target.slug === slug && target.batch === batch) ||
        model.targets.find(target => target.slug === slug);
    },
    preview(owner, target) {
      if (target) {
        if (pointerPreview?.owner === owner && pointerPreview?.target === target) return;
        pointerPreview = {owner, target};
      } else {
        if (pointerPreview?.owner !== owner) return;
        pointerPreview = null;
      }
      inspectorDirty = true;
      requestPaint();
    },
    bindPreview(el, target) {
      el.addEventListener('pointerenter', () => view.preview(el, target()));
      el.addEventListener('pointerleave', () => {
        if (document.activeElement !== el) view.preview(el, null);
      });
      el.addEventListener('focus', () => view.preview(el, target()));
      el.addEventListener('blur', () => view.preview(el, null));
    },
    navigate(action) {
      cancelAutomaticNavigation();
      action();
      if (compact) return;
      const state = view.state;
      const hash = formatDeepLink({
        run: runId(state.activeRun) || (isLive(state) ? 'v7' : undefined),
        batch: batchId(state.activeBatch),
        target: targetId(state.activeTarget), mode: isLive(state) ? 'live' : 'replay',
      });
      if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
    },
    stepTarget(delta) {
      const {visible} = model;
      const current = visible.findIndex(target => target.slug === view.pinned?.slug);
      pin(visible[current + delta]);
    },
  };
  let model = modelFor(view.state);

  const card = createPunchCard(view, fullUrl);
  const summary = createSummary(view, fullUrl);
  const toolbar = compact ? null : createToolbar(view);
  const bus = compact ? null : createBus(view);
  const sky = compact ? null : createAstrolabe(view);
  const inspector = compact ? null : createInspector(view);
  const table = compact ? null : createTargetTable(view);
  if (compact) {
    consoleEl.append(card.el, summary.el);
  } else {
    const panels = node('div', {class: 'cl-grid-panels'});
    panels.append(sky.el, inspector.el);
    consoleEl.append(toolbar.el, summary.el, historyNote, card.el, panels, bus.el, table.el);
  }
  consoleEl.append(status);
  root.append(consoleEl);

  function pin(target) {
    if (!target) return;
    view.navigate(() => {
      const cycle = batchId(view.state.activeBatch);
      if (!isLive(view.state) && cycle && target.batch && cycle !== target.batch) engine.selectBatch(target.batch);
      engine.selectTarget(target.slug);
    });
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

  function cancelAutomaticNavigation() {
    autoPromoteCompact = false;
    clearPendingLink();
  }

  function armPendingLinkTimeout() {
    pendingLinkTimer ??= window.setTimeout(clearPendingLink, 15_000);
  }

  function applyLink() {
    if (applyingLink || !pendingLink) return;
    const {run, batch, target, mode} = pendingLink;
    const activeRun = runId(view.state.activeRun);
    const requestedRun = run || (mode === 'live' ? 'v7' : activeRun);
    const entry = list(view.state.runs).find(entry => runId(entry) === requestedRun);
    const wantsLive = mode === 'live';
    if (wantsLive) {
      if (!entry?.live) {
        armPendingLinkTimeout();
        return;
      }
    } else if (requestedRun ? !entry : !historySettled) {
      armPendingLinkTimeout();
      return;
    }
    applyingLink = true;
    try {
      if (wantsLive || (entry?.live && !entry?.history)) {
        const live = mode !== 'replay';
        if (engine.selectLiveFrame(requestedRun, {batch, target, live})) {
          clearPendingLink();
        } else {
          armPendingLinkTimeout();
          if (live && !isLive(view.state)) engine.goLive();
        }
        return;
      }
      clearPendingLink();
      if (entry && activeRun !== requestedRun) engine.selectRun(requestedRun);
      if (mode === 'replay' && isLive(view.state)) engine.pause();
      if (batch) engine.selectBatch(batch);
      if (target) engine.selectTarget(target);
      else if (view.state.activeTarget) engine.selectTarget(null);
    } finally {
      applyingLink = false;
    }
  }

  function requestPaint() {
    if (events.signal.aborted) return;
    if (!paintRequest) paintRequest = window.requestAnimationFrame(render);
  }

  function render(now) {
    paintRequest = 0;
    if (dirty) {
      dirty = false;
      card.update(model);
      summary.update(model);
      toolbar?.update();
      bus?.update(model);
      sky?.update(model);
      table?.update(model);
      const state = view.state;
      const message = [isLive(state) ? 'Live' : 'Replay', state.connState.toLowerCase(),
        runId(state.activeRun), view.pinned && `Pinned ${targetName(view.pinned)}`,
        historyNote.hidden ? null : historyNote.textContent].filter(Boolean).join(' · ');
      if (status.textContent !== message) status.textContent = message;
    }
    if (pointerPreview && !pointerPreview.owner.isConnected) pointerPreview = null;
    const current = pointerPreview ? model.targets.find(target =>
      target.slug === pointerPreview.target.slug && target.batch === pointerPreview.target.batch) || view.pinned :
      view.pinned;
    if (inspectorDirty) {
      inspector?.update(current);
      inspectorDirty = false;
    }
    const colors = palette(root);
    card.paint(colors, current);
    bus?.paint(colors);
    inspector?.paint(colors, current);
    if (sky?.paint(colors, current, now)) requestPaint();
  }

  const unsubscribe = engine.subscribe(state => {
    view.state = state;
    model = modelFor(state);
    dirty = inspectorDirty = true;
    if (autoPromoteCompact && state.stats.accepted > 0) {
      autoPromoteCompact = false;
      engine.goLive();
    }
    applyLink();
    requestPaint();
  });

  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(requestPaint) : null;
  for (const part of [card, bus, sky, inspector]) {
    if (part) resize?.observe(part.surface);
  }
  const theme = new MutationObserver(requestPaint);
  for (let el = root; el; el = el.parentElement) {
    theme.observe(el, {attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-color-scheme']});
  }
  window.addEventListener('resize', requestPaint, {signal: events.signal});
  reducedMotion.addEventListener('change', requestPaint, {signal: events.signal});
  if (compact) {
    consoleEl.addEventListener('click', event => {
      if (event.target.closest('a')) cancelAutomaticNavigation();
    }, {signal: events.signal});
  } else {
    window.addEventListener('hashchange', () => {
      clearPendingLink();
      pendingLink = readLink();
      applyLink();
    }, {signal: events.signal});
  }

  function destroy() {
    events.abort();
    clearPendingLink();
    resize?.disconnect();
    theme.disconnect();
    window.cancelAnimationFrame(paintRequest);
    unsubscribe();
    engine.destroy();
    consoleEl.remove();
    mounted.delete(root);
  }

  mounted.set(root, destroy);
  window.addEventListener('pagehide', event => { if (!event.persisted) destroy(); }, {signal: events.signal});
  requestPaint();
  engine.start();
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
  for (const root of document.querySelectorAll('[data-cygnus-live]')) mountLiveDiagrams(root);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoMount, {once: true});
else autoMount();
