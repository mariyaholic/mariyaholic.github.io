import {
  batchLaneKind, deduplicateTargets, targetIdentity, TRIAGE_STAGE_COLUMN, TRIAGE_STAGE_LABEL,
} from './cygnus-live-engine.js';

const TAU = 2 * Math.PI;
const DEG = Math.PI / 180;
const FALLBACK_TARGETS_PER_SEC = 0.025;
const MONO = 'ui-monospace, monospace';
const PALETTE = {
  bg: '#080d12', well: '#101820', grid: '#293e44', muted: '#879ca0',
  amber: '#ffc275', mint: '#86edc6', ink: '#f4eedb', cyan: '#76d7ee',
  t0: '#83999e', t1: '#90c7e1', t2: '#8de9c6', t3: '#ffd181',
  closed: '#e3a29b', inc: '#879ca0', font: MONO,
};

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const unit = value => clamp(value, 0, 1);
const mix = (from, to, amount) => from + (to - from) * amount;
const seconds = dt => Number.isFinite(dt) ? Math.max(0, dt) : 0;
const replayRate = speed => Number.isFinite(speed) ? clamp(speed, 1, 60) : 1;
const utcMillis = utc => typeof utc === 'string' ? Date.parse(utc) : utc;
const spring = (value = 0) => ({ value, velocity: 0 });

function smooth(value) {
  const x = unit(value);
  return x * x * (3 - 2 * x);
}

function wrap(value, period = TAU) {
  const remainder = value % period;
  return remainder < 0 ? remainder + period : remainder;
}

function ease(axis, goal, dt, rate, snap = false) {
  const offset = axis.value - goal;
  const decay = Math.exp(-rate * dt);
  const slope = axis.velocity + rate * offset;
  axis.value = snap || decay === 0 ? goal : goal + (offset + slope * dt) * decay;
  axis.velocity = snap || decay === 0 ? 0 : (axis.velocity - rate * slope * dt) * decay;
  if (Math.abs(axis.value - goal) < 0.0001 && Math.abs(axis.velocity) < 0.001) {
    axis.value = goal;
    axis.velocity = 0;
  }
}

const paletteCache = new WeakMap();

function palette(colors) {
  if (!colors) return PALETTE;
  const cached = paletteCache.get(colors);
  if (cached) return cached;
  const resolved = { ...PALETTE };
  for (const key in PALETTE) resolved[key] = colors[key] || PALETTE[key];
  if (Object.isFrozen(colors)) paletteCache.set(colors, resolved);
  return resolved;
}

function drawable(ctx, width, height) {
  return ctx && Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0;
}

function segment(path, x1, y1, x2, y2) {
  path.moveTo?.(x1, y1);
  path.lineTo?.(x2, y2);
}

function strokeLine(ctx, x1, y1, x2, y2) {
  ctx.beginPath?.();
  segment(ctx, x1, y1, x2, y2);
  ctx.stroke?.();
}

function arc(ctx, x, y, radius, from, to, fill = false) {
  ctx.beginPath?.();
  ctx.arc?.(x, y, radius, from, to);
  if (fill) ctx.fill?.();
  else ctx.stroke?.();
}

function circle(ctx, x, y, radius, fill) { arc(ctx, x, y, Math.max(0, radius), 0, TAU, fill); }

function label(ctx, colors, message, x, y, size, color, align = 'left') {
  ctx.fillStyle = color;
  ctx.font = `${size}px ${colors.font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText?.(message, Math.round(x), Math.round(y));
}

function startPlate(ctx, width, height, colors, transparent = false) {
  ctx.save?.();
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1;
  ctx.setLineDash?.([]);
  if (transparent) ctx.clearRect?.(0, 0, width, height);
  else {
    ctx.fillStyle = colors.bg;
    ctx.fillRect?.(0, 0, width, height);
  }
}

export function createAnimLoop({
  onFrame, reducedMotion, continuous = () => true, win = globalThis.window, doc = globalThis.document,
} = {}) {
  let state = 'STOPPED';
  let started = false;
  let pending = null;
  let previousTime = null;
  let frameCount = 0;
  let lastDt = 0;

  function cancelFrame() {
    if (!pending) return;
    const { id } = pending;
    pending = null;
    win?.cancelAnimationFrame?.(id);
  }

  function requestFrame() {
    if (pending || doc?.hidden || !win?.requestAnimationFrame ||
        (state !== 'RUNNING' && state !== 'REDUCED_STATIC')) return;
    const ticket = {};
    pending = ticket;
    ticket.id = win.requestAnimationFrame(now => {
      if (pending !== ticket) return;
      pending = null;
      if (doc?.hidden) {
        sync();
        return;
      }
      const reduced = state === 'REDUCED_STATIC';
      const validTime = Number.isFinite(now);
      lastDt = !reduced && validTime && previousTime !== null ?
        clamp((now - previousTime) / 1000, 0, 0.05) : 0;
      previousTime = reduced || !validTime ? null : now;
      frameCount++;
      onFrame?.(lastDt, now, reduced);
      if (state === 'RUNNING' && continuous()) requestFrame();
      else previousTime = null;
    });
  }

  function sync() {
    if (state === 'DESTROYED') return;
    let next = 'STOPPED';
    if (started) {
      if (reducedMotion?.matches) next = 'REDUCED_STATIC';
      else next = doc?.hidden ? 'PAUSED_HIDDEN' : 'RUNNING';
    }
    if (state !== next || doc?.hidden) {
      cancelFrame();
      previousTime = null;
      state = next;
    }
    requestFrame();
  }

  const watchMedia = typeof reducedMotion?.addEventListener === 'function';
  doc?.addEventListener?.('visibilitychange', sync);
  if (watchMedia) reducedMotion.addEventListener('change', sync);
  else reducedMotion?.addListener?.(sync);

  return {
    start() {
      if (started || state === 'DESTROYED') return;
      started = true;
      sync();
    },
    stop() {
      if (!started) return;
      started = false;
      sync();
    },
    requestFrame,
    destroy() {
      if (state === 'DESTROYED') return;
      started = false;
      state = 'DESTROYED';
      cancelFrame();
      doc?.removeEventListener?.('visibilitychange', sync);
      if (watchMedia) reducedMotion.removeEventListener?.('change', sync);
      else reducedMotion?.removeListener?.(sync);
    },
    getState: () => ({ state, frameCount, lastDt }),
  };
}

function createOrbit(initialTilt, minTilt, maxTilt, sensitivity) {
  const orbit = {
    yaw: 0, tilt: initialTilt, vx: 0, vy: 0, pointer: null,
    pointerDown(x, y) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      orbit.pointer = { x, y };
      orbit.vx = orbit.vy = 0;
    },
    pointerMove(x, y) {
      if (!orbit.pointer || !Number.isFinite(x) || !Number.isFinite(y)) return;
      const dx = (x - orbit.pointer.x) * sensitivity;
      const dy = (y - orbit.pointer.y) * sensitivity;
      orbit.pointer = { x, y };
      orbit.yaw = wrap(orbit.yaw + dx);
      orbit.tilt = clamp(orbit.tilt + dy, minTilt, maxTilt);
      orbit.vx = clamp(dx * 60, -8, 8);
      orbit.vy = clamp(dy * 60, -8, 8);
    },
    pointerUp() { orbit.pointer = null; },
    step(dt, spin, reduced) {
      if (reduced) {
        orbit.vx = orbit.vy = 0;
        return;
      }
      const decay = Math.exp(-5.5 * dt);
      if (!orbit.pointer) {
        const travel = (1 - decay) / 5.5;
        orbit.yaw = wrap(orbit.yaw + dt * spin + orbit.vx * travel);
        orbit.tilt = clamp(orbit.tilt + orbit.vy * travel, minTilt, maxTilt);
      }
      orbit.vx *= decay;
      orbit.vy *= decay;
    },
  };
  return orbit;
}

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function makeStars(count, seed, glyphs = ['·', '+', '*', '✦']) {
  const random = seededRandom(seed);
  return Array.from({ length: count }, () => ({
    x: random(), y: random(), phase: random() * TAU, speed: 0.6 + random() * 1.4,
    glyph: glyphs[Math.floor(random() * glyphs.length)],
  }));
}

const SKY_STARS = makeStars(112, 1933);
const PLANET_STARS = makeStars(88, 235);
function drawStars(ctx, width, height, colors, stars, time, { cx, cy, radius, drift = 0, dots = false }) {
  ctx.font = `10px ${colors.font}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  for (const star of stars) {
    const x = Math.round(wrap(star.x + drift * star.speed, 1) * width);
    const y = Math.round(star.y * height);
    if ((x - cx) ** 2 + (y - cy) ** 2 < radius ** 2) continue;
    ctx.globalAlpha = 0.15 + 0.35 * (0.5 + 0.5 * Math.sin(star.phase + time * star.speed));
    ctx.fillStyle = dots ? colors.ink : star.glyph === '✦' ? colors.mint : colors.muted;
    if (dots) ctx.fillRect?.(x, y, 1, 1);
    else ctx.fillText?.(star.glyph, x, y);
  }
  ctx.globalAlpha = 1;
}

function targetKey(target) {
  if (target == null || typeof target !== 'object') return target;
  const id = target.slug ?? target.id ?? target.tic;
  return id == null ? target : `${target.batch ?? ''}/${id}`;
}

function matchesTarget(target, selection) {
  if (selection == null) return false;
  if (typeof selection === 'object' && selection.batch == null && selection.slug != null) {
    return target.slug === selection.slug;
  }
  return targetKey(target) === targetKey(selection) || target.slug === selection || target.tic === selection;
}

function targetColor(target, colors) {
  const outcome = String(target.disposition ?? target.outcome ?? '');
  if (/^(?:closed|reject)(?:$|[ _-])/i.test(outcome)) return colors.closed;
  if (/^incomplete(?:$|[ _-])/i.test(outcome)) return colors.inc;
  const tier = /^T[0-3]$/i.test(outcome) ? outcome : target.tier;
  const key = String(tier).toLowerCase();
  return /^t[0-3]$/.test(key) ? colors[key] : colors.inc;
}

const SKY_PITCH = 0.98;

function polarPoint(cx, cy, angle, radius) {
  return { x: cx + radius * Math.sin(angle), y: cy - radius * Math.cos(angle) };
}

function skyProjector(cx, cy, radius, blend, yaw, pitch) {
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);
  return (ra, dec, target) => {
    const bearing = ra + yaw;
    const sine = Math.sin(bearing);
    const cosine = Math.cos(bearing);
    const cosDec = Math.cos(dec);
    const worldX = cosDec * sine;
    const worldY = -cosDec * cosine;
    const worldZ = Math.sin(dec);
    const globeY = worldY * cosPitch - worldZ * sinPitch;
    const globeDepth = worldY * sinPitch + worldZ * cosPitch;
    const flatRadius = (dec + Math.PI / 2) / Math.PI;
    const depth = mix(1, globeDepth, blend);
    return {
      x: cx + radius * mix(flatRadius * sine, worldX, blend),
      y: cy + radius * mix(-flatRadius * cosine, globeY, blend),
      depth, visible: depth >= -1e-10, target,
    };
  };
}

function traceSkyWire(path, points, back) {
  let penDown = false;
  let from = points[0];
  for (let i = 1; i < points.length; i++) {
    const next = points[i];
    let to = next;
    const fromDrawn = from.visible !== back;
    const toDrawn = to.visible !== back;
    if (fromDrawn !== toDrawn) {
      const t = unit(from.depth / (from.depth - to.depth));
      const horizon = { x: mix(from.x, to.x, t), y: mix(from.y, to.y, t) };
      if (toDrawn) from = horizon;
      else to = horizon;
    }
    if (fromDrawn || toDrawn) {
      if (!penDown) path.moveTo?.(from.x, from.y);
      path.lineTo?.(to.x, to.y);
    }
    penDown = toDrawn;
    from = next;
  }
}

const RA_WIRES = Array.from({ length: 12 }, (_, i) =>
  Array.from({ length: 49 }, (_, j) => [i * 30 * DEG, (-90 + j * 180 / 48) * DEG]));
const DEC_WIRES = [-60, -30, 0, 30, 60].map(dec =>
  Array.from({ length: 73 }, (_, i) => [i * TAU / 72, dec * DEG]));
const ECLIPTIC_WIRE = Array.from({ length: 73 }, (_, i) => {
  const angle = i * TAU / 72;
  const obliquity = 23.4 * DEG;
  return [Math.atan2(Math.sin(angle) * Math.cos(obliquity), Math.cos(angle)),
    Math.asin(Math.sin(angle) * Math.sin(obliquity))];
});

const SKY_WIRES = [
  ...RA_WIRES.map(points => [points, 'grid']),
  ...DEC_WIRES.map((points, i) => [points, i === 2 ? 'muted' : 'grid']),
  [ECLIPTIC_WIRE, 'amber'],
];
const EMPTY_DASH = [];
const BACK_DASH = [2, 4];

function wirePaths(project) {
  const wires = SKY_WIRES.map(([points, color]) => [points.map(([ra, dec]) => project(ra, dec)), color]);
  return [true, false].flatMap(back => wires.map(([points, color]) => {
    const path = typeof Path2D === 'function' ? new Path2D() : null;
    if (path) traceSkyWire(path, points, back);
    return { points: path ? null : points, color: back ? 'muted' : color, back, path };
  }));
}

function paintSkyWire(ctx, points, back, path) {
  ctx.globalAlpha = back ? 0.32 : 0.83;
  ctx.setLineDash?.(back ? BACK_DASH : EMPTY_DASH);
  if (path) ctx.stroke(path);
  else {
    ctx.beginPath?.();
    traceSkyWire(ctx, points, back);
    ctx.stroke?.();
  }
}

