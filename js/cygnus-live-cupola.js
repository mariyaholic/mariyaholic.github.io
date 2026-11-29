const DEG = Math.PI / 180;
const SKY_RADIUS = 880;
const HOME = { raDeg: 270, decDeg: 66.56, fov: 58 };
const MIN_FOV = 18;
const MAX_FOV = 95;
const MAX_DEC = 89.9;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const wrapRa = value => ((value % 360) + 360) % 360;
const validCoordinates = (ra, dec) => Number.isFinite(ra) && Number.isFinite(dec) && Math.abs(dec) <= 90;
const targetCoordinates = target => validCoordinates(target?.ra_deg, target?.dec_deg) &&
  target.ra_deg >= 0 && target.ra_deg < 360;

export function icrsToUnitVector(raDeg, decDeg) {
  const ra = raDeg * DEG;
  const dec = decDeg * DEG;
  const cosDec = Math.cos(dec);
  return [cosDec * Math.cos(ra), Math.sin(dec), -cosDec * Math.sin(ra)];
}

const SPECTRAL_TINTS = [
  [-0.4, 0.64, 0.77, 1],
  [0, 0.80, 0.87, 1],
  [0.35, 0.94, 0.95, 1],
  [0.65, 1, 0.95, 0.86],
  [1.15, 1, 0.83, 0.68],
  [2, 1, 0.69, 0.54],
];

export function bvToRgb(bv) {
  const index = clamp(Number.isFinite(bv) ? bv : 0.65, -0.4, 2);
  for (let i = 1; i < SPECTRAL_TINTS.length; i++) {
    const high = SPECTRAL_TINTS[i];
    if (index > high[0]) continue;
    const low = SPECTRAL_TINTS[i - 1];
    const t = (index - low[0]) / (high[0] - low[0]);
    return low.slice(1).map((channel, j) => channel + t * (high[j + 1] - channel));
  }
}

function sphericalStep(from, to, fraction) {
  const dot = clamp(from.reduce((sum, v, i) => sum + v * to[i], 0), -1, 1);
  const angle = Math.acos(dot);
  if (angle < 0.00001 || fraction === 1) return to;
  let tangent = to.map((v, i) => v - dot * from[i]);
  let length = Math.hypot(...tangent);
  if (length < 1e-8) {
    const axis = Math.abs(from[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const projection = axis.reduce((sum, v, i) => sum + v * from[i], 0);
    tangent = axis.map((v, i) => v - projection * from[i]);
    length = Math.hypot(...tangent);
  }
  const step = angle * fraction;
  return from.map((v, i) => v * Math.cos(step) + tangent[i] / length * Math.sin(step));
}

export function createCupolaState() {
  let { raDeg, decDeg, fov } = HOME;
  let goalRa = raDeg;
  let goalDec = decDeg;
  let goalFov = fov;
  let direction = icrsToUnitVector(raDeg, decDeg);
  let destination = direction;
  let gain = 8;
  const moving = () => direction !== destination || fov !== goalFov;

  function aim(ra, dec, drag) {
    if (!Number.isFinite(ra) || !Number.isFinite(dec)) return;
    goalRa = wrapRa(ra);
    goalDec = clamp(dec, -MAX_DEC, MAX_DEC);
    destination = icrsToUnitVector(goalRa, goalDec);
    gain = drag ? 16 : 7;
  }

  function setFov(value) {
    if (Number.isFinite(value)) goalFov = clamp(value, MIN_FOV, MAX_FOV);
  }

  return {
    getState: () => ({ raDeg, decDeg, fov, direction: direction.slice(), moving: moving() }),
    flyTo: (ra, dec) => aim(ra, dec, false),
    slew: (deltaRa, deltaDec) => aim(goalRa + deltaRa, goalDec + deltaDec, true),
    setFov,
    zoom: factor => { if (factor > 0 && Number.isFinite(factor)) setFov(goalFov * factor); },
    reset() {
      aim(HOME.raDeg, HOME.decDeg, false);
      setFov(HOME.fov);
    },
    step(dt, snap = false) {
      if (!moving()) return false;
      dt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
      if (direction !== destination) {
        const fraction = snap ? 1 : -Math.expm1(-gain * dt);
        direction = sphericalStep(direction, destination, fraction);
        if (direction === destination) {
          raDeg = goalRa;
          decDeg = goalDec;
        } else {
          raDeg = wrapRa(Math.atan2(-direction[2], direction[0]) / DEG);
          decDeg = Math.atan2(direction[1], Math.hypot(direction[0], direction[2])) / DEG;
        }
      }
      fov += (goalFov - fov) * (snap ? 1 : -Math.expm1(-13 * dt));
      if (Math.abs(fov - goalFov) < 0.001) fov = goalFov;
      return moving();
    },
  };
}

const STRIDE = 16;
const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const CATALOGUE_URL = new URL('./sky/catalogue.json', import.meta.url);
let catalogueRequest;

function readRecords(bytes, info, fields) {
  if (!Number.isSafeInteger(info?.count) || info.count < 1 || info.record_bytes !== STRIDE ||
      info.fields?.join(' ') !== fields || info.byte_length !== info.count * STRIDE ||
      bytes?.byteLength !== info.byte_length) {
    throw new Error('Sky catalogue binary does not match its manifest');
  }
  const { buffer, byteOffset } = ArrayBuffer.isView(bytes) ? bytes : { buffer: bytes, byteOffset: 0 };
  if (LITTLE_ENDIAN && byteOffset % 4 === 0) return new Float32Array(buffer, byteOffset, info.count * 4);
  const view = new DataView(buffer, byteOffset, bytes.byteLength);
  return Float32Array.from({ length: info.count * 4 }, (_, i) => view.getFloat32(i * 4, true));
}

export function parseSkyCatalogue(metadata, starBytes, milkywayBytes) {
  if (metadata?.version !== 1 || !metadata.constellations || !metadata.landmarks) {
    throw new Error('Unsupported sky catalogue manifest');
  }
  return {
    metadata,
    stars: readRecords(starBytes, metadata.stars, 'ra_deg dec_deg vmag bv'),
    milkyway: readRecords(milkywayBytes, metadata.milkyway, 'x y z log_density'),
    constellations: metadata.constellations,
    landmarks: metadata.landmarks,
  };
}

export function loadSkyCatalogue() {
  if (!catalogueRequest) {
    const read = async (url, format) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Sky catalogue request failed (HTTP ${response.status})`);
      return response[format]();
    };
    catalogueRequest = Promise.all([
      read(CATALOGUE_URL, 'json'),
      read(new URL('stars.bin', CATALOGUE_URL), 'arrayBuffer'),
      read(new URL('milkyway.bin', CATALOGUE_URL), 'arrayBuffer'),
    ]).then(([metadata, stars, milkyway]) => parseSkyCatalogue(metadata, stars, milkyway)).catch(error => {
      catalogueRequest = undefined;
      throw error;
    });
  }
  return catalogueRequest;
}

const STAR_VERTEX = `
  attribute float magnitude;
  attribute vec3 tint;
  uniform float pixelRatio;
  varying vec3 starColor;
  varying float brightness;
  void main() {
    float flux = pow(10.0, -0.4 * magnitude);
    brightness = 1.0 - exp(-2.8 * sqrt(flux));
    starColor = tint;
    gl_PointSize = pixelRatio * (1.30 + 4.8 * brightness);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const STAR_FRAGMENT = `
  varying vec3 starColor;
  varying float brightness;
  void main() {
    float radius = length(gl_PointCoord * 2.0 - 1.0);
    float core = exp(-3.5 * radius * radius) * (1.0 - smoothstep(0.64, 1.0, radius));
    gl_FragColor = vec4(starColor, core * brightness);
  }
`;
const DENSITY_VERTEX = `
  attribute float density;
  uniform float focalPixels;
  varying float signal;
  void main() {
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    signal = clamp((density - 0.44) / 0.56, 0.0, 1.0);
    gl_PointSize = clamp(96.0 * focalPixels / max(1.0, -view.z), 6.0, 180.0);
    gl_Position = projectionMatrix * view;
  }
`;
const DENSITY_FRAGMENT = `
  varying float signal;
  void main() {
    float r = length(gl_PointCoord * 2.0 - 1.0);
    float weight = exp(-2.0 * r * r) * (1.0 - smoothstep(0.62, 1.0, r));
    vec3 base = mix(vec3(0.30, 0.40, 0.52), vec3(0.42, 0.66, 0.74), smoothstep(0.25, 0.62, signal));
    vec3 tint = mix(base, vec3(0.84, 0.66, 0.46), smoothstep(0.69, 1.0, signal) * 0.62);
    gl_FragColor = vec4(tint, 0.068 * pow(signal, 2.2) * weight);
  }
`;
const MARKER_VERTEX = `
  uniform float pixelRatio;
  attribute vec3 tint;
  attribute float workerActive;
  attribute float pinned;
  varying vec3 markerColor;
  varying float beacon;
  varying float selected;
  void main() {
    markerColor = tint;
    beacon = workerActive;
    selected = pinned;
    gl_PointSize = pixelRatio * (12.0 + 10.0 * max(workerActive, pinned));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const MARKER_FRAGMENT = `
  uniform float time;
  varying vec3 markerColor;
  varying float beacon;
  varying float selected;
  void main() {
    float r = length(2.0 * gl_PointCoord - 1.0);
    float ring = mix(0.68, 0.43, max(beacon, selected));
    float border = 1.0 - smoothstep(0.035, 0.17, abs(r - ring));
    vec2 uv = abs(2.0 * gl_PointCoord - 1.0);
    float dot = 1.0 - smoothstep(0.075, 0.21, r);
    dot = mix(dot, 1.0 - smoothstep(0.23, 0.39, uv.x + uv.y), beacon);
    float phase = fract(time * 0.72);
    float pulse = beacon * (1.0 - phase) *
      (1.0 - smoothstep(0.02, 0.10, abs(r - mix(0.48, 0.96, phase))));
    float pin = selected * (1.0 - smoothstep(0.025, 0.12, abs(r - 0.76)));
    gl_FragColor = vec4(markerColor, max(max(border * 0.83, dot * 0.65), max(pulse, pin)));
  }
`;

function setAttributes(three, geometry, attributes) {
  for (const [name, [data, stride]] of Object.entries(attributes)) {
    geometry.setAttribute(name, new three.Float32BufferAttribute(data, stride));
  }
  return geometry;
}

function points(three, attributes, vertexShader, fragmentShader, uniforms, additive = false) {
  const geometry = setAttributes(three, new three.BufferGeometry(), attributes);
  const material = new three.ShaderMaterial({
    uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false,
    depthTest: false, blending: additive ? three.AdditiveBlending : three.NormalBlending,
  });
  return new three.Points(geometry, material);
}

function lineSegments(three, vertices, color, opacity) {
  const geometry = setAttributes(three, new three.BufferGeometry(), { position: [vertices, 3] });
  const material = new three.LineBasicMaterial({ color, opacity, transparent: true, depthWrite: false });
  return new three.LineSegments(geometry, material);
}

function pushVector(vertices, vector, radius = SKY_RADIUS) {
  vertices.push(vector[0] * radius, vector[1] * radius, vector[2] * radius);
}

function curveSegments(vertices, samples, vectorAt) {
  let previous = vectorAt(0);
  for (let i = 1; i <= samples; i++) {
    const next = vectorAt(i / samples);
    pushVector(vertices, previous);
    pushVector(vertices, next);
    previous = next;
  }
}

function coordinateGrids(three) {
  const grid = [];
  for (let dec = -60; dec <= 60; dec += 30) {
    curveSegments(grid, 144, f => icrsToUnitVector(360 * f, dec));
  }
  for (let ra = 0; ra < 360; ra += 30) {
    curveSegments(grid, 72, f => icrsToUnitVector(ra, -90 + 180 * f));
  }
  const galactic = [];
  // Unit tangent basis at the IAU Galactic north pole in ICRS coordinates.
  const ra = 192.85948 * DEG;
  const dec = 27.12825 * DEG;
  const east = [-Math.sin(ra), 0, -Math.cos(ra)];
  const north = [-Math.sin(dec) * Math.cos(ra), Math.cos(dec), Math.sin(dec) * Math.sin(ra)];
  curveSegments(galactic, 192, f => {
    const angle = 2 * Math.PI * f;
    return east.map((v, i) => v * Math.cos(angle) + north[i] * Math.sin(angle));
  });
  const equatorial = lineSegments(three, grid, 0x76b1ba, 0.20);
  const galacticEquator = lineSegments(three, galactic, 0xc7a372, 0.46);
  return { equatorial, galacticEquator };
}

function buildCatalogue(three, catalogue, pixelRatio, focalPixels) {
  const { stars, milkyway, constellations } = catalogue;
  const starPositions = [], magnitudes = [], tints = [], cellPositions = [], densities = [];
  for (let i = 0; i < stars.length; i += 4) {
    pushVector(starPositions, icrsToUnitVector(stars[i], stars[i + 1]));
    magnitudes.push(stars[i + 2]);
    tints.push(...bvToRgb(stars[i + 3]));
  }
  for (let i = 0; i < milkyway.length; i += 4) {
    pushVector(cellPositions, milkyway.subarray(i, i + 3), SKY_RADIUS + 20);
    densities.push(milkyway[i + 3]);
  }
  const stellar = points(three, {
    position: [starPositions, 3], magnitude: [magnitudes, 1], tint: [tints, 3],
  }, STAR_VERTEX, STAR_FRAGMENT, { pixelRatio }, true);
  const density = points(three, {
    position: [cellPositions, 3], density: [densities, 1],
  }, DENSITY_VERTEX, DENSITY_FRAGMENT, { focalPixels }, true);

  const sticks = [], cygnus = [];
  for (const [name, pairs] of Object.entries(constellations)) {
    const vertices = name === 'Cyg' ? cygnus : sticks;
    for (const [a, b] of pairs) {
      vertices.push(...starPositions.slice(a * 3, a * 3 + 3), ...starPositions.slice(b * 3, b * 3 + 3));
    }
  }
  density.renderOrder = 1;
  const otherConstellations = lineSegments(three, sticks, 0x9daebb, 0.28);
  const northernCross = lineSegments(three, cygnus, 0x8edbd5, 0.58);
  otherConstellations.renderOrder = northernCross.renderOrder = 2;
  stellar.renderOrder = 3;
  return [density, otherConstellations, northernCross, stellar];
}

const TIER_TINTS = {
  T0: [0.66, 0.74, 0.79], T1: [0.60, 0.83, 1], T2: [0.49, 1, 0.78], T3: [1, 0.79, 0.50],
};
const sameTarget = (a, b) => a === b || Boolean(a && b && (a.slug ?? a.tic ?? a.name) != null &&
  (a.slug ?? a.tic ?? a.name) === (b.slug ?? b.tic ?? b.name) && a.batch === b.batch);

export function cupolaMarkers(targets, workers) {
  return [
    ...targets.filter(targetCoordinates).map(target => ({ target })),
    ...workers.filter(worker => worker?.stage !== 'idle' && targetCoordinates(worker)).map(worker => ({ worker })),
  ];
}

function fillMarkers(three, marker, markers, selected, selectedLane) {
  const position = [], tint = [], active = [], pinned = [];
  for (const {target, worker} of markers) {
    const row = worker ?? target;
    pushVector(position, icrsToUnitVector(row.ra_deg, row.dec_deg), SKY_RADIUS - 12);
    tint.push(...(worker ? (selectedLane === worker.lane ? [1, 0.72, 0.37] : [0.32, 0.86, 1]) :
      TIER_TINTS[target.tier] ?? TIER_TINTS.T0));
    active.push(Number(Boolean(worker)));
    pinned.push(Number(Boolean(target && sameTarget(target, selected))));
  }
  marker.geometry.dispose();
  marker.geometry = setAttributes(three, new three.BufferGeometry(), {
    position: [position, 3], tint: [tint, 3], workerActive: [active, 1], pinned: [pinned, 1],
  });
  return active.includes(1);
}

const OPENING = [
  [-0.75, -0.92], [0.75, -0.92], [0.94, -0.64], [0.94, 0.64],
  [0.75, 0.92], [-0.75, 0.92], [-0.94, 0.64], [-0.94, -0.64],
];
const BEZEL_FOV = 58;
const BEZEL_DISTANCE = 3.4;

function buildBezel(three) {
  const frame = new three.Group();
  const bevel = new three.MeshStandardMaterial({ color: 0x283644, roughness: 0.43, metalness: 0.72, side: three.DoubleSide });
  const lip = new three.MeshStandardMaterial({ color: 0x101920, roughness: 0.66, metalness: 0.49, side: three.DoubleSide });
  const seam = new three.MeshBasicMaterial({ color: 0x070b0e, side: three.DoubleSide });
  const band = (inner, outer, material) => {
    const vertices = [], indices = [];
    for (const [scale, depth] of [inner, outer]) {
      for (const [x, y] of OPENING) vertices.push(x * scale, y * scale, depth);
    }
    for (let i = 0; i < OPENING.length; i++) {
      const next = (i + 1) % OPENING.length;
      indices.push(i, next, i + 8, next, next + 8, i + 8);
    }
    const geometry = setAttributes(three, new three.BufferGeometry(), { position: [vertices, 3] });
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    frame.add(new three.Mesh(geometry, material));
  };
  band([0.99, -0.04], [1.025, 0.10], lip);
  band([1.025, 0.10], [1.075, 0.18], bevel);
  band([1.075, 0.18], [1.50, 0.32], seam);

  const rails = [], lamps = [], braces = [];
  for (let i = 0; i < OPENING.length; i++) {
    const [x1, y1] = OPENING[i];
    const [x2, y2] = OPENING[(i + 1) % OPENING.length];
    rails.push(x1 * 1.013, y1 * 1.013, 0.05, x2 * 1.013, y2 * 1.013, 0.05);
    for (const t of [0.08, 0.92]) {
      const x = x1 + (x2 - x1) * t;
      const y = y1 + (y2 - y1) * t;
      lamps.push(x * 1.02, y * 1.02, 0.10, x * 1.05, y * 1.05, 0.16);
    }
    braces.push(x1 * 1.07, y1 * 1.07, 0.18, x1 * 1.31, y1 * 1.31, 0.30);
  }
  frame.add(
    lineSegments(three, rails, 0x668b94, 0.52),
    lineSegments(three, lamps, 0xcaa372, 0.82),
    lineSegments(three, braces, 0x415662, 0.75),
  );
  return frame;
}

function addElement(parent, tag, properties, styles) {
  const element = parent.ownerDocument.createElement(tag);
  Object.assign(element, properties);
  Object.assign(element.style, styles);
  parent.append(element);
  return element;
}

function makeHud(root, listen, close, slew, toggle) {
  const panel = {
    position: 'absolute', display: 'flex', flexWrap: 'wrap', alignItems: 'center',
    gap: '6px 12px', maxWidth: '92%', pointerEvents: 'none',
  };
  const buttonStyle = {
    background: '#0a121be8', color: '#b9dadd', border: '1px solid #46636b',
    padding: '6px 9px', cursor: 'pointer', font: 'inherit', pointerEvents: 'auto', letterSpacing: '.04em',
  };
  const button = (parent, text, action) => {
    const control = addElement(parent, 'button', { type: 'button', textContent: text }, buttonStyle);
    listen(control, 'click', action);
    return control;
  };
  const top = addElement(root, 'div', {}, { ...panel, top: 'clamp(12px, 5vh, 54px)', left: '5%' });
  const exit = button(top, '2D DECK', close);
  const camera = addElement(top, 'output', {}, { color: '#d2e6e8', letterSpacing: '.07em' });
  camera.setAttribute('aria-live', 'off');
  const picker = addElement(top, 'select', {className: 'cl-cupola-picker'}, buttonStyle);
  picker.setAttribute('aria-label', 'Cupola target');
  const bottom = addElement(root, 'div', {}, { ...panel, bottom: 'clamp(12px, 6vh, 62px)', left: '5%' });
  bottom.setAttribute('role', 'group');
  bottom.setAttribute('aria-label', 'Sky coordinates and landmarks');
  const toggles = {};
  for (const [key, text] of [['equatorial', 'ICRS GRID'], ['galacticEquator', 'GALACTIC EQUATOR']]) {
    toggles[key] = button(bottom, text, () => toggle(key));
  }
  for (const name of ['CYGNUS', 'SIRIUS', 'PLEIADES', 'ORION', 'ANDROMEDA', 'RESET']) {
    button(bottom, name, () => slew(name));
  }

  const crosshair = addElement(root, 'span', {}, {
    position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
    color: '#80cfd2', opacity: '.6', pointerEvents: 'none', fontSize: '24px',
  });
  crosshair.textContent = '+';
  crosshair.setAttribute('aria-hidden', 'true');
  const tooltip = addElement(root, 'output', { hidden: true }, {
    position: 'absolute', pointerEvents: 'none', color: '#d7ece6',
    background: '#0a141cf2', border: '1px solid #4a737b', padding: '6px 9px',
    maxWidth: 'min(70%, 360px)', overflowWrap: 'anywhere',
  });
  tooltip.setAttribute('role', 'tooltip');
  const pinned = addElement(top, 'output', {className: 'cl-cupola-pinned'}, {color: '#baf0de'});
  pinned.setAttribute('aria-live', 'polite');
  const status = addElement(root, 'div', { textContent: 'Loading Yale BSC5 and Gaia DR3…' }, {
    position: 'absolute', top: '42%', textAlign: 'center', width: '100%',
    pointerEvents: 'none', color: '#c3dfe2',
  });
  status.setAttribute('role', 'status');
  return { exit, camera, toggles, picker, tooltip, pinned, status };
}

function targetLabel(target) {
  const suffix = /-b(\d+)$/.exec(target.batch ?? '');
  const number = Number(suffix?.[1]);
  const batch = suffix ? (number >= 100 ? `C${number - 100}` : suffix[1].padStart(2, '0')) : target.batch;
  const name = target.name || target.slug || `TIC ${target.tic}`;
  return [batch && `[${batch}]`, name, target.tier].filter(Boolean).join(' ');
}

function markerReadout({target, worker}) {
  const {ra_deg, dec_deg} = worker ?? target;
  const name = worker ? `L${worker.lane} ${worker.target || 'Scanning'}` : targetLabel(target);
  return `${name} · ${ra_deg.toFixed(3)}° / ${dec_deg >= 0 ? '+' : ''}${dec_deg.toFixed(3)}°`;
}

const LANDMARKS = { CYGNUS: 'Deneb', SIRIUS: 'Sirius', PLEIADES: 'Alcyone', ORION: 'Betelgeuse', ANDROMEDA: 'M31' };

function disposeScene(scene) {
  const resources = new Set();
  scene?.traverse(object => {
    if (object.geometry) resources.add(object.geometry);
    if (object.material) resources.add(object.material);
  });
  for (const resource of resources) resource.dispose();
}

/**
 * Mount a full-viewport cupola and return its controller immediately. The
 * ready promise resolves to true when both the renderer and catalogue load.
 */
export function mountSpaceCupola(container, options = {}) {
  const document = container.ownerDocument;
  const window = document.defaultView;
  const priorFocus = document.activeElement;
  const events = new AbortController();
  const state = createCupolaState();
  const root = addElement(container, 'section', { className: 'cl-cupola', tabIndex: -1 }, {
    position: 'fixed', inset: '0', zIndex: '1000', isolation: 'isolate', overflow: 'hidden',
    background: '#04080d', color: '#d5e6ea', font: '12px ui-monospace, monospace',
  });
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Cygnus space observatory');
  const canvas = addElement(root, 'canvas', { className: 'cl-cupola-canvas', tabIndex: -1 }, {
    position: 'absolute', inset: '0', width: '100%', height: '100%',
    display: 'block', touchAction: 'none', cursor: 'grab',
  });
  canvas.setAttribute('aria-hidden', 'true');

  let renderer, three, sky, structure, camera, structureCamera, bezel, marker, grids, catalogue;
  let targets = Array.isArray(options.targets) ? options.targets.filter(targetCoordinates) : [];
  let workers = Array.isArray(options.workers) ? options.workers : [];
  let markers = [];
  let selected = options.pinned ?? null;
  let selectedLane = options.selectedLane ?? null;
  let visible = true, destroyed = false, contextLost = false, activeBeacons = false;
  let frameId = null, previousTime = null, animationTime = 0;
  let width = 0, height = 0;
  const pixelRatio = { value: 1 };
  const focalPixels = { value: 1 };
  const time = { value: 0 };
  const gridVisible = { equatorial: false, galacticEquator: false };
  const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const pointers = new Map();
  let movement = 0, pointerMoved = false;
  let previousCursor = null;
  let pickerLabels = '';
  let raycaster, pixel, look;

  const listen = (element, event, callback, opts) =>
    element.addEventListener(event, callback, { ...opts, signal: events.signal });

  const close = () => {
    destroy();
    options.onClose?.();
  };
  const hud = makeHud(root, listen, close, name => {
    if (name === 'RESET') {
      state.reset();
      requestFrame();
    } else {
      const entry = catalogue?.landmarks[LANDMARKS[name]];
      if (entry) flyTo(entry.ra_deg, entry.dec_deg);
    }
  }, key => {
    gridVisible[key] = !gridVisible[key];
    if (grids) grids[key].visible = gridVisible[key];
    syncToggles();
    requestFrame();
  });

  function syncToggles() {
    for (const [key, control] of Object.entries(hud.toggles)) {
      control.setAttribute('aria-pressed', String(gridVisible[key]));
      control.style.color = gridVisible[key] ? '#9af4d5' : '#b9dadd';
    }
  }

  const mayRender = () => !destroyed && visible && !document.hidden && !contextLost && width > 0 && height > 0;

  function requestFrame() {
    if (frameId === null && mayRender()) frameId = window.requestAnimationFrame(render);
  }

  function cancelFrame() {
    if (frameId !== null) window.cancelAnimationFrame(frameId);
    frameId = null;
    previousTime = null;
  }

  function resize() {
    width = root.clientWidth;
    height = root.clientHeight;
    if (!mayRender()) {
      cancelFrame();
      return;
    }
    if (renderer) {
      pixelRatio.value = Math.min(window.devicePixelRatio || 1, 1.5);
      renderer.setPixelRatio(pixelRatio.value);
      renderer.setSize(width, height, false);
      camera.aspect = structureCamera.aspect = width / height;
      structureCamera.updateProjectionMatrix();
      const halfHeight = Math.tan(BEZEL_FOV * DEG / 2) * BEZEL_DISTANCE;
      bezel.scale.set(halfHeight * structureCamera.aspect, halfHeight, 1);
    }
    requestFrame();
  }

  function render(now) {
    frameId = null;
    if (!mayRender()) return;
    const reduced = Boolean(media?.matches);
    const dt = previousTime === null ? 1 / 60 : clamp((now - previousTime) / 1000, 0, 0.05);
    const cameraChanged = state.getState().moving;
    const moving = state.step(dt, reduced);
    const view = state.getState();
    hud.camera.textContent = `RA ${view.raDeg.toFixed(2)}°   DEC ${view.decDeg >= 0 ? '+' : ''}${view.decDeg.toFixed(2)}°   FOV ${view.fov.toFixed(1)}°`;

    if (renderer) {
      look.set(...view.direction);
      camera.lookAt(look);
      camera.fov = view.fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      focalPixels.value = height * pixelRatio.value / (2 * Math.tan(view.fov * DEG / 2));
      if (!reduced) animationTime += dt;
      time.value = reduced ? 0.59 : animationTime;
      bezel.rotation.set(Math.sin(view.decDeg * DEG) * 0.020,
        Math.sin((view.raDeg - HOME.raDeg) * DEG) * 0.027, 0);
      renderer.clear();
      renderer.render(sky, camera);
      renderer.clearDepth();
      renderer.render(structure, structureCamera);
      if (previousCursor && pointers.size === 0 && cameraChanged) updateHover(previousCursor);
    }
    if (!reduced && (moving || activeBeacons)) {
      previousTime = now;
      requestFrame();
    } else previousTime = null;
  }

  function refreshMarkers() {
    markers = cupolaMarkers(targets, workers);
    selected = targets.find(target => sameTarget(target, selected)) ?? null;
    const readout = selected ? markerReadout({target: selected}) : '';
    if (hud.pinned.textContent !== readout) hud.pinned.textContent = readout;
    const labels = JSON.stringify(targets.map(targetLabel));
    if (labels !== pickerLabels) {
      pickerLabels = labels;
      hud.picker.replaceChildren();
      addElement(hud.picker, 'option', {value: '', textContent: 'Choose a recorded target', disabled: true});
      for (const [index, target] of targets.entries()) {
        addElement(hud.picker, 'option', {value: String(index), textContent: targetLabel(target)});
      }
    }
    hud.picker.disabled = !targets.length;
    const value = selected ? String(targets.indexOf(selected)) : '';
    if (hud.picker.value !== value) hud.picker.value = value;
    if (marker) activeBeacons = fillMarkers(three, marker, markers, selected, selectedLane);
    if (previousCursor && pointers.size === 0) updateHover(previousCursor);
    requestFrame();
  }

  function selectTarget(target) {
    if (!target) return;
    selected = target;
    refreshMarkers();
    options.onSelectTarget?.(target);
  }

  listen(hud.picker, 'change', () => {
    const target = targets[hud.picker.value];
    if (!target) return;
    selectTarget(target);
    flyTo(target.ra_deg, target.dec_deg);
  });

  function update(data = {}) {
    if (destroyed) return;
    if (data.targets !== undefined) {
      targets = Array.isArray(data.targets) ? data.targets.filter(targetCoordinates) : [];
    }
    if (data.workers !== undefined) workers = Array.isArray(data.workers) ? data.workers : [];
    if (data.pinned !== undefined) selected = data.pinned ?? null;
    if (data.selectedLane !== undefined) selectedLane = data.selectedLane;
    refreshMarkers();
  }

  function pick(event, targetsOnly = false) {
    if (!marker || contextLost || !width || !height) return null;
    const { left, top } = canvas.getBoundingClientRect();
    pixel.set((event.clientX - left) * 2 / width - 1, 1 - (event.clientY - top) * 2 / height);
    const x = Math.abs(pixel.x), y = Math.abs(pixel.y);
    if (x > 0.94 || y > 0.92 || (x - 0.75) / 0.19 + (y - 0.64) / 0.28 > 1) return null;
    raycaster.params.Points.threshold = Math.tan(camera.fov * DEG / 2) * (SKY_RADIUS - 12) * 15 / height;
    raycaster.setFromCamera(pixel, camera);
    let closest;
    for (const hit of raycaster.intersectObject(marker)) {
      if (targetsOnly && !markers[hit.index]?.target) continue;
      if (!closest || hit.distanceToRay < closest.distanceToRay) closest = hit;
    }
    return closest ? markers[closest.index] : null;
  }

  function updateHover(event) {
    const hit = pick(event);
    canvas.style.cursor = hit?.target ? 'pointer' : hit ? 'help' : 'grab';
    hud.tooltip.hidden = !hit;
    if (!hit) return;
    const { left, top } = root.getBoundingClientRect();
    hud.tooltip.textContent = markerReadout(hit);
    hud.tooltip.style.left = `${clamp(event.clientX - left + 14, 8, Math.max(8, width - hud.tooltip.offsetWidth - 8))}px`;
    hud.tooltip.style.top = `${clamp(event.clientY - top + 12, 8, Math.max(8, height - hud.tooltip.offsetHeight - 8))}px`;
  }

  function flyTo(ra, dec) {
    if (destroyed) return;
    state.flyTo(ra, dec);
    requestFrame();
  }

  function slew(x, y) {
    const { decDeg } = state.getState();
    state.slew(x / Math.max(0.22, Math.cos(decDeg * DEG)), y);
  }

  function pairDistance() {
    const [a, b] = pointers.values();
    return Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
  }

  listen(canvas, 'pointerdown', event => {
    if (event.button !== 0 || pointers.size >= 2) return;
    canvas.focus({ preventScroll: true });
    if (!pointers.size) {
      movement = 0;
      pointerMoved = false;
    } else pointerMoved = true;
    pointers.set(event.pointerId, event);
    canvas.setPointerCapture(event.pointerId);
    hud.tooltip.hidden = true;
    canvas.style.cursor = 'grabbing';
  });
  listen(canvas, 'pointermove', event => {
    if (!pointers.has(event.pointerId)) {
      if (pointers.size) return;
      previousCursor = event;
      updateHover(event);
      return;
    }
    const old = pointers.get(event.pointerId);
    const distance = pointers.size === 2 ? pairDistance() : 0;
    pointers.set(event.pointerId, event);
    if (distance) state.zoom(distance / pairDistance());
    else {
      const x = event.clientX - old.clientX;
      const y = event.clientY - old.clientY;
      movement += Math.hypot(x, y);
      pointerMoved ||= movement > 4;
      if (pointerMoved) {
        const scale = state.getState().fov / Math.max(220, height);
        slew(x * scale, -y * scale);
      }
    }
    requestFrame();
  });
  function endPointer(event) {
    if (!pointers.delete(event.pointerId) || pointers.size) return;
    if (event.type === 'pointerup' && !pointerMoved) {
      selectTarget(pick(event, true)?.target);
    }
    previousCursor = event.pointerType === 'mouse' ? event : null;
    if (previousCursor) updateHover(event);
    else canvas.style.cursor = 'grab';
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(canvas, type, endPointer);
  listen(canvas, 'pointerleave', () => {
    previousCursor = null;
    hud.tooltip.hidden = true;
  });
  listen(canvas, 'wheel', event => {
    event.preventDefault();
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
    state.zoom(Math.exp(clamp(event.deltaY * units / 620, -1, 1)));
    requestFrame();
  }, { passive: false });

  listen(root, 'keydown', event => {
    const key = event.key.toLowerCase();
    if (event.target === hud.picker && key !== 'tab' && key !== 'escape') return;
    const step = state.getState().fov / 23;
    switch (key) {
      case 'a': case 'arrowleft': slew(-step, 0); break;
      case 'd': case 'arrowright': slew(step, 0); break;
      case 'w': case 'arrowup': slew(0, step); break;
      case 's': case 'arrowdown': slew(0, -step); break;
      case '+': case '=': state.zoom(0.87); break;
      case '-': state.zoom(1.15); break;
      case 'r': state.reset(); break;
      case 'escape': close(); break;
      case 'tab': {
        const controls = [...root.querySelectorAll('button:not(:disabled), select:not(:disabled)')];
        const focusIndex = controls.indexOf(document.activeElement);
        if (event.shiftKey && focusIndex <= 0) controls.at(-1).focus();
        else if (!event.shiftKey && (focusIndex === -1 || focusIndex === controls.length - 1)) controls[0].focus();
        else return;
        break;
      }
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    requestFrame();
  });

  listen(canvas, 'webglcontextlost', event => {
    event.preventDefault();
    contextLost = true;
    hud.tooltip.hidden = true;
    hud.status.textContent = 'WebGL paused. Waiting for the graphics context…';
    cancelFrame();
  });
  listen(canvas, 'webglcontextrestored', () => {
    contextLost = false;
    hud.status.textContent = catalogue ? '' : 'Loading Yale BSC5 and Gaia DR3…';
    queueMicrotask(() => { if (!destroyed) resize(); });
  });
  listen(document, 'visibilitychange', () => {
    if (document.hidden) cancelFrame();
    else resize();
  });
  const motionChanged = () => { cancelFrame(); requestFrame(); };
  if (media?.addEventListener) listen(media, 'change', motionChanged);
  else media?.addListener?.(motionChanged);
  listen(window, 'resize', resize);
  const resizeObserver = window.ResizeObserver ? new window.ResizeObserver(resize) : null;
  resizeObserver?.observe(root);
  const intersection = window.IntersectionObserver ? new window.IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) resize();
    else cancelFrame();
  }) : null;
  intersection?.observe(root);

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelFrame();
    events.abort();
    if (!media?.addEventListener) media?.removeListener?.(motionChanged);
    resizeObserver?.disconnect();
    intersection?.disconnect();
    const restoreFocus = root.contains(document.activeElement);
    root.remove();
    disposeScene(sky);
    disposeScene(structure);
    renderer?.dispose();
    renderer?.forceContextLoss();
    renderer = sky = structure = marker = grids = bezel = catalogue = null;
    pointers.clear();
    if (restoreFocus) priorFocus?.focus?.({ preventScroll: true });
  }

  syncToggles();
  refreshMarkers();
  hud.exit.focus({ preventScroll: true });
  resize();

  const ready = (async () => {
    try {
      const [threeModule, data] = await Promise.all([
        import('./vendor/three.module.min.js'),
        options.catalogue ?? loadSkyCatalogue(),
      ]);
      if (destroyed) return false;
      three = threeModule;
      catalogue = data;
      renderer = new three.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'low-power' });
      renderer.autoClear = false;
      renderer.setClearColor(0x04080d);
      sky = new three.Scene();
      structure = new three.Scene();
      camera = new three.PerspectiveCamera(HOME.fov, 1, 0.1, 1600);
      structureCamera = new three.PerspectiveCamera(BEZEL_FOV, 1, 0.1, 20);
      look = new three.Vector3();
      raycaster = new three.Raycaster();
      pixel = new three.Vector2();
      bezel = buildBezel(three);
      bezel.position.z = -BEZEL_DISTANCE;
      const key = new three.DirectionalLight(0x9bbbcf, 2.2);
      key.position.set(-1, 3, 0);
      structure.add(bezel, key, new three.HemisphereLight(0xf0d4b3, 0x172733, 1.5));
      grids = coordinateGrids(three);
      for (const [key, grid] of Object.entries(grids)) {
        grid.visible = gridVisible[key];
        sky.add(grid);
      }
      sky.add(...buildCatalogue(three, catalogue, pixelRatio, focalPixels));
      marker = points(three, {}, MARKER_VERTEX, MARKER_FRAGMENT, { pixelRatio, time });
      marker.renderOrder = 4;
      sky.add(marker);
      refreshMarkers();
      hud.status.textContent = '';
      resize();
      return true;
    } catch (error) {
      if (destroyed) return false;
      hud.status.textContent = 'Unable to load the space observatory.';
      options.onError?.(error);
      return false;
    }
  })();

  return {
    ready, destroy, update, flyTo,
    getState: state.getState,
    setTargets: targets => update({ targets }),
    setWorkers: workers => update({ workers }),
    focusTarget: target => { if (targetCoordinates(target)) flyTo(target.ra_deg, target.dec_deg); },
  };
}