function skyGrid(ctx, colors, wires, cx, cy, radius, angle, dialYaw) {
  for (const { points, color, back, path } of wires) {
    ctx.strokeStyle = colors[color];
    paintSkyWire(ctx, points, back, path);
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash?.([]);
  ctx.strokeStyle = colors.muted;
  circle(ctx, cx, cy, radius);
  ctx.strokeStyle = colors.grid;
  circle(ctx, cx, cy, radius + 7);
  for (let degree = 0; degree < 360; degree += 15) {
    const major = degree % 90 === 0;
    const bearing = degree * DEG + dialYaw;
    const start = polarPoint(cx, cy, bearing, radius + 2);
    const end = polarPoint(cx, cy, bearing, radius + (major ? 9 : 6));
    ctx.strokeStyle = major ? colors.amber : colors.muted;
    strokeLine(ctx, start.x, start.y, end.x, end.y);
    if (major) {
      const tick = polarPoint(cx, cy, bearing, radius + 19);
      label(ctx, colors, degree === 0 ? '0°/360°' : `${degree}°`, tick.x, tick.y, 10, colors.muted, 'center');
    }
  }
  if (radius > 65) {
    const ra = polarPoint(cx, cy, angle, radius + 11);
    ctx.fillStyle = colors.mint;
    circle(ctx, ra.x, ra.y, 1.5, true);
  }
}

function radialGradient(ctx, slot, x, y, inner, outer, style, stops) {
  let gradients = radialGradients.get(ctx);
  if (!gradients) radialGradients.set(ctx, gradients = new Map());
  const cached = gradients.get(slot);
  if (cached && cached.x === x && cached.y === y && cached.inner === inner &&
      cached.outer === outer && cached.style === style) return cached.gradient;
  const gradient = ctx.createRadialGradient?.(x, y, inner, x, y, outer);
  if (gradient?.addColorStop) {
    for (const [at, color] of stops(style)) gradient.addColorStop(at, color);
  }
  gradients.set(slot, { x, y, inner, outer, style, gradient });
  return gradient;
}

const radialGradients = new WeakMap();
const sweepStops = color => [[0, 'transparent'], [0.35, color], [1, color]];
const coronaStops = color => [[0, `${color}55`], [0.38, `${color}1d`], [1, `${color}00`]];

function skySweep(ctx, colors, cx, cy, radius, bearing) {
  const angle = bearing - Math.PI / 2;
  const tail = 0.78;
  ctx.fillStyle = radialGradient(ctx, 'sweep', cx, cy, 0, radius, colors.mint, sweepStops) ?? colors.mint;
  for (let band = 0; band < 16; band++) {
    ctx.globalAlpha = 0.19 * ((band + 1) / 16) ** 2;
    ctx.beginPath?.();
    ctx.moveTo?.(cx, cy);
    ctx.arc?.(cx, cy, radius, angle - tail * (1 - band / 16), angle - tail * (1 - (band + 1) / 16));
    ctx.closePath?.();
    ctx.fill?.();
  }
  const end = polarPoint(cx, cy, bearing, radius);
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = colors.mint;
  strokeLine(ctx, cx, cy, end.x, end.y);
  ctx.globalAlpha = 1;
}

function skyConduit(ctx, colors, width, height, cx, cy, radius, progress, burst) {
  const track = radius + 13;
  const source = Math.PI - 0.2;
  const sink = 0.2;
  ctx.strokeStyle = colors.grid;
  arc(ctx, cx, cy, track, sink, source);
  if (progress > 0) {
    ctx.strokeStyle = colors.mint;
    ctx.lineWidth = 2;
    arc(ctx, cx, cy, track, mix(source, sink, progress), source);
    ctx.lineWidth = 1;
  }
  if (burst > 0) {
    ctx.globalAlpha = Math.min(1, burst * 3);
    for (let i = 0; i < 7; i++) {
      const pulse = unit((1 - burst) * 1.7 - i * 0.055);
      const p = polarPoint(cx, cy, mix(source, sink, pulse) + Math.PI / 2, track);
      label(ctx, colors, '◆', p.x, p.y, 10, i % 2 ? colors.mint : colors.ink, 'center');
    }
  }
  ctx.globalAlpha = 1;
  label(ctx, colors, 'SOURCE', 7, height - 10, 9, colors.mint);
  label(ctx, colors, 'SINK', width - 7, height - 10, 9, colors.mint, 'right');
}

function skyReticle(ctx, colors, point, width, cx, cy, time, strength, showTag = true) {
  ctx.globalAlpha = 0.75 * strength;
  ctx.strokeStyle = colors.mint;
  ctx.setLineDash?.([3, 4]);
  strokeLine(ctx, cx, cy, point.x, point.y);
  ctx.setLineDash?.([]);
  const expansion = wrap(time * 0.85, 1);
  ctx.globalAlpha = (1 - expansion) * 0.68 * strength;
  circle(ctx, point.x, point.y, 12 + expansion * 13);
  ctx.globalAlpha = strength;
  const angle = time * 0.65;
  const span = mix(25, 11, strength);
  ctx.strokeStyle = colors.ink;
  ctx.beginPath?.();
  for (let i = 0; i < 4; i++) {
    const a = angle + i * Math.PI / 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const x = point.x + span * (cos - sin);
    const y = point.y + span * (sin + cos);
    segment(ctx, x - 6 * cos, y - 6 * sin, x, y);
    ctx.lineTo?.(x + 6 * sin, y - 6 * cos);
  }
  ctx.stroke?.();
  if (!showTag) {
    ctx.globalAlpha = 1;
    return;
  }
  const { ra_deg: ra, dec_deg: dec } = point.target;
  const tag = `RA ${wrap(ra, 360).toFixed(1)}° DEC ${dec >= 0 ? '+' : ''}${dec.toFixed(1)}°`;
  const align = point.x > width / 2 ? 'right' : 'left';
  const y = Math.max(10, point.y - 27);
  ctx.font = `10px ${colors.font}`;
  const tagWidth = (ctx.measureText?.(tag)?.width || tag.length * 6) + 6;
  if (tagWidth > width) {
    ctx.globalAlpha = 1;
    return;
  }
  const x = align === 'right' ? clamp(point.x, tagWidth - 3, width - 3) : clamp(point.x, 3, width - tagWidth + 3);
  ctx.fillStyle = colors.well;
  ctx.fillRect?.(align === 'right' ? x - tagWidth + 3 : x - 3, y - 7, tagWidth, 14);
  label(ctx, colors, tag, x, y, 10, colors.ink, align);
  ctx.globalAlpha = 1;
}

const ASTROLABE_MIN_ZOOM = 1;
const ASTROLABE_MAX_ZOOM = 4.5;

export function createAstrolabeFSM() {
  const reticleRaster = createGlyphRaster();
  const orbit = createOrbit(0, -1.35, 1.35, 0.008);
  const blend = spring();
  const lock = spring();
  const zoom = spring(1);
  let mode = 'polar';
  let goalZoom = 1;
  let locked = null;
  let time = 0;
  let sweepTravel = 0;
  let sweepRate = TAU * FALLBACK_TARGETS_PER_SEC;
  let progress = 0;
  let burst = 0;
  let previewKey = null;
  let previewSince = 0;
  let staticMode = false;
  let geometry = null;
  let targets = [];
  let projector, wires, projected, ordered;

  const goal = () => mode === 'globe' ? 1 : 0;
  const pitch = () => (SKY_PITCH + orbit.tilt) * unit(blend.value);
  function getState() {
    let state = mode === 'globe' ? 'GLOBE_3D' : 'POLAR_SWEEP';
    if (orbit.pointer) state = 'DRAGGING';
    else if (blend.value !== goal()) state = 'TRANSITIONING';
    else if (locked != null) state = 'LOCKED_ON';
    return { state, viewMode: mode, yaw: orbit.yaw, pitch: pitch(), vx: orbit.vx, vy: orbit.vy,
      zoom: zoom.value, goalZoom, sweepRad: wrap(sweepTravel), sweepRate, progress };
  }

  function projection() {
    const { cx, cy, baseRadius } = geometry;
    const radius = baseRadius * clamp(zoom.value, ASTROLABE_MIN_ZOOM, ASTROLABE_MAX_ZOOM);
    const tilt = pitch();
    const weight = unit(blend.value);
    if (projector?.cx !== cx || projector.cy !== cy || projector.radius !== radius ||
        projector.weight !== weight || projector.yaw !== orbit.yaw || projector.tilt !== tilt) {
      const project = skyProjector(cx, cy, radius, weight, orbit.yaw, tilt);
      projector = { cx, cy, radius, weight, yaw: orbit.yaw, tilt, project };
      wires = null;
      projected = null;
    }
    return projector.project;
  }

  function projectTargets() {
    const project = projection();
    if (!projected) {
      projected = [];
      for (const target of targets) {
        if (Number.isFinite(target?.ra_deg) && Number.isFinite(target?.dec_deg) && Math.abs(target.dec_deg) <= 90) {
          projected.push(project(target.ra_deg * DEG, target.dec_deg * DEG, target));
        }
      }
      ordered = projected.slice().sort((a, b) => a.depth - b.depth);
    }
    return projected;
  }

  function setViewMode(next) {
    if (next === 'polar' || next === 'globe') mode = next;
  }

  function setZoom(next) {
    if (!Number.isFinite(next)) return;
    goalZoom = clamp(next, ASTROLABE_MIN_ZOOM, ASTROLABE_MAX_ZOOM);
    if (staticMode) {
      zoom.value = goalZoom;
      zoom.velocity = 0;
    }
    projected = null;
  }

  function zoomBy(factor) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    setZoom(goalZoom * factor);
  }

  function resetView() {
    goalZoom = 1;
    orbit.yaw = 0;
    orbit.tilt = 0;
    orbit.vx = 0;
    orbit.vy = 0;
    orbit.pointer = null;
    if (staticMode) {
      zoom.value = 1;
      zoom.velocity = 0;
    }
    projected = null;
  }

  return {
    getState,
    setTelemetry({ targetsPerSec = FALLBACK_TARGETS_PER_SEC, progress: nextProgress = 0,
      replaySpeed = 1, playing = false } = {}) {
      const throughput = Number.isFinite(targetsPerSec) ? Math.max(0, targetsPerSec) : FALLBACK_TARGETS_PER_SEC;
      sweepRate = TAU * throughput * (playing ? replayRate(replaySpeed) : 1);
      progress = Number.isFinite(nextProgress) ? unit(nextProgress) : 0;
    },
    setViewMode,
    toggleViewMode: () => setViewMode(mode === 'polar' ? 'globe' : 'polar'),
    setZoom,
    zoomBy,
    resetView,
    pointerDown(x, y) { orbit.pointerDown(x, y); },
    pointerMove(x, y) {
      orbit.pointerMove(x, y);
      projected = null;
    },
    pointerUp: orbit.pointerUp,
    setLockedTarget(target) {
      if (targetKey(target) !== targetKey(locked) && target != null) {
        lock.value = 0;
        lock.velocity = 0;
      }
      locked = target ?? null;
    },
    triggerStagePulse() { burst = 1; },
    step(dt, reduced = false) {
      dt = seconds(dt);
      staticMode = reduced;
      ease(blend, goal(), dt, 11, reduced);
      ease(lock, locked == null ? 0 : 1, dt, 15, reduced);
      ease(zoom, goalZoom, dt, 14, reduced);
      orbit.step(dt, 0.15 * blend.value, reduced);
      if (reduced) burst = 0;
      else {
        time += dt;
        sweepTravel += sweepRate * dt;
        burst = Math.max(0, burst - dt / 0.85);
      }
    },
    getProjectedPoints() {
      if (!geometry) return [];
      return projectTargets().map(point => ({ ...point }));
    },
    pickTarget(x, y) {
      if (!geometry) return null;
      projectTargets();
      let best = null;
      let distance = 10;
      for (const point of projected) {
        const d = Math.hypot(point.x - x, point.y - y);
        if (d < distance || (best && d === distance && point.depth >= best.depth)) {
          best = point;
          distance = d;
        }
      }
      return best?.target ?? null;
    },
    paint(ctx, width, height, { colors, targets: nextTargets = [], workers: nextWorkers = [],
      selected, hovered, selectedLane, frameLabel, transparent } = {}) {
      if (!drawable(ctx, width, height)) {
        geometry = null;
        projected = null;
        return;
      }
      colors = palette(colors);
      const cx = width / 2;
      const cy = height / 2;
      const baseRadius = Math.min(cx, cy) * 0.79 - 5;
      startPlate(ctx, width, height, colors, transparent);
      if (baseRadius < 8) {
        geometry = null;
        projected = null;
        ctx.restore?.();
        return;
      }
      const scale = clamp(zoom.value, ASTROLABE_MIN_ZOOM, ASTROLABE_MAX_ZOOM);
      const radius = baseRadius * scale;
      if (geometry?.cx !== cx || geometry.cy !== cy || geometry.baseRadius !== baseRadius) geometry = { cx, cy, baseRadius };
      if (targets !== nextTargets || !Object.isFrozen(nextTargets)) {
        targets = Array.isArray(nextTargets) ? nextTargets : [];
        projected = null;
      }
      const project = projection();
      wires ??= wirePaths(project);
      projectTargets();
      const sweep = wrap(sweepTravel);
      const projectedBeam = project(sweep, 0);
      const bearing = Math.atan2(projectedBeam.x - cx, cy - projectedBeam.y);
      drawStars(ctx, width, height, colors, SKY_STARS, time, { cx, cy, radius: radius + 19 });
      skySweep(ctx, colors, cx, cy, radius, bearing);
      skyGrid(ctx, colors, wires, cx, cy, radius, bearing,
        Math.atan2(Math.sin(orbit.yaw), Math.cos(orbit.yaw)) * (1 - unit(blend.value)));
      paintAstrolabeTicks(ctx, colors, reticleRaster, project, cx, cy, radius, unit(blend.value), width, height);
      if (blend.value > 0.05) {
        ctx.strokeStyle = colors.mint;
        paintSkyWire(ctx, RA_WIRES[0].map(([, dec]) => project(sweep, dec)), false);
      }
      const lockPoint = projected.find(point => matchesTarget(point.target, selected ?? locked));
      const hoverPoint = projected.find(point => matchesTarget(point.target, hovered));
      const nextPreview = targetKey(hoverPoint?.target);
      if (nextPreview !== previewKey) {
        previewKey = nextPreview;
        previewSince = time;
      }
      for (const point of ordered) {
        const separation = wrap(sweep - point.target.ra_deg * DEG);
        const offset = separation > TAU - 1e-10 ? 0 : separation;
        const excitation = sweepTravel > 0 && offset <= sweepTravel ? Math.exp(-offset * 3.7) : 0;
        const depthAlpha = point.visible ? 1 : 0.35;
        const color = targetColor(point.target, colors);
        const dotRadius = point === lockPoint || point === hoverPoint ? 4 : 2.8;
        ctx.fillStyle = colors.well;
        ctx.globalAlpha = depthAlpha * 0.85;
        circle(ctx, point.x, point.y, dotRadius + 1.2, true);
        ctx.fillStyle = color;
        ctx.globalAlpha = depthAlpha;
        circle(ctx, point.x, point.y, dotRadius, true);
        if (batchLaneKind(point.target.batch) === 't2_triage') {
          ctx.strokeStyle = colors.cyan;
          circle(ctx, point.x, point.y, dotRadius + 2);
        }
        if (excitation > 0.06) {
          ctx.globalAlpha = excitation * depthAlpha;
          ctx.strokeStyle = color;
          circle(ctx, point.x, point.y, 5.5 + (1 - excitation) * 4.5);
        }
      }
      for (const worker of Array.isArray(nextWorkers) ? nextWorkers : []) {
        if (worker?.stage === 'idle' || !Number.isFinite(worker?.ra_deg) ||
            !Number.isFinite(worker?.dec_deg) || Math.abs(worker.dec_deg) > 90) continue;
        const wp = project(worker.ra_deg * DEG, worker.dec_deg * DEG, worker);
        const selectedWorker = selectedLane === worker.lane;
        const depthAlpha = (wp.visible ? 1 : 0.38) * (selectedLane == null || selectedWorker ? 1 : 0.5);
        const color = selectedWorker ? colors.amber : colors.cyan;
        const pulse = staticMode ? 0.35 : wrap(time * 0.65 + (worker.lane || 0) * 0.31, 1);
        ctx.strokeStyle = color;
        ctx.globalAlpha = (1 - pulse) * 0.78 * depthAlpha;
        circle(ctx, wp.x, wp.y, 5 + pulse * 10);
        ctx.globalAlpha = depthAlpha;
        label(ctx, colors, '◆', wp.x, wp.y, 10, color, 'center');
        const wTag = worker.target ? `L${worker.lane ?? 0} ${worker.target}` : `L${worker.lane ?? 0}`;
        const align = wp.x > width * 0.62 ? 'right' : 'left';
        ctx.font = `9px ${colors.font}`;
        const tagWidth = ctx.measureText?.(wTag)?.width || wTag.length * 5.4;
        const tx = align === 'right' ? clamp(wp.x - 8, tagWidth + 4, width - 4) :
          clamp(wp.x + 8, 4, width - tagWidth - 4);
        ctx.globalAlpha = 0.88 * depthAlpha;
        if (tagWidth < width - 8) label(ctx, colors, wTag, tx, Math.max(9, wp.y - 8), 9, color, align);
      }
      ctx.globalAlpha = 1;
      skyConduit(ctx, colors, width, height, cx, cy, baseRadius, progress, burst);
      if (frameLabel) label(ctx, colors, frameLabel, 7, 10, 9, colors.muted);
      if (lockPoint) {
        const strength = staticMode || !matchesTarget(lockPoint.target, locked) ? 1 : Math.max(0.35, unit(lock.value));
        skyReticle(ctx, colors, lockPoint, width, cx, cy, time, strength, !hoverPoint || hoverPoint === lockPoint);
      }
      if (hoverPoint && hoverPoint !== lockPoint) {
        const strength = staticMode ? 1 : Math.max(0.22, smooth((time - previewSince) / 0.31));
        skyReticle(ctx, colors, hoverPoint, width, cx, cy, time, strength);
      }
      ctx.restore?.();
    },
  };
}

const BAYER = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
];

const BRAILLE = Array.from({ length: 256 }, (_, mask) => String.fromCharCode(0x2800 + mask));
const BRAILLE_DOTS = [1, 8, 2, 16, 4, 32, 64, 128];
const HALF_BLOCKS = { 27: '▀', 228: '▄', 71: '▌', 184: '▐', 255: '█' };
const GLYPH_WIDTH = 6;
const GLYPH_HEIGHT = 8;

function createGlyphRaster() {
  const dx = GLYPH_WIDTH / 2;
  const dy = GLYPH_HEIGHT / 4;
  let stride = 0, rows = 0, left = 0, top = 0;
  let luminance = new Float32Array(0);
  let depth = new Float32Array(0);
  let tints = new Uint8Array(0);
  return {
    reset(x, y, width, height) {
      left = Math.floor(x / GLYPH_WIDTH) * GLYPH_WIDTH;
      top = Math.floor(y / GLYPH_HEIGHT) * GLYPH_HEIGHT;
      const cols = Math.ceil((x + width - left) / GLYPH_WIDTH);
      stride = cols * 2;
      rows = Math.ceil((y + height - top) / GLYPH_HEIGHT) * 4;
      const size = stride * rows;
      if (size > depth.length) {
        depth = new Float32Array(size);
        luminance = new Float32Array(size);
        tints = new Uint8Array(size);
      }
      depth.fill(-Infinity, 0, size);
      luminance.fill(0, 0, size);
    },
    write(x, y, z, light, tint) {
      const col = Math.floor((x - left) / dx);
      const row = Math.floor((y - top) / dy);
      if (col < 0 || col >= stride || row < 0 || row >= rows) return;
      const index = row * stride + col;
      if (z < depth[index] || (z === depth[index] && light <= luminance[index])) return;
      depth[index] = z;
      luminance[index] = light;
      tints[index] = tint;
    },
    sample(shade) {
      for (let row = 0; row < rows; row++) {
        const y = top + (row + 0.5) * dy;
        for (let col = 0; col < stride; col++) shade(left + (col + 0.5) * dx, y);
      }
    },
    paint(ctx, colors, inks, { dither = true, blocks = false } = {}) {
      ctx.font = `9px ${colors.font}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let lastTint = -1;
      for (let row = 0; row < rows; row += 4) {
        for (let col = 0; col < stride; col += 2) {
          let mask = 0, peak = 0, tint = 0;
          for (let dot = 0; dot < BRAILLE_DOTS.length; dot++) {
            const dotRow = row + (dot >> 1);
            const dotCol = col + (dot & 1);
            const index = dotRow * stride + dotCol;
            const light = luminance[index];
            if (light <= (dither ? (BAYER[dotRow & 7][dotCol & 7] + 0.5) / 64 : 0)) continue;
            mask |= BRAILLE_DOTS[dot];
            if (light > peak) {
              peak = light;
              tint = tints[index];
            }
          }
          if (!mask) continue;
          if (tint !== lastTint) {
            ctx.fillStyle = inks[tint];
            lastTint = tint;
          }
          const glyph = (blocks && HALF_BLOCKS[mask]) || BRAILLE[mask];
          ctx.fillText?.(glyph, left + (col + 1) * dx, top + (row + 2) * dy);
        }
      }
    },
  };
}

function paintAstrolabeTicks(ctx, colors, raster, project, cx, cy, radius, blend, width, height) {
  const x0 = Math.max(0, cx - radius - 11);
  const y0 = Math.max(0, cy - radius - 11);
  const x1 = Math.min(width, cx + radius + 11);
  const y1 = Math.min(height, cy + radius + 11);
  if (x1 <= x0 || y1 <= y0) return;
  raster.reset(x0, y0, x1 - x0, y1 - y0);
  for (let tick = 0; tick < 72; tick++) {
    const ra = tick * TAU / 72;
    const { x, y } = polarPoint(cx, cy, ra, radius + 4);
    raster.write(x, y, 2, 0.6, 1);
    if (tick % 6 === 0) {
      const outer = polarPoint(cx, cy, ra, radius + 7);
      raster.write(outer.x, outer.y, 2, 0.8, 1);
    }
    if (blend > 0.05) {
      const point = project(ra, 0);
      raster.write(point.x, point.y, point.depth, point.depth >= 0 ? 0.85 : 0.4, point.depth >= 0 ? 1 : 0);
    }
  }
  const alpha = ctx.globalAlpha;
  ctx.globalAlpha = 0.34;
  raster.paint(ctx, colors, [colors.grid, colors.muted], { dither: false, blocks: true });
  ctx.globalAlpha = alpha;
}

const DEEP_DRIFT_SPEED = 0.003;
const GMST_DEGREES_PER_DAY = 360.98564736629;
const PULSE_DURATION = 1.2;
const BACKDROP_LAYERS = [
  { depth: 0.32, stars: makeStars(132, 851, ['']) },
  { depth: 0.67, stars: makeStars(76, 1676, ['', '·', '·']) },
  { depth: 1, stars: makeStars(38, 2026, ['·', '+', '×']) },
];

function greenwichSiderealTime(utc) {
  // IAU 1982 GMST polynomial with UTC as the display's approximation to UT1.
  const days = (utc - Date.UTC(2000, 0, 1, 12)) / 86400000;
  const t = days / 36525;
  return wrap(280.46061837 + GMST_DEGREES_PER_DAY * days + t * t * (0.000387933 - t / 38710000), 360) * DEG;
}

const GALACTIC_POLE_RA = 192.85948 * DEG;
const GALACTIC_POLE_DEC = 27.12825 * DEG;
const GALACTIC_EQUATOR = Array.from({ length: 145 }, (_, i) => {
  const t = i * TAU / 144;
  return [
    wrap(GALACTIC_POLE_RA + Math.atan2(Math.cos(t), -Math.sin(GALACTIC_POLE_DEC) * Math.sin(t))),
    Math.sin(t) * Math.cos(GALACTIC_POLE_DEC),
  ];
});
const BSC_TINTS = ['#a8c8e1', '#c0cdd8', '#d8d5c9', '#dcbe94', '#d69a80'];

function chartX(ra, width) { return wrap(ra) / TAU * width; }
function chartY(sinDec, height) { return (1 - sinDec) / 2 * height; }

function paintCatalogue(ctx, width, height, gmst, catalogue, colors) {
  const xFor = ra => chartX(ra - gmst, width);
  const yFor = sinDec => chartY(sinDec, height);
  const path = (ra1, sinDec1, ra2, sinDec2) => {
    const x1 = xFor(ra1);
    const x2 = xFor(ra2);
    const y1 = yFor(sinDec1);
    const y2 = yFor(sinDec2);
    const wrapX = Math.abs(x2 - x1) > width / 2 ? Math.sign(x1 - x2) * width : 0;
    segment(ctx, x1, y1, x2 + wrapX, y2);
    if (wrapX) {
      segment(ctx, x1 - wrapX, y1, x2, y2);
    }
  };
  const { stars, milkyway, constellations } = catalogue;
  const radius = Math.max(1.4, Math.sqrt(width * height / (milkyway.length / 4 || 1)) * 0.76);
  for (let i = 0; i < milkyway.length; i += 4) {
    const density = unit((milkyway[i + 3] - 0.50) / 0.5);
    if (density === 0) continue;
    const x = xFor(Math.atan2(-milkyway[i + 2], milkyway[i]));
    const y = yFor(milkyway[i + 1]);
    ctx.fillStyle = density > 0.72 ? colors.amber : density > 0.51 ? colors.cyan : colors.muted;
    ctx.globalAlpha = density ** 2.3 * 0.115;
    circle(ctx, x, y, radius, true);
    if (x < radius || x > width - radius) circle(ctx, x + (x < radius ? width : -width), y, radius, true);
  }
  ctx.strokeStyle = colors.amber;
  ctx.globalAlpha = 0.15;
  ctx.beginPath?.();
  for (let i = 1; i < GALACTIC_EQUATOR.length; i++) path(...GALACTIC_EQUATOR[i - 1], ...GALACTIC_EQUATOR[i]);
  ctx.stroke?.();
  ctx.strokeStyle = colors.mint;
  ctx.globalAlpha = 0.12;
  strokeLine(ctx, 0, height / 2, width, height / 2);
  for (const [name, pairs] of Object.entries(constellations)) {
    ctx.strokeStyle = name === 'Cyg' ? colors.cyan : colors.muted;
    ctx.globalAlpha = name === 'Cyg' ? 0.29 : 0.14;
    ctx.beginPath?.();
    for (const [start, end] of pairs) {
      const a = start * 4, b = end * 4;
      if (!Number.isInteger(start) || !Number.isInteger(end) || Math.min(a, b) < 0 || Math.max(a, b) >= stars.length) continue;
      path(stars[a] * DEG, Math.sin(stars[a + 1] * DEG), stars[b] * DEG, Math.sin(stars[b + 1] * DEG));
    }
    ctx.stroke?.();
  }
  for (let i = stars.length - 4; i >= 0; i -= 4) {
    const light = 1 - Math.exp(-2.8 * Math.sqrt(10 ** (-0.4 * stars[i + 2])));
    const bv = Number.isFinite(stars[i + 3]) ? stars[i + 3] : 0.65;
    ctx.fillStyle = BSC_TINTS[bv < 0 ? 0 : bv < 0.35 ? 1 : bv < 0.8 ? 2 : bv < 1.45 ? 3 : 4];
    ctx.globalAlpha = 0.61 * light;
    const size = 0.65 + 1.45 * light;
    ctx.fillRect?.(xFor(stars[i] * DEG) - size / 2, yFor(Math.sin(stars[i + 1] * DEG)) - size / 2, size, size);
  }
}

function catalogueLayer(ctx, width, height, catalogue, colors) {
  const canvas = ctx.canvas?.ownerDocument?.createElement?.('canvas');
  const atlas = canvas?.getContext?.('2d');
  if (!atlas) return null;
  const scale = Math.min(1.5, Math.abs(ctx.getTransform?.().a) || 1);
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  atlas.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  paintCatalogue(atlas, width, height, 0, catalogue, colors);
  return canvas;
}

function backdropDust(ctx, width, height, colors, time) {
  const spacing = Math.max(4, Math.ceil(Math.max(width, height) / 128));
  const grain = Math.max(1, Math.floor(spacing / 4));
  for (const [index, tint] of [colors.amber, colors.mint].entries()) {
    ctx.fillStyle = tint;
    ctx.globalAlpha = index === 0 ? 0.035 : 0.045;
    for (let col = 0, x = 0; x < width; col++, x += spacing) {
      const phase = x / width * 4.8 + time * 0.065;
      const center = (0.34 + 0.34 * index + 0.15 * Math.sin(phase + index * 2.8)) * height;
      const spread = height * (0.11 + 0.04 * Math.cos(phase));
      const start = Math.max(0, Math.ceil((center - spread) / spacing));
      for (let row = start, y = start * spacing; y < Math.min(height, center + spread); row++, y += spacing) {
        const density = 0.42 * smooth(1 - Math.abs(y - center) / spread);
        if (density * 64 > BAYER[row & 7][col & 7] + 0.5) ctx.fillRect?.(x, y, grain, grain);
      }
    }
  }
}

function backdropStars(ctx, width, height, colors, time, drift) {
  ctx.font = `9px ${colors.font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { depth, stars } of BACKDROP_LAYERS) {
    for (const star of stars) {
      const x = wrap(star.x + drift * depth * star.speed, 1) * width;
      const y = wrap(star.y + drift * depth * 0.23, 1) * height;
      const twinkle = 0.5 + 0.5 * Math.sin(star.phase + time * star.speed * 0.64);
      ctx.globalAlpha = 0.07 + depth * 0.08 + twinkle * 0.13;
      ctx.fillStyle = star.glyph === '+' ? colors.amber : star.glyph === '×' ? colors.mint : colors.ink;
      if (star.glyph) ctx.fillText?.(star.glyph, x, y);
      else ctx.fillRect?.(Math.floor(x), Math.floor(y), 1, 1);
    }
  }
}

function backdropGrid(ctx, width, height, colors, gmstRad) {
  const cx = width / 2;
  const cy = height / 2;
  const project = skyProjector(0, 0, 1.13 * Math.hypot(cx, cy), 1, gmstRad, 0.83);
  const roll = -0.36;
  const cos = Math.cos(roll);
  const sin = Math.sin(roll);
  function trace(wires) {
    ctx.beginPath?.();
    for (const wire of wires) {
      for (const [i, point] of wire.entries()) {
        const { x, y } = project(...point);
        const px = cx + x * cos - y * sin;
        const py = cy + x * sin + y * cos;
        if (i === 0) ctx.moveTo?.(px, py);
        else ctx.lineTo?.(px, py);
      }
    }
    ctx.stroke?.();
  }
  ctx.strokeStyle = colors.mint;
  ctx.globalAlpha = 0.065;
  trace(RA_WIRES);
  ctx.strokeStyle = colors.amber;
  ctx.globalAlpha = 0.075;
  trace(DEC_WIRES);

  ctx.strokeStyle = colors.ink;
  ctx.globalAlpha = 0.085;
  ctx.beginPath?.();
  const inset = 6;
  const degreeStep = width < 400 ? 15 : 5;
  for (let degree = degreeStep; degree < 360; degree += degreeStep) {
    const x = inset + (width - 2 * inset) * degree / 360;
    const length = degree % 30 === 0 ? 7 : 3;
    segment(ctx, x, inset, x, inset + length);
    segment(ctx, x, height - inset, x, height - inset - length);
  }
  for (let degree = -90; degree <= 90; degree += height < 400 ? 15 : 5) {
    const y = cy - (height - 2 * inset) * degree / 180;
    const length = degree % 30 === 0 ? 7 : 3;
    segment(ctx, inset, y, inset + length, y);
    segment(ctx, width - inset, y, width - inset - length, y);
  }
  ctx.stroke?.();
}

function backdropPulses(ctx, width, height, colors, pulses) {
  const cx = width / 2;
  const cy = height / 2;
  const scale = Math.hypot(cx, cy);
  const gain = 1 / Math.sqrt(pulses.length);
  ctx.strokeStyle = colors.mint;
  for (const { kind, age } of pulses) {
    const progress = unit(age / PULSE_DURATION);
    const radius = scale * mix(0.025, 1.12, 1 - (1 - progress) ** 1.7);
    const batch = kind === 'batch';
    const alpha = gain * (batch ? 0.3 : 0.18) * smooth(progress / 0.1) * (1 - progress) ** 2;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = batch ? 1.5 : 1;
    circle(ctx, cx, cy, radius);
    ctx.globalAlpha = alpha * 0.44;
    ctx.lineWidth = 1;
    circle(ctx, cx, cy, radius * 0.86);
  }
}

export function createBackdropFSM() {
  let motion = 'DEEP_DRIFT';
  let speedGoal = DEEP_DRIFT_SPEED;
  let driftSpeed = DEEP_DRIFT_SPEED;
  let time = 0;
  let drift = 0;
  let utcMs = null;
  let anchorGmst = 0;
  let gmstRad = 0;
  let clockRate = 0;
  let clockElapsed = 0;
  let staticMode = false;
  let pulses = [];
  let catalogue = null;
  let layer = null;
  let layerKey = '';

  function getState() {
    const pulse = pulses.at(-1);
    const state = staticMode ? 'STATIC_REDUCED' : pulse ? 'SIGNAL_PULSE' : motion;
    return { state, driftSpeed, gmstRad, pulseKind: pulse?.kind ?? null, pulseElapsed: pulse?.age ?? 0 };
  }

  return {
    getState,
    setCatalogue(next) {
      const stars = next?.stars;
      const milkyway = next?.milkyway ?? [];
      catalogue = stars?.length && stars.length % 4 === 0 && milkyway.length % 4 === 0
        ? { stars, milkyway, constellations: next.constellations ?? {} }
        : null;
      layer = null;
      layerKey = '';
    },
    setMotion({ speed = 1, playing = false, live = false, utc } = {}) {
      const replay = playing && !live;
      const rate = replayRate(speed);
      motion = replay ? 'WARP_REPLAY' : 'DEEP_DRIFT';
      speedGoal = DEEP_DRIFT_SPEED * (replay ? 1.6 + 1.15 * Math.log2(rate) : 1);
      clockRate = playing ? (replay ? rate : 1) : 0;
      const nextUtc = utcMillis(utc);
      if (Number.isFinite(nextUtc) && (nextUtc !== utcMs || !playing)) {
        utcMs = nextUtc;
        clockElapsed = 0;
        gmstRad = anchorGmst = greenwichSiderealTime(utcMs);
      } else if (utc === null) {
        utcMs = null;
        clockElapsed = 0;
        gmstRad = anchorGmst = 0;
      }
    },
    triggerPulse(kind) {
      if (staticMode || (kind !== 'frame' && kind !== 'batch')) return;
      const latest = pulses.at(-1);
      if (latest?.age === 0) {
        if (kind === 'batch') latest.kind = kind;
      } else {
        pulses.push({ kind, age: 0 });
      }
    },
    step(dt, reduced = false) {
      staticMode = reduced;
      if (reduced) {
        time = drift = driftSpeed = 0;
        clockElapsed = 0;
        gmstRad = anchorGmst;
        pulses = [];
        return;
      }
      dt = seconds(dt);
      time += dt;
      if (utcMs !== null && clockRate) {
        clockElapsed += clockRate * dt;
        gmstRad = greenwichSiderealTime(utcMs + clockElapsed * 1000);
      }
      const adjustment = -Math.expm1(-3 * dt);
      drift += speedGoal * dt + (driftSpeed - speedGoal) * adjustment / 3;
      driftSpeed = mix(driftSpeed, speedGoal, adjustment);
      for (const pulse of pulses) pulse.age += dt;
      if (pulses[0]?.age >= PULSE_DURATION - 1e-9) {
        pulses = pulses.filter(pulse => pulse.age < PULSE_DURATION - 1e-9);
      }
    },
    paint(ctx, width, height, { colors } = {}) {
      if (!drawable(ctx, width, height)) return;
      colors = palette(colors);
      startPlate(ctx, width, height, colors);
      try {
        if (width < 24 || height < 24) return;
        if (catalogue) {
          const key = [width, height, ctx.getTransform?.().a, colors.amber, colors.cyan, colors.muted, colors.mint].join('/');
          if (layerKey !== key) {
            layerKey = key;
            layer = catalogueLayer(ctx, width, height, catalogue, colors);
          }
          const offset = chartX(gmstRad, width);
          if (layer && ctx.drawImage) {
            ctx.drawImage(layer, offset ? -offset : 0, 0, width, height);
            if (offset > 0) ctx.drawImage(layer, width - offset, 0, width, height);
          } else paintCatalogue(ctx, width, height, gmstRad, catalogue, colors);
        } else {
          backdropDust(ctx, width, height, colors, time);
          backdropStars(ctx, width, height, colors, time, drift);
        }
        backdropGrid(ctx, width, height, colors, gmstRad);
        if (pulses.length) backdropPulses(ctx, width, height, colors, pulses);
      } finally {
        ctx.restore?.();
      }
    },
  };
}

const ASCII_RAMP = ' .,:;-~=+*#%@';
const RENDER_MODES = ['hybrid', 'ascii', 'stipple'];
const RING_TILT = 23.5 * DEG;
const RING_RADIUS = 2.04;
const LIGHT = [-0.56, -0.49, 0.67];
const lightLength = Math.hypot(...LIGHT);
const [lightX, lightY, lightZ] = LIGHT.map(value => value / lightLength);

const hostOnly = (state, status) => Object.freeze({
  state, status, showCompanion: false, showOrbit: false, opacity: 0, orbitOpacity: 0,
  label: `${status} · no companion modeled`,
});
const modeledCompanion = grade => Object.freeze({
  showCompanion: true, showOrbit: true, outlineOnly: false, dashedOrbit: false, ...grade,
});
const CLOSED_COMPANION = hostOnly('rejected', 'Closed');
const INCOMPLETE_COMPANION = hostOnly('rejected', 'Incomplete');
const NULL_COMPANION = hostOnly('null', 'T0 null');
const UNGRADED_COMPANION = hostOnly('none', 'Evidence unavailable');
const COMPANION_GRADES = {
  T1: modeledCompanion({ state: 'potential', opacity: 0.36, orbitOpacity: 0.20, outlineOnly: true,
    dashedOrbit: true, label: 'Potential companion' }),
  T2: modeledCompanion({ state: 'indicative', opacity: 0.68, orbitOpacity: 0.36,
    dashedOrbit: true, label: 'Indicative companion' }),
  T3: modeledCompanion({ state: 'strong', opacity: 0.88, orbitOpacity: 0.55, label: 'Strong candidate (T3)' }),
  T4: modeledCompanion({ state: 'certain', opacity: 1, orbitOpacity: 0.70, label: 'Certain companion' }),
};

export function companionCertaintyFor(target) {
  const tier = String(target?.tier ?? '').trim().toUpperCase();
  const disposition = String(target?.disposition ?? '').trim();
  if (tier === 'CLOSED' || /^(?:closed|reject|false|fp)/i.test(disposition)) return CLOSED_COMPANION;
  if (tier === 'INCOMPLETE' || /^incomplete/i.test(disposition)) return INCOMPLETE_COMPANION;
  if (tier === 'T0' || /^(?:null|no[ _-]detection)\b/i.test(disposition)) return NULL_COMPANION;
  if (/^(?:confirm|establish|verified|cp)/i.test(disposition)) return COMPANION_GRADES.T4;
  return Object.hasOwn(COMPANION_GRADES, tier) ? COMPANION_GRADES[tier] : UNGRADED_COMPANION;
}

export function paintModeledCompanion(ctx, x, y, radius, certainty, { fill, rim, lightAngle }) {
  ctx.save?.();
  ctx.globalAlpha *= certainty.outlineOnly ? 0.42 : certainty.opacity;
  if (!certainty.outlineOnly) {
    ctx.fillStyle = fill;
    circle(ctx, x, y, radius, true);
  }
  ctx.strokeStyle = rim;
  ctx.lineWidth = certainty.outlineOnly ? 1.25 : 1;
  ctx.setLineDash?.(certainty.dashedOrbit ? [2, 2] : []);
  ctx.beginPath?.();
  const [start, end] = certainty.dashedOrbit ? [0, TAU] : [lightAngle - 0.82, lightAngle + 0.82];
  ctx.arc?.(x, y, radius, start, end);
  ctx.stroke?.();
  ctx.restore?.();
}

const STAR_MODELS = [
  { spectralClass: 'A/F', coreColor: '#d8ebff', midColor: '#a7cfff', limbColor: '#7eb8ff', coronaColor: '#7eb8ff',
    radius: [1.08, 1.16], limb: [0.55, 0.68], corona: 0.87, grain: 0.13, spotCount: [0, 0] },
  { spectralClass: 'G', coreColor: '#fff2cc', midColor: '#ffd887', limbColor: '#f2b955', coronaColor: '#f2b955',
    radius: [0.99, 1.07], limb: [0.69, 0.83], corona: 0.72, grain: 0.17, spotCount: [0, 2],
    spotRadius: 0.085, spotDarkness: 0.28 },
  { spectralClass: 'K', coreColor: '#ffd49b', midColor: '#f7a05b', limbColor: '#e27b3a', coronaColor: '#e27b3a',
    radius: [0.88, 0.98], limb: [0.84, 0.98], corona: 0.56, grain: 0.22, spotCount: [1, 3],
    spotRadius: 0.14, spotDarkness: 0.51 },
  { spectralClass: 'M', coreColor: '#ffaf86', midColor: '#ed694e', limbColor: '#c9412d', coronaColor: '#c9412d',
    radius: [0.76, 0.87], limb: [0.99, 1.15], corona: 0.42, grain: 0.26, spotCount: [2, 4],
    spotRadius: 0.18, spotDarkness: 0.70 },
];

// Apparent magnitude biases the palette for this visual model. Temperature can guide it when supplied.
export function deriveStarProfile(target) {
  const identity = String(target?.tic ?? target?.slug ?? target?.name ?? 'host');
  let seed = 2166136261;
  for (let i = 0; i < identity.length; i++) seed = Math.imul(seed ^ identity.charCodeAt(i), 16777619);
  const random = seededRandom(seed);
  const choice = random();
  const temperature = [target?.teff_k, target?.teff, target?.effective_temperature]
    .find(value => Number.isFinite(value) && value > 0);
  let index;
  if (temperature !== undefined) {
    index = [6400, 5200, 3900].filter(boundary => temperature < boundary).length;
  } else if (Number.isFinite(target?.tmag)) {
    const magnitude = target.tmag + mix(-0.8, 0.8, choice);
    index = [8.5, 10.5, 12.5].filter(boundary => magnitude >= boundary).length;
  } else {
    index = Math.floor(choice * STAR_MODELS.length);
  }
  const { spectralClass, coreColor, midColor, limbColor, coronaColor, radius, limb, corona, grain,
    spotCount, spotRadius, spotDarkness } = STAR_MODELS[index];
  const radiusScale = mix(...radius, random());
  const limbPower = mix(...limb, random());
  const coronaIntensity = corona * mix(0.86, 1.14, random());
  const granulation = { frequency: mix(22, 36, random()), contrast: grain * mix(0.86, 1.14, random()) };
  const rotationSpeed = mix(0.13, 0.24, random());
  const count = Math.floor(mix(spotCount[0], spotCount[1] + 1, random()));
  const firstLongitude = mix(-0.62, 0.62, random());
  const spots = Array.from({ length: count }, (_, i) => ({
    lat: mix(-0.68, 0.68, random()),
    lon: wrap(firstLongitude + i * 2.4 + mix(-0.2, 0.2, random()) + Math.PI) - Math.PI,
    radius: spotRadius * mix(0.78, 1.22, random()),
    darkness: spotDarkness * mix(0.83, 1.17, random()),
  }));
  return { spectralClass, radiusScale, coreColor, midColor, limbColor, coronaColor, limbPower,
    coronaIntensity, granulation, spots, rotationSpeed };
}

const STAR_TINT_COUNT = 17;
function stellarInkRamp({ coreColor, midColor, limbColor }) {
  const rgb = hex => [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16));
  const [limb, mid, core] = [limbColor, midColor, coreColor].map(rgb);
  return Array.from({ length: STAR_TINT_COUNT }, (_, index) => {
    const light = 2 * index / (STAR_TINT_COUNT - 1);
    if (light === 0) return limbColor;
    if (light === 1) return midColor;
    if (light === 2) return coreColor;
    const channels = light < 1 ? limb.map((value, i) => mix(value, mid[i], light)) :
      mid.map((value, i) => mix(value, core[i], light - 1));
    return `rgb(${channels.map(Math.round).join(', ')})`;
  });
}

const STELLAR_INKS = new Map(STAR_MODELS.map(model => [model.spectralClass, stellarInkRamp(model)]));
const STELLAR_EDGE_LIGHT = 0.23;
const STELLAR_LIMB_RANGE = 0.69;

function stellarTint(light) {
  return Math.round(unit((light - 0.42) / 0.49) * (STAR_TINT_COUNT - 1));
}

function ringOrientation(yaw, tilt) {
  const inclination = clamp(tilt, -1.2, 1.2);
  const roll = -0.22 + 0.15 * Math.sin(yaw);
  const sinRoll = Math.sin(roll);
  const cosRoll = Math.cos(roll);
  const sinTilt = Math.sin(inclination);
  const cosTilt = Math.cos(inclination);
  const nx = -sinRoll * cosTilt;
  const ny = cosRoll * cosTilt;
  const nz = sinTilt;
  return { nx, ny, nz, sinRoll, cosRoll, sinTilt, cosTilt };
}

function ringedPlanet(yaw, { nx, ny, nz, sinRoll, cosRoll, sinTilt, cosTilt }) {
  return (x, y) => {
    const skyDistance = x * x + y * y;
    const sphereZ = skyDistance <= 1 ? Math.sqrt(1 - skyDistance) : -Infinity;
    // Parallel camera rays point down the z axis. Larger z values are closer.
    if (Math.abs(nz) > 0.012) {
      const ringZ = -(nx * x + ny * y) / nz;
      const ringDistance = skyDistance + ringZ * ringZ;
      if (ringZ > sphereZ && ringDistance >= 1.22 ** 2 && ringDistance <= RING_RADIUS ** 2 &&
          (ringDistance < 1.61 ** 2 || ringDistance > 1.71 ** 2)) {
        const r = Math.sqrt(ringDistance);
        const lightProjection = x * lightX + y * lightY + ringZ * lightZ;
        const inShadow = lightProjection < 0 && ringDistance - lightProjection ** 2 < 1;
        const litFace = Math.abs(nx * lightX + ny * lightY + nz * lightZ);
        const texture = 0.73 + 0.11 * Math.sin(r * 69) + 0.07 * Math.sin(r * 180);
        const edge = r < 1.25 || r > 2.01 ? 0.13 : 0;
        return -(inShadow ? 0.08 * texture : unit((0.4 + 0.45 * litFace) * texture + edge));
      }
    }
    if (skyDistance > 1) return 0;
    const lambert = Math.max(0, x * lightX + y * lightY + sphereZ * lightZ);
    const latitude = Math.asin(clamp(nx * x + ny * y + nz * sphereZ, -1, 1));
    const longitude = Math.atan2(cosRoll * x + sinRoll * y,
      -sinRoll * sinTilt * x + cosRoll * sinTilt * y - cosTilt * sphereZ) + yaw;
    const bands = 0.81 + 0.13 * Math.sin(latitude * 7 + longitude * 2) +
      0.06 * Math.sin(latitude * 31 - longitude * 3);
    const fresnel = (1 - sphereZ) ** 3;
    const luminance = unit(0.09 + lambert * bands + 0.47 * fresnel);
    return fresnel > 0.34 && lambert < 0.46 ? 2 + luminance : luminance;
  };
}

function limbIntensity(mu) {
  const edge = 1 - mu;
  return 1 - 0.35 * edge - 0.25 * edge * edge;
}

function hostStar(star, yaw, tilt, time) {
  const cosTilt = Math.cos(tilt);
  const sinTilt = Math.sin(tilt);
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const { frequency, contrast } = star.granulation;
  const shimmer = time * 0.85;
  const spots = star.spots.map(({ lat, lon, radius, darkness }) => ({
    x: Math.cos(lat) * Math.sin(lon), y: Math.sin(lat), z: Math.cos(lat) * Math.cos(lon),
    edge: Math.cos(radius), core: Math.cos(radius * 0.52), darkness,
  }));
  return (x, y) => {
    const r2 = x * x + y * y;
    if (r2 > 1) return 0;
    const mu = Math.sqrt(1 - r2);
    const axisY = y * cosTilt + mu * sinTilt;
    const tiltedZ = mu * cosTilt - y * sinTilt;
    const axisX = x * cosYaw + tiltedZ * sinYaw;
    const axisZ = tiltedZ * cosYaw - x * sinYaw;
    const grain = 0.60 * Math.sin(frequency * (axisX + 0.8 * axisY + 0.35 * axisZ) + shimmer) *
      Math.cos(frequency * (axisZ - 0.6 * axisX + 0.9 * axisY) - shimmer * 0.73) +
      0.40 * Math.sin(frequency * (0.43 * axisX - 0.71 * axisY + 0.79 * axisZ) - shimmer * 0.42);
    let light = (STELLAR_EDGE_LIGHT + STELLAR_LIMB_RANGE * mu ** star.limbPower) * (1 + contrast * grain);
    for (const spot of spots) {
      const projection = axisX * spot.x + axisY * spot.y + axisZ * spot.z;
      light *= 1 - spot.darkness * smooth((projection - spot.edge) / (spot.core - spot.edge));
    }
    return unit(light);
  };
}

function paintShader(ctx, colors, cx, cy, radius, extent, sample, mode, stellarInks) {
  const reach = radius * extent;
  const transform = ctx.getTransform?.();
  const sx = Math.abs(transform?.a) || 1;
  const sy = Math.abs(transform?.d) || 1;
  const snapX = x => Math.round(x * sx) / sx;
  const snapY = y => Math.round(y * sy) / sy;
  const alpha = ctx.globalAlpha;
  let activeColor;

  function shadeWith(color) {
    if (activeColor === color) return;
    activeColor = color;
    ctx.fillStyle = color;
  }

  function scan(cell, visit) {
    const left = Math.floor((cx - reach) / cell);
    const right = Math.ceil((cx + reach) / cell);
    const top = Math.floor((cy - reach) / cell);
    const bottom = Math.ceil((cy + reach) / cell);
    for (let row = top; row < bottom; row++) {
      const y = (cell * (row + 0.5) - cy) / radius;
      for (let col = left; col < right; col++) {
        const x = (cell * (col + 0.5) - cx) / radius;
        const shade = sample(x, y);
        if (shade !== 0) visit(shade, col, row);
      }
    }
  }

  if (mode !== 'ascii') {
    const cell = Math.max(2, Math.ceil(2 * reach / 230));
    scan(cell, (shade, col, row) => {
      const light = shade > 2 ? shade - 2 : Math.abs(shade);
      if (light * 64 <= BAYER[row & 7][col & 7] + 0.5) return;
      const color = stellarInks ? stellarInks[stellarTint(light)] : mode === 'stipple' || light > 0.69 ? colors.ink :
        shade > 2 ? colors.cyan : shade < 0 ? colors.muted : colors.amber;
      shadeWith(color);
      const left = snapX(col * cell);
      const top = snapY(row * cell);
      ctx.fillRect?.(left, top, snapX((col + 1) * cell) - left, snapY((row + 1) * cell) - top);
    });
  }

  if (mode !== 'stipple' && !stellarInks) {
    const overlay = mode === 'hybrid';
    const cell = Math.max(overlay ? 7 : 6, Math.ceil(2 * reach / 168));
    ctx.font = `${cell + 2}px ${colors.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = overlay ? alpha * 0.72 : alpha;
    scan(cell, (shade, col, row) => {
      const light = shade > 2 ? shade - 2 : Math.abs(shade);
      if (overlay && (shade < 0 || (shade <= 2 && (light < 0.18 || light > 0.57)))) return;
      const glyph = ASCII_RAMP[Math.round(light * (ASCII_RAMP.length - 1))];
      if (glyph === ' ') return;
      const color = shade > 2 ? colors.cyan : light > 0.70 ? colors.ink :
        shade < 0 ? colors.muted : light > 0.15 ? colors.amber : colors.grid;
      shadeWith(color);
      ctx.fillText?.(glyph, snapX((col + 0.5) * cell), snapY((row + 0.5) * cell));
    });
    ctx.globalAlpha = alpha;
  }
}

function paintIdlePlanet(ctx, width, height, colors, mode, yaw, tilt) {
  const cx = width / 2;
  const cy = height * 0.49;
  const radius = Math.min(width * 0.218, height * 0.35);
  const orientation = ringOrientation(yaw, tilt);
  paintShader(ctx, colors, cx, cy, radius, RING_RADIUS, ringedPlanet(yaw, orientation), mode);
  if (mode === 'hybrid' && width >= 210 && height >= 135) {
    const { sinRoll, cosRoll, sinTilt } = orientation;
    const angle = yaw + 0.52;
    const along = Math.cos(angle);
    const across = Math.sin(angle) * sinTilt;
    const x = cx + radius * 1.45 * (cosRoll * along - sinRoll * across);
    const y = cy + radius * 1.45 * (sinRoll * along + cosRoll * across);
    ctx.strokeStyle = colors.muted;
    ctx.setLineDash?.([3, 5]);
    strokeLine(ctx, cx, cy, x, y);
    ctx.setLineDash?.([]);
    ctx.fillStyle = colors.mint;
    circle(ctx, x, y, 2, true);
    label(ctx, colors, 'INCL 23.5°', 8, 12, 9, colors.muted);
    label(ctx, colors, `PHASE ${String(Math.floor(wrap(yaw) / DEG)).padStart(3, '0')}°`,
      width - 8, 12, 9, colors.mint, 'right');
    label(ctx, colors, 'RING ALBEDO', width - 8, height - 12, 9, colors.muted, 'right');
  }
}

const TRANSIT_IMPACT = 0.24;
const TRANSIT_DURATION = 5.6;
const MORPH_DURATION = 0.45;
const PHASE_LABEL = {
  TRANSIT_INGRESS: 'INGRESS', TRANSIT_MID: 'MID-TRANSIT',
  TRANSIT_EGRESS: 'EGRESS', TRANSIT_OUT: 'BASELINE',
};

function transitGeometry(target) {
  const certainty = companionCertaintyFor(target);
  const ppm = target?.depth_ppm;
  const measured = certainty.showCompanion && Number.isFinite(ppm) && ppm > 0;
  const depth = measured ? unit(ppm / 1e6) : 0;
  const ratio = measured ? clamp(Math.sqrt(depth), 0.04, 0.55) : 0.12;
  const outer = Math.sqrt((1 + ratio) ** 2 - TRANSIT_IMPACT ** 2);
  const inner = Math.sqrt((1 - ratio) ** 2 - TRANSIT_IMPACT ** 2);
  const extent = outer + 0.62;
  const ingress = (1 - outer / extent) / 2;
  const mid = (1 - inner / extent) / 2;
  return { certainty, ppm, measured, depth, ratio, extent, ingress, mid };
}

function transitState(phase, { certainty, ingress, mid }) {
  if (!certainty.showCompanion || phase < ingress || phase >= 1 - ingress) return 'TRANSIT_OUT';
  if (phase < mid) return 'TRANSIT_INGRESS';
  if (phase <= 1 - mid) return 'TRANSIT_MID';
  return 'TRANSIT_EGRESS';
}

const CHORD_INTENSITY = limbIntensity(Math.sqrt(1 - TRANSIT_IMPACT ** 2));
function transitFlux(phase, geometry) {
  const { depth, ratio, extent, ingress, mid } = geometry;
  if (depth === 0 || phase <= ingress || phase >= 1 - ingress) return 1;
  const x = (phase * 2 - 1) * extent;
  const separation2 = x * x + TRANSIT_IMPACT ** 2;
  const mu = Math.sqrt(Math.max(0, 1 - separation2));
  const intensity = limbIntensity(mu) / CHORD_INTENSITY;
  let coverage = 1;
  if (phase < mid || phase > 1 - mid) {
    // The overlap is the sum of two circular segments, in stellar-radius units.
    const s = Math.sqrt(separation2);
    const starAngle = Math.acos(clamp((separation2 + 1 - ratio ** 2) / (2 * s), -1, 1));
    const planetAngle = Math.acos(clamp((separation2 + ratio ** 2 - 1) / (2 * s * ratio), -1, 1));
    const segment = angle => angle - Math.sin(angle) * Math.cos(angle);
    coverage = unit((segment(starAngle) + ratio ** 2 * segment(planetAngle)) / (Math.PI * ratio ** 2));
  }
  return 1 - depth * coverage * intensity;
}

function paintLightCurve(ctx, width, height, top, colors, geometry, phase, raster, mode) {
  const alpha = ctx.globalAlpha;
  ctx.fillStyle = colors.well;
  ctx.fillRect?.(0, top, width, height - top);
  ctx.strokeStyle = colors.grid;
  strokeLine(ctx, 0, top, width, top);
  if (width < 100 || height - top < 30) return;
  const left = width < 230 ? 10 : 43;
  const right = width - 10;
  const baseline = top + Math.min(28, (height - top) * 0.43);
  const floor = height - 8;
  if (!geometry.certainty.showCompanion) {
    ctx.strokeStyle = colors.muted;
    strokeLine(ctx, left, baseline, right, baseline);
    label(ctx, colors, 'FLAT BASELINE', 8, top + 9, 9, colors.muted);
    if (left > 10) label(ctx, colors, '1.000', 7, baseline, 9, colors.muted);
    return;
  }
  const fullScale = Math.max(0.0015, geometry.depth * 1.25 + 0.001);
  const fluxY = value => baseline + (floor - baseline) * unit((1 - value) / fullScale);
  const phaseX = value => mix(left, right, value);

  ctx.strokeStyle = colors.grid;
  ctx.setLineDash?.([2, 3]);
  strokeLine(ctx, left, baseline, right, baseline);
  strokeLine(ctx, left, floor, right, floor);
  for (let i = 0; i <= 8; i++) strokeLine(ctx, phaseX(i / 8), baseline, phaseX(i / 8), floor);
  ctx.setLineDash?.([]);

  ctx.beginPath?.();
  ctx.moveTo?.(left, baseline);
  for (let i = 1; i <= 100; i++) {
    const p = i / 100;
    ctx.lineTo?.(phaseX(p), fluxY(transitFlux(p, geometry)));
  }
  ctx.strokeStyle = colors.muted;
  ctx.stroke?.();

  ctx.beginPath?.();
  const tail = Math.max(0, phase - 0.23);
  ctx.moveTo?.(phaseX(tail), fluxY(transitFlux(tail, geometry)));
  for (let i = 1; i <= 24; i++) {
    const p = mix(tail, phase, i / 24);
    ctx.lineTo?.(phaseX(p), fluxY(transitFlux(p, geometry)));
  }
  ctx.strokeStyle = colors.mint;
  ctx.lineWidth = 1.6;
  ctx.stroke?.();
  ctx.lineWidth = 1;
  if (mode !== 'stipple') {
    raster.reset(left, baseline - 2, right - left + 3, floor - baseline + 5);
    const samples = Math.ceil((right - left) * 2);
    let previousY = baseline;
    for (let i = 0; i <= samples; i++) {
      const p = i / samples;
      const x = phaseX(p);
      const y = fluxY(transitFlux(p, geometry));
      const active = p >= tail && p <= phase;
      for (let t = Math.min(previousY, y); t < Math.max(previousY, y); t += 1) {
        raster.write(x, t, 1, 0.8, Number(active));
      }
      raster.write(x, y, 1, 1, Number(active));
      previousY = y;
    }
    ctx.globalAlpha = alpha * (mode === 'ascii' ? 0.78 : 0.4);
    raster.paint(ctx, colors, [colors.muted, colors.mint], { dither: false });
  }
  const cursorX = phaseX(phase);
  const cursorY = fluxY(transitFlux(phase, geometry));
  ctx.globalAlpha = alpha * 0.55;
  strokeLine(ctx, cursorX, baseline - 4, cursorX, floor + 1);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colors.ink;
  circle(ctx, cursorX, cursorY, 2.6, true);

  const badge = PHASE_LABEL[transitState(phase, geometry)];
  const ppmText = geometry.measured ?
    (Number.isInteger(geometry.ppm) ? String(geometry.ppm) :
      (geometry.ppm >= 100 ? String(Math.round(geometry.ppm)) : String(Number(geometry.ppm.toFixed(1))))) : null;
  const depth = ppmText != null ? `${ppmText} ppm` : 'DEPTH UNAVAILABLE';
  const readout = width >= 280 && geometry.measured ? `TESS DEPTH ${depth}` : depth;
  label(ctx, colors, readout, 8, top + 9, 9, colors.ink);
  const combinedWidth = ctx.measureText ? ctx.measureText(readout).width + ctx.measureText(badge).width :
    (readout.length + badge.length) * 5.4;
  if (combinedWidth + 24 <= width) label(ctx, colors, badge, width - 8, top + 9, 9, colors.mint, 'right');
  if (left > 10) label(ctx, colors, '1.000', 7, baseline, 9, colors.muted);
}

function transitDiskRadius(width, upper, star) {
  return Math.min(upper * 0.42, width * 0.255) * star.radiusScale;
}

function paintStellarCorona(ctx, cx, cy, radius, star) {
  const reach = radius * (1.10 + 0.34 * star.coronaIntensity);
  const gradient = radialGradient(ctx, 'corona', cx, cy, radius, reach, star.coronaColor, coronaStops);
  if (!gradient) return;
  const alpha = ctx.globalAlpha;
  ctx.globalAlpha = alpha * star.coronaIntensity;
  ctx.fillStyle = gradient;
  circle(ctx, cx, cy, reach, true);
  ctx.globalAlpha = alpha;
}

function paintTransitStar(ctx, width, height, colors, mode, { geometry, star, phase, yaw, tilt }, time, raster) {
  const upper = height * 0.68;
  const cx = width / 2;
  const cy = upper * 0.49;
  const radius = transitDiskRadius(width, upper, star);
  const stellarSurface = hostStar(star, yaw, tilt, time);
  const stellarInks = STELLAR_INKS.get(star.spectralClass);
  ctx.save?.();
  if (ctx.beginPath && ctx.rect && ctx.clip) {
    ctx.beginPath();
    ctx.rect(0, 0, width, upper);
    ctx.clip();
  }
  paintStellarCorona(ctx, cx, cy, radius, star);
  if (mode !== 'ascii') paintShader(ctx, colors, cx, cy, radius, 1, stellarSurface, mode, stellarInks);
  if (mode !== 'stipple') {
    const reach = radius * 1.08;
    const alpha = ctx.globalAlpha;
    raster.reset(0, cy - reach, width, reach * 2);
    raster.sample((x, y) => {
      const light = stellarSurface((x - cx) / radius, (y - cy) / radius);
      if (light > 0) raster.write(x, y, 1, light, stellarTint(light));
    });
    ctx.globalAlpha = alpha * (mode === 'hybrid' ? 0.62 : 1);
    raster.paint(ctx, colors, stellarInks, { blocks: true });
    ctx.globalAlpha = alpha;
  }
  if (geometry) {
    const { certainty, extent, measured, ratio } = geometry;
    const orbitY = cy + radius * TRANSIT_IMPACT;
    const search = certainty.state === 'null';
    if (certainty.showOrbit || search) {
      const chord = Math.min(radius * extent, width / 2 - 3);
      const alpha = ctx.globalAlpha;
      ctx.globalAlpha *= search ? 0.18 : certainty.orbitOpacity;
      ctx.strokeStyle = colors.muted;
      ctx.setLineDash?.(search || certainty.dashedOrbit || !measured ? [3, 5] : []);
      strokeLine(ctx, cx - chord, orbitY, cx + chord, orbitY);
      ctx.setLineDash?.([]);
      ctx.globalAlpha = alpha;
      if (!measured && width >= 140) {
        label(ctx, colors, search ? 'SEARCH CHORD' : 'ILLUSTRATIVE CHORD', cx, upper - 8, 9, colors.muted, 'center');
      }
    }
    if (measured) {
      const orbitX = cx + radius * (phase * 2 - 1) * extent;
      paintModeledCompanion(ctx, orbitX, orbitY, radius * ratio, certainty,
        { fill: colors.bg, rim: colors.cyan, lightAngle: -Math.PI * 0.75 });
    }
  }
  ctx.restore?.();
  if (geometry) paintLightCurve(ctx, width, height, upper, colors, geometry, phase, raster, mode);
}

export function createTransitFSM() {
  const orbit = createOrbit(RING_TILT, -1.2, 1.2, 0.009);
  const glyphRaster = createGlyphRaster();
  let renderMode = 'hybrid';
  let target = null;
  let geometry = null;
  let star = null;
  let previous = null;
  let phase = 0;
  let morph = 1;
  let time = 0;

  function setRenderMode(next) {
    if (RENDER_MODES.includes(next)) renderMode = next;
  }

  return {
    getState() {
      const state = !target ? 'IDLE_RINGED_ORBIT' : morph < 1 ? 'TARGET_MORPH' : transitState(phase, geometry);
      return { state, renderMode, phase, morph, yaw: orbit.yaw, tilt: orbit.tilt, star,
        certainty: geometry?.certainty ?? null, fluxNorm: geometry ? transitFlux(phase, geometry) : 1 };
    },
    setRenderMode,
    cycleRenderMode: () => setRenderMode(RENDER_MODES[(RENDER_MODES.indexOf(renderMode) + 1) % RENDER_MODES.length]),
    pointerDown: orbit.pointerDown,
    pointerMove: orbit.pointerMove,
    pointerUp: orbit.pointerUp,
    setTarget(next) {
      next ??= null;
      const changed = targetKey(next) !== targetKey(target);
      const nextGeometry = next ? transitGeometry(next) : null;
      if (!nextGeometry?.certainty.showCompanion) {
        previous = null;
        morph = 1;
      } else if (changed) {
        previous = { star, yaw: orbit.yaw, tilt: orbit.tilt };
        morph = 0;
      }
      target = next;
      geometry = nextGeometry;
      star = next ? deriveStarProfile(next) : null;
      if (!changed) return;
      phase = geometry?.ingress ?? 0;
    },
    step(dt, reduced = false) {
      dt = seconds(dt);
      orbit.step(dt, star?.rotationSpeed ?? 0.42, reduced);
      if (reduced) {
        morph = 1;
        phase = target ? 0.5 : 0;
        previous = null;
        return;
      }
      time += dt;
      if (!target) return;
      const remaining = (1 - morph) * MORPH_DURATION;
      if (dt + 1e-10 >= remaining) {
        morph = 1;
        previous = null;
        if (dt > remaining) phase = wrap(phase + (dt - remaining) / TRANSIT_DURATION, 1);
      } else {
        morph += dt / MORPH_DURATION;
      }
    },
    paint(ctx, width, height, { colors, target: preview, transparent } = {}) {
      if (!drawable(ctx, width, height)) return;
      colors = palette(colors);
      startPlate(ctx, width, height, colors, transparent);
      if (width < 16 || height < 16) {
        ctx.restore?.();
        return;
      }
      const shown = geometry ?? (preview ? transitGeometry(preview) : null);
      const shownStar = star ?? (preview ? deriveStarProfile(preview) : null);
      const starScene = shown && !previous;
      const plotHeight = starScene ? height * 0.68 : height;
      drawStars(ctx, width, plotHeight, colors, PLANET_STARS, time, {
        cx: width / 2, cy: plotHeight * 0.49,
        radius: starScene ? transitDiskRadius(width, plotHeight, shownStar) : Math.min(width * 0.218, height * 0.35),
        drift: time * -0.0015 - Math.sin(orbit.yaw) * 0.009, dots: renderMode === 'stipple',
      });
      function scene(data, alpha) {
        if (alpha <= 0) return;
        ctx.globalAlpha = alpha;
        if (data.star) paintTransitStar(ctx, width, height, colors, renderMode, data, time, glyphRaster);
        else paintIdlePlanet(ctx, width, height, colors, renderMode, data.yaw, data.tilt);
      }
      const fade = smooth(morph);
      if (previous) scene(previous, 1 - fade);
      scene({ geometry: shown, star: shownStar, phase: geometry ? phase : 0.5, yaw: orbit.yaw, tilt: orbit.tilt }, fade);
      ctx.restore?.();
    },
  };
}

const STAGES = ['fetch', 'screen', 'null', 't2_vet', 'deliver'];
const TIER_KEYS = ['T0', 'T1', 'T2', 'T3', 'closed', 'incomplete'];
const BUS_BURST = 0.7;
const DOT_SPACING = 7;

function pipelineMetrics({ tierTotals, batches, processed, goal } = {}) {
  const batchTotals = TIER_KEYS.map(() => 0);
  const count = (counts, key) => Number.isFinite(counts?.[key]) ? Math.max(0, counts[key]) : 0;
  let timedTargets = 0;
  let elapsed = 0;
  for (const batch of Array.isArray(batches) ? batches : []) {
    let targets = 0;
    for (const [index, key] of TIER_KEYS.entries()) {
      const value = count(batch?.counts, key);
      batchTotals[index] += value;
      targets += value;
    }
    // The history exporter uses zero for unavailable batch durations.
    if (Number.isFinite(batch?.elapsed_s) && batch.elapsed_s > 0) {
      timedTargets += targets;
      elapsed += batch.elapsed_s;
    }
  }
  const hasTierTotals = tierTotals && TIER_KEYS.some(key => Object.hasOwn(tierTotals, key));
  const totals = hasTierTotals ? TIER_KEYS.map(key => count(tierTotals, key)) : batchTotals;
  const [t0, t1, t2, t3, closed, incomplete] = totals;
  const candidates = t1 + t2 + t3;
  const complete = t0 + candidates + closed;
  const observed = complete + incomplete;
  const rate = elapsed > 0 ? timedTargets / elapsed : NaN;
  const targetsPerSec = Number.isFinite(rate) && rate >= 0 ? rate : FALLBACK_TARGETS_PER_SEC;
  if (observed === 0) return { stageLoads: [0, 0, 0, 0, 0], targetsPerSec };
  const done = Number.isFinite(processed) ? processed : complete;
  const fetch = goal > 0 ? clamp(done / goal, 0.15, 1) : 1;
  const screen = (observed - incomplete) / observed;
  return { stageLoads: [fetch, screen, complete / observed, candidates / observed, screen], targetsPerSec };
}

function busStage(worker) {
  return Object.hasOwn(TRIAGE_STAGE_COLUMN, worker.stage)
    ? TRIAGE_STAGE_COLUMN[worker.stage] : STAGES.indexOf(worker.stage);
}

function triageWorker(worker) {
  return (worker.stage !== 'deliver' && Object.hasOwn(TRIAGE_STAGE_COLUMN, worker.stage)) ||
    worker.lane_kind === 't2_triage' || batchLaneKind(worker.cycle ?? worker.batch) === 't2_triage';
}

function drawDotGrid(ctx, width, height, color) {
  ctx.fillStyle = color;
  for (let y = 4; y < height; y += DOT_SPACING) {
    for (let x = 4; x < width; x += DOT_SPACING) ctx.fillRect?.(x, y, 1, 1);
  }
}

function makeDotGrid(ctx, width, height, color) {
  if (typeof ctx.drawImage !== 'function') return null;
  const transform = ctx.getTransform?.();
  const sx = Math.abs(transform?.a) || 1;
  const sy = Math.abs(transform?.d) || 1;
  const w = Math.ceil(width * sx);
  const h = Math.ceil(height * sy);
  if (w * h > 4_000_000) return null;
  const doc = ctx.canvas?.ownerDocument;
  const canvas = doc?.createElement?.('canvas') ??
    (typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : null);
  if (!canvas) return null;
  canvas.width = w;
  canvas.height = h;
  const grid = canvas.getContext?.('2d');
  if (!grid) return null;
  grid.setTransform?.(sx, 0, 0, sy, 0, 0);
  drawDotGrid(grid, width, height, color);
  return canvas;
}

function busBackground(ctx, width, height, colors, grid) {
  ctx.globalAlpha = 0.17;
  if (grid) ctx.drawImage(grid, 0, 0, width, height);
  else drawDotGrid(ctx, width, height, colors.mint);
  ctx.globalAlpha = 1;
}

function standbyBus(ctx, width, height, colors, stageLoads, phase) {
  const start = width * 0.14;
  const span = width * 0.82;
  const pitch = span / STAGES.length;
  const baseline = height * 0.84;
  const scale = height * 0.46;
  for (const [stage, load] of stageLoads.entries()) {
    const x = start + pitch * (stage + 0.5);
    ctx.globalAlpha = 0.36;
    ctx.strokeStyle = colors.grid;
    strokeLine(ctx, x, height * 0.32, x, height * 0.91);
    const barWidth = Math.min(14, pitch * 0.42);
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = colors.amber;
    ctx.fillRect?.(x - barWidth / 2, baseline - load * scale, barWidth, load * scale);
  }

  function traceY(p) {
    const position = clamp(p * STAGES.length - 0.5, 0, STAGES.length - 1);
    const stage = Math.min(Math.floor(position), STAGES.length - 2);
    const load = mix(stageLoads[stage], stageLoads[stage + 1], smooth(position - stage));
    return baseline - scale * load;
  }

  function trace(from, to, segments) {
    ctx.beginPath?.();
    ctx.moveTo?.(start + span * from, traceY(from));
    for (let i = 1; i <= segments; i++) {
      const p = mix(from, to, i / segments);
      ctx.lineTo?.(start + span * p, traceY(p));
    }
    ctx.stroke?.();
  }
  ctx.strokeStyle = colors.mint;
  ctx.globalAlpha = 0.55;
  trace(0, 1, 80);
  ctx.globalAlpha = 0.94;
  if (phase > 0) trace(Math.max(0, phase - 0.12), phase, 12);
  ctx.fillStyle = colors.mint;
  circle(ctx, start + span * phase, traceY(phase), 2.2, true);
  ctx.globalAlpha = 1;
}

function bounds(rect) {
  const x = rect?.x ?? rect?.left;
  const y = rect?.y ?? rect?.top;
  const width = rect?.width ?? rect?.right - x;
  const height = rect?.height ?? rect?.bottom - y;
  if ([x, y, width, height].every(Number.isFinite) && width > 0 && height > 0) return { x, y, width, height };
  return null;
}

function laneGeometry(lanesRects, worker, index, width, height, count) {
  const entry = Array.isArray(lanesRects)
    ? lanesRects.find(lane => lane?.lane === worker.lane) ?? lanesRects[index]
    : lanesRects instanceof Map ? lanesRects.get(worker.lane) : lanesRects?.[worker.lane];
  const spacing = height / count;
  const rect = bounds(entry?.rect ?? entry) ?? {
    x: 4, y: index * spacing + 2, width: Math.max(1, width - 8), height: Math.max(1, spacing - 4),
  };
  const registerStart = rect.x + rect.width * 0.20;
  const registerPitch = rect.width * 0.78 / STAGES.length;
  const registers = STAGES.map((_, stage) => bounds((entry?.registers ?? entry?.registerRects)?.[stage]) ?? {
    x: registerStart + (stage + 0.15) * registerPitch, y: rect.y + rect.height * 0.62,
    width: registerPitch * 0.7, height: Math.max(1, rect.height * 0.18),
  });
  return { rect, registers };
}

function laneBox(ctx, colors, rect, selected) {
  const { x, y, width, height } = rect;
  if (width < 26 || height < 15) return;
  const size = 11;
  ctx.font = `${size}px ${colors.font}`;
  const advance = Math.max(1, ctx.measureText?.('═')?.width || 7);
  const columns = Math.max(0, Math.floor(width / advance) - 2);
  const bar = '═'.repeat(columns);
  const right = x + (columns + 1) * advance;
  const color = selected ? colors.ink : colors.amber;
  label(ctx, colors, `╔${bar}╗`, x, y + 5, size, color);
  label(ctx, colors, `╚${bar}╝`, x, y + height - 5, size, color);
  for (let offset = 14; offset < height - 7; offset += 9) {
    label(ctx, colors, '║', x, y + offset, size, color);
    label(ctx, colors, '║', right, y + offset, size, color);
  }
}

function paintBusLane(ctx, colors, layout, worker, selectedLane, burst, phase, stageProgress, drawBadge) {
  const { rect, registers } = layout;
  const selected = selectedLane != null && selectedLane === worker.lane;
  const emphasis = selectedLane == null || selected ? 1 : 0.56;
  const lastStage = busStage(worker);
  const triage = triageWorker(worker);
  const traceColor = triage ? colors.cyan : colors.mint;
  const markerColor = triage ? colors.t3 : colors.amber;
  const regTop = registers[0]?.y ?? (rect.y + rect.height * 0.5);
  const conduitY = regTop - rect.y > 11 ? regTop - 5 : rect.y + rect.height * 0.49;

  ctx.globalAlpha = emphasis * (selected ? 0.85 : 0.38);
  laneBox(ctx, colors, rect, selected);
  for (const [stage, register] of registers.entries()) {
    const { x, y, width, height } = register;
    const active = stage <= lastStage;
    const current = stage === lastStage;
    ctx.globalAlpha = emphasis * (active ? 0.34 : 0.45);
    ctx.fillStyle = active ? traceColor : colors.grid;
    ctx.fillRect?.(x, y, width, height);
    if (!active) continue;
    ctx.globalAlpha = emphasis * 0.88;
    ctx.fillStyle = traceColor;
    ctx.fillRect?.(x, y, width * (stage < lastStage ? 1 : stageProgress), height);
    if (current) {
      ctx.globalAlpha = emphasis * 0.92;
      ctx.fillStyle = markerColor;
      ctx.fillRect?.(x, y + height + 1, width, 1.5);
    }
  }

  if (lastStage >= 0) {
    const start = registers[0].x;
    const end = registers[lastStage].x + registers[lastStage].width;
    ctx.globalAlpha = emphasis * (selected ? 0.92 : 0.52);
    ctx.lineWidth = selected ? 2 : 1;
    ctx.strokeStyle = traceColor;
    strokeLine(ctx, start, conduitY, end, conduitY);
    ctx.lineWidth = 1;
    const packets = lastStage >= 2 ? 3 : 1;
    for (let i = 0; i < packets; i++) {
      const travel = wrap(phase + i / packets, 1);
      const span = end - start;
      if (span < 8) continue;
      const glyph = span > 80 ? (i === 0 ? '──◈──▶' : '▪▫▪') : '◈';
      const margin = glyph === '◈' ? 4 : 18;
      const x = mix(start + margin, Math.max(start + margin, end - margin), travel);
      label(ctx, colors, glyph, x, conduitY, 9, i === 0 ? colors.ink : traceColor, 'center');
    }
  }

  if (burst > 0) {
    const elapsed = BUS_BURST - burst;
    for (const [stage, register] of registers.entries()) {
      const delay = stage * 0.105;
      const beat = (elapsed - delay) / 0.28;
      if (beat < 0 || beat > 1) continue;
      ctx.globalAlpha = emphasis * (1 - beat) ** 2;
      ctx.fillStyle = beat < 0.35 ? markerColor : traceColor;
      ctx.fillRect?.(register.x, register.y - 2, register.width, register.height + 4);
    }
  }
  if (drawBadge && triage && rect.height >= 32 && Object.hasOwn(TRIAGE_STAGE_LABEL, worker.stage)) {
    ctx.globalAlpha = emphasis;
    label(ctx, colors, TRIAGE_STAGE_LABEL[worker.stage], rect.x + 8, rect.y + 13, 9, markerColor);
  }
  ctx.globalAlpha = 1;
}

export function createBusFSM() {
  let workers = [];
  let selectedLane = null;
  let batchCount = null;
  let lanes = new Map();
  let burst = 0;
  let phase = 0;
  let { stageLoads, targetsPerSec } = pipelineMetrics();
  let speed = 1;
  let dotGridKey = null;
  let dotGrid = null;
  let dotCanvas = null;
  let activeClock = true;
  let lastWallNow = null;

  function getState() {
    let state = 'ACTIVE_STREAM';
    if (!workers.length) state = 'WAITING_TELEMETRY';
    else if (burst > 0) state = 'STAGE_TRANSITION_BURST';
    else if (workers.some(worker => worker.lane === selectedLane)) state = 'LANE_FOCUSED';
    return { state, selectedLane, batchCount, burst, stageLoads: stageLoads.slice(), targetsPerSec, phase };
  }

  function triggerBurst() {
    if (workers.length) burst = BUS_BURST;
  }

  return {
    getState,
    updateWorkers(next, lane, batches, metrics) {
      workers = Array.isArray(next) ? next.filter(worker => worker?.lane != null) : [];
      selectedLane = lane ?? null;
      if (metrics) {
        ({ stageLoads, targetsPerSec } = pipelineMetrics(metrics));
        speed = metrics.playing ? replayRate(metrics.replaySpeed) : 1;
        if (metrics.live !== undefined || metrics.playing !== undefined) {
          activeClock = Boolean(metrics.live || metrics.playing);
          if (!activeClock) lastWallNow = null;
        }
      }
      const changed = workers.some(worker => lanes.has(worker.lane) && lanes.get(worker.lane).stage !== worker.stage);
      const completed = Number.isFinite(batches) && batchCount != null && batches > batchCount;
      if (Number.isFinite(batches)) batchCount = batches;
      lanes = new Map(workers.map(({ lane, stage, target }) => {
        const previous = lanes.get(lane);
        const sameStage = previous && previous.stage === stage && previous.target === target;
        const stageElapsed = sameStage ? previous.stageElapsed : 0;
        return [lane, { stage, target, stageElapsed }];
      }));
      if (!workers.length) burst = 0;
      else if (changed || completed) triggerBurst();
    },
    triggerBurst,
    step(dt, reduced = false, now = null) {
      dt = seconds(dt);
      const wallDt = activeClock && Number.isFinite(now) ?
        (lastWallNow == null ? dt : Math.max(0, (now - lastWallNow) / 1000)) : dt;
      if (reduced) {
        burst = 0;
        lastWallNow = null;
      } else {
        if (activeClock) {
          if (Number.isFinite(now)) lastWallNow = now;
          phase = wrap(phase + targetsPerSec * dt * speed, 1);
          for (const lane of lanes.values()) lane.stageElapsed += wallDt * speed;
        } else {
          lastWallNow = null;
        }
        burst = Math.max(0, burst - dt);
        if (burst < 1e-9) burst = 0;
      }
    },
    paint(ctx, width, height, {
      colors, lanesRects, workers: drawn = workers, selectedLane: focus = selectedLane, transparent,
    } = {}) {
      if (!drawable(ctx, width, height)) return;
      colors = palette(colors);
      startPlate(ctx, width, height, colors, transparent);
      const transform = ctx.getTransform?.();
      const key = [width, height, transform?.a, transform?.d, colors.mint].join('|');
      if (key !== dotGridKey || (ctx.canvas ?? ctx) !== dotCanvas) {
        dotGridKey = key;
        dotCanvas = ctx.canvas ?? ctx;
        dotGrid = makeDotGrid(ctx, width, height, colors.mint);
      }
      busBackground(ctx, width, height, colors, dotGrid);
      const rows = Array.isArray(drawn) ? drawn.filter(worker => worker?.lane != null) : [];
      if (!rows.length) standbyBus(ctx, width, height, colors, stageLoads, phase);
      const estimatedStageSeconds = targetsPerSec > 0 ? clamp(1 / (targetsPerSec * STAGES.length), 2, 60) : 60;
      for (const [index, worker] of rows.entries()) {
        const layout = laneGeometry(lanesRects, worker, index, width, height, rows.length);
        const lane = lanes.get(worker.lane);
        const sameStage = lane && lane.stage === worker.stage && lane.target === worker.target;
        const elapsed = sameStage ? lane.stageElapsed : 0;
        const progress = clamp(elapsed / estimatedStageSeconds, 0.08, 0.98);
        paintBusLane(ctx, colors, layout, worker, focus, burst, phase, progress, !lanesRects);
      }
      ctx.restore?.();
    },
  };
}

const PUNCH_WAVE_DURATION = 1.35;
const punchKey = target => Number.isSafeInteger(target.tic) && target.tic > 0 ? targetIdentity(target) : target.slug;

export function createPunchCardFSM() {
  let batchCycle = null;
  let isReplay = false;
  let hoverCell = null;
  let pinnedCell = null;
  let arrival = null;
  let time = 0;
  let staticMode = false;
  const locks = new Map();
  let roster = new Map();
  let aliases = new Map();

  function resolveKey(cell) {
    if (cell == null) return null;
    return typeof cell === 'object' ? punchKey(cell) : aliases.get(cell) ?? cell;
  }

  function setCell(key, pinned) {
    key = resolveKey(key);
    if (pinned) pinnedCell = key ?? null;
    else hoverCell = key ?? null;
    if (key != null && !locks.has(key)) locks.set(key, spring());
  }

  return {
    getState() {
      let state = isReplay ? 'REPLAY_SWEEP' : arrival != null ? 'BATCH_ARRIVAL_WAVE' : 'IDLE_BREATHE';
      if (hoverCell != null || pinnedCell != null) state = 'CELL_LOCK';
      return { state, batchCycle, isReplay, hoverCell, pinnedCell };
    },
    setTargets(targets) {
      const rows = Array.isArray(targets) ? targets.filter(target => target && punchKey(target) != null) : [];
      roster = new Map(deduplicateTargets(rows).map(target => [punchKey(target), target]));
      aliases = new Map(rows.map(target => [`${target.batch}/${target.slug}`, punchKey(target)]));
      for (const [key, id] of aliases) {
        if (key === hoverCell) hoverCell = id;
        if (key === pinnedCell) pinnedCell = id;
        if (locks.has(key)) {
          if (!locks.has(id)) locks.set(id, locks.get(key));
          locks.delete(key);
        }
      }
      return [...roster.values()];
    },
    onBatchChange(cycle, replay, arrived = cycle !== batchCycle) {
      cycle ??= null;
      isReplay = cycle != null && Boolean(replay);
      if (isReplay || cycle == null) arrival = null;
      else if (arrived) arrival = 0;
      batchCycle = cycle;
    },
    setHoverCell(key) { setCell(key, false); },
    setPinnedCell(key) { setCell(key, true); },
    step(dt, reduced = false) {
      dt = seconds(dt);
      staticMode = reduced;
      if (!reduced) time += dt;
      if (arrival != null) {
        arrival += dt;
        if (reduced || arrival >= PUNCH_WAVE_DURATION) arrival = null;
      }
      for (const [key, axis] of locks) {
        const goal = key === pinnedCell ? 1 : key === hoverCell ? 0.7 : 0;
        ease(axis, goal, dt, 17, reduced);
        if (goal === 0 && axis.value === 0) locks.delete(key);
      }
    },
    getCellEffect(colIndex, rowIndex, key, isActiveBatch) {
      const col = Number.isFinite(colIndex) ? Math.max(0, colIndex) : 0;
      const row = Number.isFinite(rowIndex) ? Math.max(0, rowIndex) : 0;
      const diagonal = col * 0.061 + row * 0.028;
      const ambient = 0.06 + 0.09 * Math.max(0, Math.cos(time * 2.1 - diagonal * 9)) ** 6;
      const pulse = isActiveBatch && isReplay ? 0.38 + 0.62 * Math.sin(time * 5.5 - row * 0.2) ** 2 :
        isActiveBatch ? 0.13 + 0.11 * Math.sin(time * 2.6) ** 2 : 0;
      const delay = -0.98 * Math.expm1(-diagonal);
      const front = arrival == null ? 0 : Math.max(0, 1 - Math.abs(arrival - delay) / 0.22);
      const wave = smooth(front) * (0.6 + 0.4 * Number(Boolean(isActiveBatch)));
      const id = resolveKey(key);
      const lock = locks.get(id)?.value ?? 0;
      const effect = staticMode ? { glow: unit(Math.max(lock, isActiveBatch ? 0.26 : 0.08)), wave: 0, pulse: 0 } :
        { glow: unit(Math.max(lock, ambient + wave * 0.46 + pulse * 0.28)), wave: unit(wave), pulse: unit(pulse) };
      const target = roster.get(id) ?? (key && typeof key === 'object' ? key : null);
      if (!target) return effect;
      const prior_tier = target.prior_tier ?? null;
      return {
        ...effect, lane_kind: batchLaneKind(target.batch), prior_tier,
        upgraded: Boolean(prior_tier && prior_tier !== target.tier),
      };
    },
  };
}

const METRICS = ['processed', 'batches', 'T0', 'T1', 'T2', 'T3', 'closed'];
const HEALTH_STATES = ['CONNECTING', 'FRESH', 'STALE', 'OFFLINE'];
const TELEMETRY_SAMPLES = 64;

export function createTelemetryFSM() {
  let state = 'CONNECTING';
  let now = null;
  let healthSince = 0;
  let sampledAt = 0;
  let lastVerifiedMs = null;
  let expectedIntervalMs = 360_000;
  let verified = 0;
  let dropped = 0;
  let head = 0;
  const ring = new Float64Array(TELEMETRY_SAMPLES);
  const counters = METRICS.map(key => ({ key, target: 0, value: 0, velocity: 0 }));

  function freshnessAt(at) {
    if (!Number.isFinite(lastVerifiedMs)) return 0;
    return Math.exp(-Math.max(0, at - lastVerifiedMs) / expectedIntervalMs);
  }

  function signalAt(at, health = state) {
    return health === 'CONNECTING' ? unit((at - healthSince) / expectedIntervalMs) : 0.5 * freshnessAt(at);
  }

  function record(value) {
    ring[head] = value;
    head = (head + 1) % ring.length;
  }

  function recordDelta(before, next, baseline, gain) {
    if (!Number.isFinite(next)) return before;
    if (next > before) record(baseline + gain * (next - before));
    return next;
  }

  function advanceClock(next) {
    if (now === null || next < now) healthSince = sampledAt = next;
    now = next;
    // The trace spans two expected heartbeats at the baseline sampling cadence.
    const spacing = 2 * expectedIntervalMs / ring.length;
    const due = Math.floor((next - sampledAt) / spacing);
    for (let i = Math.max(1, due - ring.length + 1); i <= due; i++) {
      record(signalAt(sampledAt + i * spacing));
    }
    sampledAt += due * spacing;
  }

  return {
    getState: () => ({
      state, freshness: freshnessAt(now ?? 0),
      samples: Array.from(ring, (_, i) => ring[(head + i) % ring.length]),
    }),
    setMetrics({ lastVerifiedUtc, expectedIntervalS, verified: nextVerified, dropped: nextDropped, nowMs } = {}) {
      if (Number.isFinite(nowMs)) advanceClock(nowMs);
      if (lastVerifiedUtc !== undefined) lastVerifiedMs = utcMillis(lastVerifiedUtc);
      if (Number.isFinite(expectedIntervalS) && expectedIntervalS > 0) expectedIntervalMs = expectedIntervalS * 1000;
      const baseline = 0.5 * freshnessAt(now ?? 0);
      verified = recordDelta(verified, nextVerified, baseline, 0.45);
      dropped = recordDelta(dropped, nextDropped, baseline, -1);
    },
    setTargets(metrics) {
      for (const axis of counters) {
        const value = metrics?.[axis.key];
        if (Number.isFinite(value)) axis.target = clamp(value, 0, Number.MAX_SAFE_INTEGER);
      }
    },
    setHealth(next) {
      if (HEALTH_STATES.includes(next) && next !== state) {
        healthSince = now ?? 0;
        state = next;
      }
    },
    step(dt, reduced = false, nowMs) {
      dt = seconds(dt);
      if (Number.isFinite(nowMs)) advanceClock(nowMs);
      else if (!reduced && dt > 0) {
        if (now === null) advanceClock(0);
        advanceClock(now + dt * 1000);
      }
      for (const axis of counters) {
        const before = axis.value;
        ease(axis, axis.target, dt, 8.5, reduced);
        if ((before < axis.target && axis.value > axis.target) ||
            (before > axis.target && axis.value < axis.target)) {
          axis.value = axis.target;
          axis.velocity = 0;
        }
        axis.value = Math.max(0, axis.value);
      }
    },
    getDisplay: () => Object.fromEntries(counters.map(({ key, value }) => [key, Math.round(value)])),
    paintWaveform(ctx, width, height, { colors, connState, transparent } = {}) {
      if (!drawable(ctx, width, height)) return;
      colors = palette(colors);
      const health = HEALTH_STATES.includes(connState) ? connState : state;
      startPlate(ctx, width, height, colors, transparent);
      const mid = height * 0.57;
      ctx.strokeStyle = colors.grid;
      strokeLine(ctx, 0, mid, width, mid);
      if (health === 'OFFLINE') {
        ctx.strokeStyle = colors.muted;
        ctx.globalAlpha = 0.74;
        for (let x = 2; x < width; x += 8) strokeLine(ctx, x, mid, Math.min(x + 4, width), mid);
      } else {
        const amplitude = height * 0.39;
        const y = value => mid - amplitude * clamp(value, -1, 1);
        const end = y(signalAt(now ?? 0, health));
        const ink = health === 'FRESH' ? colors.mint : colors.amber;
        ctx.strokeStyle = ink;
        ctx.beginPath?.();
        ctx.moveTo?.(0, y(ring[head]));
        for (let i = 1; i < ring.length; i++) {
          ctx.lineTo?.(i / ring.length * width, y(ring[(head + i) % ring.length]));
        }
        ctx.lineTo?.(width, end);
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.17;
        ctx.stroke?.();
        ctx.lineWidth = 1;
        ctx.globalAlpha = 1;
        ctx.stroke?.();
        ctx.fillStyle = ink;
        circle(ctx, Math.max(0, width - 2), end, 1.8, true);
      }
      ctx.restore?.();
    },
  };
}
