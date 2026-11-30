import { attachXoHelp } from './cygnus-live-xo.js';
import { companionCertaintyFor, paintModeledCompanion } from './cygnus-live-anim.js';
import { batchLaneKind, deduplicateTargets, targetIdentity } from './cygnus-live-engine.js';

const DEG = Math.PI / 180;
const SKY_RADIUS = 880;
const HOME = { raDeg: 270, decDeg: 66.56, fov: 58 };
const MIN_FOV = 4;
const MAX_FOV = 95;
const TARGET_FOV = 14;
const CLOSE_UP_FOV = 24;
const ZOOM_IN = 0.55;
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

const STAR_STYLES = [
  ['A/F', '#cfe4ff', '#7bb4ff', 0.40, 0.13, 1,  0.19, 1.43],
  ['G',   '#fff1cc', '#f5b856', 0.55, 0.21, 2, -0.30, 1.55],
  ['K',   '#ffd399', '#e87a38', 0.66, 0.26, 4, -0.55, 1.68],
  ['M',   '#ffb088', '#c93f2b', 0.76, 0.31, 6, -0.72, 1.80],
];
const MAX_SPOTS = 8;
const TAU = Math.PI * 2;
const periodDays = target => Number.isFinite(target?.period_days) && target.period_days > 0 ? target.period_days : null;
const depthPpm = target => Number.isFinite(target?.depth_ppm) && target.depth_ppm >= 0 && target.depth_ppm <= 1e6
  ? target.depth_ppm : null;
const starKey = target => target?.tic ?? target?.slug ?? target?.name ?? target?.target ?? '';

function hashSeed(value) {
  let hash = 2166136261;
  for (const char of String(value)) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return hash >>> 0;
}

function seededRandom(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function starProfileFor(target = {}) {
  target ??= {};
  const magnitude = Number.isFinite(target.tmag) ? target.tmag : 10;
  const seed = hashSeed(starKey(target));
  const random = seededRandom(seed);
  // Apparent magnitude supplies a small bias to the visual palette.
  const choice = clamp(Math.floor(random() * STAR_STYLES.length + clamp((magnitude - 10) * 0.10, -0.5, 0.5)), 0, 3);
  const [spectralClass, coreColor, limbColor, limb, grain, count, activity, spread] = STAR_STYLES[choice];
  const radiusScale = clamp(1.04 - choice * 0.047 + (random() - 0.5) * 0.24, 0.78, 1.16);
  const limbDarkening = limb + (random() - 0.5) * 0.12;
  const granulation = grain * (0.85 + random() * 0.30);
  const spotActivity = activity * (0.88 + random() * 0.24);
  const coronaSpread = spread + random() * 0.16;
  const spotCount = count + Math.floor(random() * 3);
  const spots = Array.from({ length: spotCount }, (_, i) => {
    const longitude = i * TAU / spotCount + random() * 0.9;
    const latitude = (random() - 0.5) * 1.25;
    const radius = (0.09 + 0.12 * random()) * (0.73 + choice * 0.16);
    return {
      x: Math.sin(longitude) * Math.cos(latitude), y: Math.sin(latitude),
      z: Math.cos(longitude) * Math.cos(latitude), radius,
    };
  });
  const depth = depthPpm(target);
  return {
    seed, spectralClass, coreColor, limbColor, radiusScale, limbDarkening, granulation, spots, spotCount, spotActivity,
    coronaColor: limbColor, coronaSpread, depth, certainty: companionCertaintyFor(target),
    companionRadiusRatio: depth === null ? 0.11 : clamp(Math.sqrt(depth / 1e6), 0.04, 0.34),
    orbitSeconds: clamp(5.5 + 2.65 * Math.log1p(periodDays(target) ?? 8), 5.5, 19),
  };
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
    getState: () => ({ raDeg, decDeg, fov, goalFov, direction: direction.slice(), moving: moving() }),
    flyTo(ra, dec, fov) {
      aim(ra, dec, false);
      setFov(fov);
    },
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
  uniform float closeUpOpacity;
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
    float opacity = max(max(border * 0.83, dot * 0.65), max(pulse, pin));
    gl_FragColor = vec4(markerColor, opacity * (1.0 - selected * closeUpOpacity));
  }
`;

const SPHERE_VERTEX = `
  varying vec3 surfaceNormal;
  varying vec3 viewNormal;
  varying vec3 viewPosition;
  void main() {
    surfaceNormal = normal;
    viewNormal = normalMatrix * normal;
    vec4 point = modelViewMatrix * vec4(position, 1.0);
    viewPosition = -point.xyz;
    gl_Position = projectionMatrix * point;
  }
`;

const PHOTOSPHERE_FRAGMENT = `
  uniform vec3 coreColor;
  uniform vec3 limbColor;
  uniform float contrast;
  uniform float limbPower;
  uniform float spotActivity;
  uniform vec4 spots[${MAX_SPOTS}];
  uniform float spin;
  uniform float time;
  uniform float opacity;
  varying vec3 surfaceNormal;
  varying vec3 viewNormal;
  varying vec3 viewPosition;

  float hash(vec3 cell) {
    cell = fract(cell * 0.3183099 + vec3(0.1, 0.2, 0.3)) * 17.0;
    return fract(cell.x * cell.y * cell.z * (cell.x + cell.y + cell.z));
  }
  float noise(vec3 point) {
    vec3 cell = floor(point);
    vec3 f = fract(point);
    f *= f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(cell), hash(cell + vec3(1,0,0)), f.x),
          mix(hash(cell + vec3(0,1,0)), hash(cell + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(cell + vec3(0,0,1)), hash(cell + vec3(1,0,1)), f.x),
          mix(hash(cell + vec3(0,1,1)), hash(cell + vec3(1,1,1)), f.x), f.y), f.z);
  }

  void main() {
    vec3 n = normalize(surfaceNormal);
    float c = cos(spin), s = sin(spin);
    vec3 rotating = vec3(c * n.x - s * n.z, n.y, s * n.x + c * n.z);
    float cells = noise(rotating * 31.0 + vec3(0.0, time * 0.34, 0.0));
    float textureValue = 0.69 * cells + 0.31 * noise(rotating * 69.0 - vec3(time * 0.22, 0.0, 0.0));
    float spotsValue = 0.0;
    for (int i = 0; i < ${MAX_SPOTS}; ++i) {
      float edge = spots[i].w;
      float alignment = dot(rotating, spots[i].xyz);
      spotsValue = max(spotsValue, smoothstep(edge, edge + max(0.0001, (1.0 - edge) * 0.48), alignment));
    }
    float mu = max(0.0, dot(normalize(viewNormal), normalize(viewPosition)));
    float limb = pow(mu, limbPower);
    vec3 color = mix(limbColor, coreColor, 0.10 + 0.90 * limb);
    color *= (0.52 + 0.48 * limb) * (1.0 + contrast * (textureValue - 0.5) * 3.0);
    color *= 1.0 + spotActivity * spotsValue;
    color += limbColor * (0.14 * pow(1.0 - mu, 7.0));
    gl_FragColor = vec4(color, opacity);
  }
`;

const CORONA_VERTEX = `
  varying vec2 haloPosition;
  void main() {
    haloPosition = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CORONA_FRAGMENT = `
  uniform vec3 tint;
  uniform float opacity;
  uniform float time;
  varying vec2 haloPosition;
  void main() {
    float radius = length(haloPosition);
    float angle = atan(haloPosition.y, haloPosition.x);
    float rays = 0.84 + 0.10 * sin(11.0 * angle + 22.0 * radius + time * 0.37)
                      + 0.06 * sin(23.0 * angle - time * 0.26);
    float halo = rays * exp(-6.0 * radius * radius) * (1.0 - smoothstep(0.60, 1.0, radius));
    gl_FragColor = vec4(tint, opacity * halo);
  }
`;

const COMPANION_FRAGMENT = `
  uniform vec3 lightDirection;
  uniform vec3 rimColor;
  uniform float opacity;
  uniform float outlineOnly;
  varying vec3 surfaceNormal;
  varying vec3 viewNormal;
  varying vec3 viewPosition;
  void main() {
    float day = dot(normalize(surfaceNormal), lightDirection);
    float mu = max(0.0, dot(normalize(viewNormal), normalize(viewPosition)));
    float crescent = smoothstep(-0.18, 0.40, day);
    vec3 color = vec3(0.018, 0.027, 0.044) + rimColor * (0.17 * max(day, 0.0)
      + (0.07 + 0.50 * crescent) * pow(1.0 - mu, 3.0));
    color = mix(color, rimColor * (0.57 + 0.43 * crescent), outlineOnly);
    float coverage = mix(1.0, 1.0 - smoothstep(0.22, 0.68, mu), outlineOnly);
    gl_FragColor = vec4(color, opacity * coverage);
  }
`;

const ORBIT_RADIUS = 2.7;
const ORBIT_TILT = 0.105;
const ORBIT_ROLL = -0.14;
const SYSTEM_DISTANCE = SKY_RADIUS - 24;
const phaseAt = (profile, seconds) => (seconds / profile.orbitSeconds + 0.5) % 1 - 0.5;
const starSpin = seconds => seconds * 0.31;

function orbitPosition(phase) {
  const angle = phase * TAU;
  const x = ORBIT_RADIUS * Math.sin(angle);
  const y = ORBIT_RADIUS * Math.sin(ORBIT_TILT) * Math.cos(angle);
  return [
    x * Math.cos(ORBIT_ROLL) - y * Math.sin(ORBIT_ROLL),
    x * Math.sin(ORBIT_ROLL) + y * Math.cos(ORBIT_ROLL),
    ORBIT_RADIUS * Math.cos(ORBIT_TILT) * Math.cos(angle),
  ];
}

function buildCloseUpSystem(three, camera, fade) {
  const group = new three.Group();
  group.name = 'Simulated target system';
  group.visible = false;
  const opacity = { value: 0 };
  const time = { value: 0 };
  const shader = (name, geometry, vertexShader, fragmentShader, uniforms, settings, order) => {
    const material = new three.ShaderMaterial({
      vertexShader, fragmentShader, uniforms: { opacity, ...uniforms }, transparent: true,
      ...settings,
    });
    const mesh = new three.Mesh(geometry, material);
    mesh.name = name;
    mesh.renderOrder = order;
    group.add(mesh);
    return mesh;
  };
  const tint = () => ({ value: new three.Color() });
  const photosphere = shader('Simulated host star', new three.SphereGeometry(1, 64, 40),
    SPHERE_VERTEX, PHOTOSPHERE_FRAGMENT, {
      coreColor: tint(), limbColor: tint(), contrast: { value: 0 }, limbPower: { value: 0 }, spotActivity: { value: 0 },
      spots: { value: Array.from({ length: MAX_SPOTS }, () => new three.Vector4(0, 0, 0, 1)) },
      spin: { value: 0 }, time,
    }, {}, 7);
  const corona = shader('Stellar corona', new three.PlaneGeometry(2, 2), CORONA_VERTEX, CORONA_FRAGMENT,
    { tint: tint(), time }, { blending: three.AdditiveBlending, depthWrite: false }, 5);
  corona.position.z = -1.02;
  const orbitGeometry = new three.BufferGeometry().setFromPoints(
    Array.from({ length: 97 }, (_, i) => new three.Vector3(...orbitPosition((i % 96) / 96))));
  const orbitMaterial = new three.LineDashedMaterial({
    color: 0x83bdd0, transparent: true, opacity: 0, depthWrite: false,
    dashSize: 0.16, gapSize: 0,
  });
  const orbit = new three.LineLoop(orbitGeometry, orbitMaterial);
  orbit.computeLineDistances();
  orbit.name = 'Simulated companion orbit';
  orbit.renderOrder = 6;
  group.add(orbit);
  const companion = shader('Simulated transiting companion', new three.SphereGeometry(1, 36, 24),
    SPHERE_VERTEX, COMPANION_FRAGMENT, {
      lightDirection: { value: new three.Vector3() }, rimColor: tint(), opacity: { value: 0 }, outlineOnly: { value: 0 },
    }, { depthWrite: false }, 8);

  const starUniforms = photosphere.material.uniforms;
  const planetUniforms = companion.material.uniforms;
  let profile;
  return {
    group,
    update(model, fov, phase, seconds) {
      const fadeFraction = model ? clamp((CLOSE_UP_FOV - fov) / (CLOSE_UP_FOV - TARGET_FOV), 0, 1) : 0;
      opacity.value = fadeFraction ** 2 * (3 - 2 * fadeFraction);
      const certainty = model?.profile.certainty;
      group.visible = opacity.value > 0;
      companion.visible = group.visible && certainty.showCompanion;
      orbit.visible = group.visible && certainty.showOrbit;
      planetUniforms.opacity.value = opacity.value * (certainty?.opacity ?? 0);
      orbitMaterial.opacity = opacity.value * (certainty?.orbitOpacity ?? 0);
      fade.value = model?.dimMarker ? opacity.value : 0;
      if (!group.visible) return false;
      const { target } = model;
      if (profile !== model.profile) {
        profile = model.profile;
        // Shader colors are written in the same display space as the sky point shaders.
        starUniforms.coreColor.value.setStyle(profile.coreColor, three.LinearSRGBColorSpace);
        starUniforms.limbColor.value.setStyle(profile.limbColor, three.LinearSRGBColorSpace);
        starUniforms.contrast.value = profile.granulation;
        starUniforms.limbPower.value = profile.limbDarkening;
        starUniforms.spotActivity.value = profile.spotActivity;
        for (const [i, spot] of starUniforms.spots.value.entries()) {
          const location = profile.spots[i];
          if (location) spot.set(location.x, location.y, location.z, Math.cos(location.radius));
          else spot.set(0, 0, 0, 1);
        }
        corona.material.uniforms.tint.value.setStyle(profile.coronaColor, three.LinearSRGBColorSpace);
        corona.scale.setScalar(profile.coronaSpread);
        planetUniforms.rimColor.value.copy(starUniforms.limbColor.value);
        planetUniforms.outlineOnly.value = Number(Boolean(certainty.outlineOnly));
        companion.scale.setScalar(profile.companionRadiusRatio);
        orbitMaterial.gapSize = certainty.dashedOrbit ? 0.10 : 0;
      }
      group.position.set(...icrsToUnitVector(target.ra_deg, target.dec_deg)).multiplyScalar(SYSTEM_DISTANCE);
      group.lookAt(camera.position);
      const zoom = Math.tan(fov * DEG / 2) / Math.tan(TARGET_FOV * DEG / 2);
      const fit = Math.min(1, camera.aspect / 0.84);
      group.scale.setScalar(12 * profile.radiusScale * zoom ** 0.36 * fit);
      time.value = seconds;
      starUniforms.spin.value = starSpin(seconds);
      if (companion.visible) {
        companion.position.set(...orbitPosition(phase));
        planetUniforms.lightDirection.value.copy(companion.position).normalize().negate();
      }
      return true;
    },
  };
}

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
const FILTER_TIERS = ['T0', 'T1', 'T2', 'T3', 'closed'];
const markerTier = target => /^(?:closed|reject(?:ed)?)(?:$|[ _-])/i.test(target.disposition ?? '')
  ? 'closed' : target.tier;
const cupolaTargetKey = target => target.slug != null || Number.isSafeInteger(target.tic) && target.tic > 0
  ? targetIdentity(target) : null;
const sameTarget = (a, b) => a === b || Boolean(a && b && (
  cupolaTargetKey(a) !== null ? cupolaTargetKey(a) === cupolaTargetKey(b) :
    a.name != null && a.name === b.name && a.batch === b.batch));

function targetRoster(targets) {
  if (!Array.isArray(targets)) return [];
  const groups = new Map();
  for (const target of targets.filter(targetCoordinates)) {
    const key = cupolaTargetKey(target) ?? target;
    const rows = groups.get(key) ?? [];
    rows.push(target);
    groups.set(key, rows);
  }
  return Array.from(groups.values(), rows => {
    const recorded = rows.filter(row => !row.workerOnly);
    const eligible = recorded.length ? recorded : rows;
    return eligible.length === 1 ? eligible[0] : deduplicateTargets(eligible)[0];
  });
}

export function cupolaMarkers(targets, workers, tierFilter) {
  return [
    ...targetRoster(targets).filter(target => !tierFilter || tierFilter.has(markerTier(target)))
      .map(target => ({ target })),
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
  [-0.88, -0.96], [0.88, -0.96], [0.985, -0.78], [0.985, 0.78],
  [0.88, 0.96], [-0.88, 0.96], [-0.985, 0.78], [-0.985, -0.78],
];
const BEZEL_FOV = 58;
const BEZEL_DISTANCE = 3.4;

function buildBezel(three) {
  const frame = new three.Group();
  frame.name = 'Cupola deck';
  const metal = (color, roughness, metalness) =>
    new three.MeshStandardMaterial({ color, roughness, metalness, side: three.DoubleSide });
  const bulkhead = metal(0x33434f, 0.61, 0.32);
  const chamfer = metal(0x637781, 0.42, 0.55);
  const gasket = metal(0x101a20, 0.82, 0.18);
  const console = metal(0x435762, 0.56, 0.36);
  const rail = metal(0x73838a, 0.36, 0.64);
  const amber = new three.MeshBasicMaterial({ color: 0xffbb68 });
  const cyan = new three.MeshBasicMaterial({ color: 0x63cfd6 });
  const glazing = new three.MeshBasicMaterial({
    color: 0x8ce2ec, opacity: 0.075, transparent: true, depthWrite: false, side: three.DoubleSide,
  });
  const mesh = (name, geometry, material) => {
    const part = new three.Mesh(geometry, material);
    part.name = name;
    frame.add(part);
    return part;
  };
  // Lay out the layers in screen proportions at the deck's home distance.
  const at = (x, y, scale, z) => {
    const projection = scale * (1 - z / BEZEL_DISTANCE);
    return [x * projection, y * projection, z];
  };
  const band = (name, inner, outer, material) => {
    const vertices = [], indices = [];
    const count = OPENING.length;
    for (const [scale, depth] of [inner, outer]) {
      for (const [x, y] of OPENING) vertices.push(...at(x, y, scale, depth));
    }
    for (let i = 0; i < count; i++) {
      const next = (i + 1) % count;
      indices.push(i, next, i + count, next, next + count, i + count);
    }
    const geometry = setAttributes(three, new three.BufferGeometry(), { position: [vertices, 3] });
    geometry.setIndex(indices);
    const faces = geometry.toNonIndexed();
    geometry.dispose();
    faces.computeVertexNormals();
    mesh(name, faces, material);
  };
  const box = (name, material, size, position, tilt = 0) => {
    const part = mesh(name, new three.BoxGeometry(...size), material);
    part.position.set(...position);
    part.rotation.x = tilt;
    return part;
  };
  const beam = (name, material, from, to, width, depth) => {
    const start = new three.Vector3(...from);
    const delta = new three.Vector3(...to).sub(start);
    const length = delta.length();
    const part = box(name, material, [width, length, depth], start.addScaledVector(delta, 0.5).toArray());
    part.quaternion.setFromUnitVectors(new three.Vector3(0, 1, 0), delta.normalize());
  };
  band('Panoramic glass rim', [0.978, -0.23], [0.988, -0.23], glazing);
  band('Panoramic window gasket', [0.988, -0.23], [0.995, -0.19], gasket);
  band('Panoramic window chamfer', [0.995, -0.19], [1.012, -0.11], chamfer);
  band('Panoramic window flange', [1.012, -0.11], [1.023, -0.08], bulkhead);
  band('Observation pane glass rims', [1.021, 0.12], [1.030, 0.12], glazing);
  band('Observation pane gaskets', [1.030, 0.12], [1.040, 0.17], gasket);
  band('Inner bulkhead chamfer', [1.040, 0.17], [1.069, 0.30], chamfer);
  band('Inner bulkhead walls', [1.069, 0.30], [1.45, 0.62], bulkhead);

  for (const [x, y] of OPENING) {
    beam('Radial mullion', gasket, at(x, y, 0.992, -0.19), at(x, y, 1.10, 0.28), 0.032, 0.05);
    beam('Mullion face', console, at(x, y, 1.002, -0.16), at(x, y, 1.10, 0.31), 0.022, 0.04);
    beam('Instrument trim', cyan, at(x, y, 1.006, -0.07), at(x, y, 1.035, 0.10), 0.004, 0.012);
  }

  box('Angled console sill', console, [1.76, 0.052, 0.22], [0, -0.942, 0.18], 0.40);
  box('Grab rail recess', gasket, [1.47, 0.035, 0.09], [0, -0.925, 0.22], 0.31);
  box('Sill leading edge', chamfer, [1.78, 0.017, 0.06], [0, -0.934, 0.28], 0.31);
  const handle = mesh('Cylindrical grab rail', new three.CylinderGeometry(0.010, 0.012, 1.34, 16), rail);
  handle.rotation.z = Math.PI / 2;
  handle.position.set(0, -0.892, 0.26);
  for (const x of [-0.64, 0, 0.64]) {
    box('Grab rail mounting bracket', chamfer, [0.034, 0.034, 0.079], [x, -0.904, 0.235]);
  }
  for (const x of [-0.465, -0.16, 0.16, 0.465]) {
    box('Recessed lamp housing', gasket, [0.25, 0.012, 0.012], [x, -0.936, 0.145], 0.31);
    box('Amber strip lamp', amber, [0.206, 0.004, 0.007], [x, -0.930, 0.154], 0.31);
  }
  const bounce = new three.PointLight(0xffaf66, 2.6, 3.6);
  bounce.position.set(0, -0.61, 1.05);
  frame.add(bounce);
  return frame;
}

function addElement(parent, tag, properties, styles) {
  const element = parent.ownerDocument.createElement(tag);
  Object.assign(element, properties);
  Object.assign(element.style, styles);
  parent.append(element);
  return element;
}

function makeHud(root, listen, close, slew, toggle, toggleTier) {
  const panel = {
    position: 'absolute', display: 'flex', flexWrap: 'wrap', alignItems: 'center',
    gap: '6px 12px', maxWidth: '92%', pointerEvents: 'none',
  };
  const buttonStyle = {
    padding: '6px 9px', cursor: 'pointer', font: 'inherit', pointerEvents: 'auto', letterSpacing: '.04em',
  };
  const button = (parent, text, action, styles) => {
    const control = addElement(parent, 'button', {
      className: 'cl-cupola-hud-button', type: 'button', textContent: text,
    }, { ...buttonStyle, ...styles });
    listen(control, 'click', action);
    return control;
  };
  const top = addElement(root, 'div', {}, { ...panel, top: 'clamp(12px, 5vh, 54px)', left: '5%' });
  const exit = button(top, '2D DECK', close);
  const camera = addElement(top, 'output', {}, { color: '#d2e6e8', letterSpacing: '.07em' });
  camera.setAttribute('aria-live', 'off');
  const picker = addElement(top, 'select', {className: 'cl-cupola-picker'}, buttonStyle);
  picker.setAttribute('aria-label', 'Cupola target');
  const tierGroup = addElement(top, 'div', { className: 'cl-cupola-tiers' }, {
    display: 'flex', gap: '4px', flexWrap: 'wrap',
  });
  tierGroup.setAttribute('role', 'group');
  tierGroup.setAttribute('aria-label', 'Recorded marker tiers');
  const tierButtons = new Map();
  for (const tier of FILTER_TIERS) {
    const control = button(tierGroup, tier === 'closed' ? 'Closed' : tier, () => toggleTier(tier), {
      borderRadius: '999px', padding: '4px 8px',
    });
    control.dataset.tier = tier;
    tierButtons.set(tier, control);
  }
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
  return { top, exit, camera, toggles, tierButtons, picker, tooltip, pinned, status };
}

const MISSING = '—';
const TIERS = ['T0', 'T1', 'T2', 'T3', 'T4'];
const signed = value => value < 0 || Object.is(value, -0) ? '−' : '+';
const targetName = target => target.name || target.slug || (target.tic != null ? `TIC ${target.tic}` : MISSING);

function batchBadge(batch) {
  const lane = batchLaneKind(batch);
  const suffix = /-b(\d+)$/.exec(batch ?? '');
  if (lane === 't2_triage') return { text: '[T2→T3]', shard: 'triage' };
  if (lane === 't1_recovery' && suffix) return { text: `[R${Number(suffix[1])}]`, shard: 'recovery' };
  if (!suffix) return { text: batch ? `[${batch}]` : MISSING };
  const number = Number(suffix[1]);
  return number >= 100 ? { text: `[C${number - 100}]`, shard: 'colab' } :
    { text: `[${suffix[1].padStart(2, '0')}]`, shard: 'cloud' };
}

function targetLabel(target) {
  return [target.batch && batchBadge(target.batch).text, targetName(target), target.tier].filter(Boolean).join(' ');
}

function sexagesimal(value, hours = false) {
  const tenths = Math.round(Math.abs(value) * 36000);
  const leading = Math.floor(tenths / 36000) % (hours ? 24 : 360);
  const minutes = Math.floor(tenths / 600) % 60;
  const seconds = (tenths % 600 / 10).toFixed(1).padStart(4, '0');
  const pair = value => String(value).padStart(2, '0');
  return hours ? `${pair(leading)}ʰ${pair(minutes)}ᵐ${seconds}ˢ` :
    `${signed(value)}${pair(leading)}°${pair(minutes)}′${seconds}″`;
}

const PLOT_PHASE_LIMIT = 0.15;
const depthLabel = depth => `${depth} ppm (${Number((depth / 1000).toPrecision(15))} ppt)`;

function transitContact(radius) {
  const impact = ORBIT_RADIUS * Math.sin(ORBIT_TILT);
  return Math.asin(Math.sqrt((radius ** 2 - impact ** 2) / (ORBIT_RADIUS ** 2 - impact ** 2))) / TAU;
}

function fillDisk(ctx, x, y, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fill();
}

function drawTransitCurve(ctx, width, height, profile, phase) {
  const left = 43, right = width - 14, baseline = 14, bottom = height - 19;
  const full = transitContact(1 - profile.companionRadiusRatio);
  const edge = transitContact(1 + profile.companionRadiusRatio);
  const span = Math.max(2000, profile.depth * 1.20);
  const x = p => left + (p + PLOT_PHASE_LIMIT) / (2 * PLOT_PHASE_LIMIT) * (right - left);
  const y = ppm => baseline + ppm / span * (bottom - baseline);
  const depthAt = p => profile.depth * clamp((edge - Math.abs(p)) / (edge - full), 0, 1);

  ctx.strokeStyle = '#325565';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left, baseline);
  ctx.lineTo(right, baseline);
  ctx.moveTo(left, 7);
  ctx.lineTo(left, bottom);
  ctx.lineTo(right, bottom);
  ctx.stroke();
  ctx.fillStyle = '#b4cbd3';
  ctx.font = '10px ui-monospace, monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText('1.000', 6, baseline);
  ctx.textAlign = 'center';
  if (width > 180) ctx.fillText('Orbital phase', x(0), height - 8);
  ctx.textAlign = 'left';
  ctx.fillText('−0.15', left, height - 8);
  ctx.textAlign = 'right';
  ctx.fillText('+0.15', right, height - 8);
  if (profile.depth > 0 && y(profile.depth) - baseline > 13) {
    ctx.fillText((1 - profile.depth / 1e6).toFixed(profile.depth < 1000 ? 4 : 3), left - 4, y(profile.depth));
  }
  const random = seededRandom(profile.seed);
  for (let i = 0; i < 38; i++) {
    const p = ((i + random()) / 38 * 2 - 1) * PLOT_PHASE_LIMIT;
    const scatter = (random() - 0.5) * 0.12 * span;
    fillDisk(ctx, x(p), y(depthAt(p) + scatter), 1.15, '#528795');
  }
  ctx.strokeStyle = '#8be5ea';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(left, baseline);
  for (const p of [-edge, -full, full, edge, PLOT_PHASE_LIMIT]) ctx.lineTo(x(p), y(depthAt(p)));
  ctx.stroke();
  if (Math.abs(phase) <= PLOT_PHASE_LIMIT) {
    ctx.strokeStyle = '#a68554';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x(phase), 5);
    ctx.lineTo(x(phase), bottom);
    ctx.stroke();
    fillDisk(ctx, x(phase), y(depthAt(phase)), 2.8, '#ffcf85');
  }
}

function drawScanWaveform(ctx, width, height, seconds) {
  const middle = height / 2;
  ctx.strokeStyle = '#325565';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(8, middle);
  ctx.lineTo(width - 8, middle);
  ctx.stroke();
  ctx.strokeStyle = '#8be5ea';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i <= 100; i++) {
    const x = i / 100;
    const t = x * TAU - seconds * 2;
    const wave = Math.sin(7 * t) * (0.28 + 0.72 * Math.sin(1.6 * t) ** 2) + 0.16 * Math.sin(19 * t);
    ctx.lineTo(8 + x * (width - 16), middle + wave * height * 0.29);
  }
  ctx.stroke();
}

function drawSystemDiagram(ctx, width, height, profile, phase, seconds) {
  const cx = width / 2, cy = height / 2;
  const radius = Math.min(height * 0.37, width / 7) * profile.radiusScale;
  const { certainty } = profile;
  const [x, y, z] = orbitPosition(phase);
  const companion = () => {
    const dx = cx + radius * x, dy = cy - radius * y;
    const size = radius * profile.companionRadiusRatio;
    paintModeledCompanion(ctx, dx, dy, size, certainty,
      { fill: '#071018', rim: profile.limbColor, lightAngle: Math.atan2(cy - dy, cx - dx) });
  };
  if (certainty.showCompanion) {
    const glowRadius = radius * profile.coronaSpread;
    const glow = ctx.createRadialGradient?.(cx, cy, radius * 0.90, cx, cy, glowRadius);
    if (glow) {
      glow.addColorStop(0, `${profile.coronaColor}81`);
      glow.addColorStop(0.36, `${profile.coronaColor}28`);
      glow.addColorStop(1, `${profile.coronaColor}00`);
      fillDisk(ctx, cx, cy, glowRadius, glow);
    }
  }

  if (certainty.showOrbit) {
    ctx.save();
    ctx.globalAlpha = certainty.orbitOpacity;
    ctx.strokeStyle = '#83bdd0';
    ctx.lineWidth = 1;
    ctx.setLineDash?.(certainty.dashedOrbit ? [3, 4] : []);
    ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const [px, py] = orbitPosition(i / 64);
      ctx.lineTo(cx + radius * px, cy - radius * py);
    }
    ctx.stroke();
    ctx.restore();
  }
  if (certainty.showCompanion && z < 0) companion();

  const star = ctx.createRadialGradient?.(cx, cy, 0, cx, cy, radius);
  star?.addColorStop(0, profile.coreColor);
  star?.addColorStop(Math.pow(0.74, profile.limbDarkening), profile.coreColor);
  star?.addColorStop(1, profile.limbColor);
  fillDisk(ctx, cx, cy, radius, star ?? profile.coreColor);
  ctx.save();
  ctx.clip();
  const spin = starSpin(seconds), c = Math.cos(spin), s = Math.sin(spin);
  ctx.fillStyle = profile.spotActivity > 0 ? '#fff' : '#401008';
  for (const spot of profile.spots) {
    const facing = c * spot.z - s * spot.x;
    if (facing <= 0) continue;
    const sx = c * spot.x + s * spot.z;
    const size = spot.radius * radius;
    ctx.globalAlpha = Math.abs(profile.spotActivity) * facing;
    ctx.beginPath();
    const spotX = cx + sx * radius, spotY = cy - spot.y * radius;
    if (ctx.ellipse) ctx.ellipse(spotX, spotY, size * facing, size, Math.atan2(-spot.y, sx), 0, TAU);
    else ctx.arc(spotX, spotY, size * facing, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  if (certainty.showCompanion && z >= 0) companion();
}

function makeBrieferVisuals(panel) {
  const section = addElement(panel, 'section', { className: 'cl-cupola-briefer-visuals', hidden: true });
  section.setAttribute('aria-label', 'Target diagrams');
  const diagram = name => {
    const figure = addElement(section, 'figure', { className: 'cl-cupola-briefer-diagram' });
    const canvas = addElement(figure, 'canvas', { className: `cl-cupola-briefer-${name}` });
    canvas.setAttribute('role', 'img');
    const caption = addElement(figure, 'figcaption', { className: 'cl-cupola-briefer-model-note' });
    const ctx = canvas.getContext?.('2d');
    return { figure, canvas, caption, ctx };
  };
  const curve = diagram('curve'), system = diagram('system');
  let profile, scanning;
  const draw = ({ canvas, ctx }, plot, ...args) => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!ctx || width < 90 || height < 44) return;
    const ratio = Math.min(canvas.ownerDocument.defaultView.devicePixelRatio || 1, 2);
    const pixelsWide = Math.round(width * ratio), pixelsHigh = Math.round(height * ratio);
    if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
    if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
    ctx.setTransform(pixelsWide / width, 0, 0, pixelsHigh / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    plot(ctx, width, height, ...args);
  };
  return {
    update(model, worker) {
      const next = model?.profile;
      const scan = Boolean(worker && !next);
      if (next === profile && scan === scanning) return;
      profile = next;
      scanning = scan;
      const certainty = profile?.certainty;
      const hasDepth = certainty?.showCompanion && profile.depth !== null;
      section.hidden = !profile && !scanning;
      curve.figure.hidden = !hasDepth && !scanning;
      system.figure.hidden = !profile;
      const curveLabel = scanning ? 'Live scan · simulated waveform' :
        hasDepth ? `Transit model · ${depthLabel(profile.depth)}` : '';
      let modelLabel = '';
      if (profile) {
        const host = `Visual model · ${profile.spectralClass}-type`;
        const assumed = profile.depth === null ? ' (assumed)' : '';
        modelLabel = certainty.showCompanion ?
          `${host} / Rp/R★ ≈ ${profile.companionRadiusRatio.toFixed(2)}${assumed} · ${certainty.label}` :
          `${host} · ${certainty.status} (no companion)`;
      }
      curve.caption.textContent = curveLabel;
      system.caption.textContent = modelLabel;
      curve.canvas.setAttribute('aria-label', hasDepth ? `${curveLabel}. Normalized flux versus orbital phase.` : curveLabel);
      system.canvas.setAttribute('aria-label', system.caption.textContent);
    },
    draw(phase, seconds, scanTime) {
      if (panel.hidden || section.hidden) return false;
      if (scanning) draw(curve, drawScanWaveform, scanTime);
      else if (!curve.figure.hidden) draw(curve, drawTransitCurve, profile, phase);
      if (!system.figure.hidden) draw(system, drawSystemDiagram, profile, phase, seconds);
      return true;
    },
  };
}

function makeBriefer(root, listen, actions) {
  const panel = addElement(root, 'aside', { className: 'cl-cupola-briefer', hidden: true });
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', 'Target briefer');
  const head = addElement(panel, 'div', { className: 'cl-cupola-briefer-head' });
  const title = addElement(head, 'h2', { className: 'cl-cupola-briefer-title' });
  const close = addElement(head, 'button', {
    className: 'cl-cupola-briefer-close', type: 'button', textContent: '×',
  });
  close.setAttribute('aria-label', 'Close target briefer');
  listen(close, 'click', actions.close);

  const meta = addElement(panel, 'div', { className: 'cl-cupola-briefer-meta' });
  const badge = addElement(meta, 'span', { className: 'cl-cupola-briefer-badge' });
  const coords = addElement(panel, 'div', { className: 'cl-cupola-briefer-coords' });
  const sexagesimalCoords = addElement(coords, 'div');
  const decimalCoords = addElement(coords, 'div');
  const gates = addElement(panel, 'ol', { className: 'cl-cupola-briefer-tiers' });
  gates.setAttribute('aria-label', 'Earned tiers');
  const tiers = TIERS.map(textContent => addElement(gates, 'li', { textContent }));
  const grid = addElement(panel, 'dl', { className: 'cl-cupola-briefer-grid' });
  const stats = {};
  for (const [key, label] of Object.entries({
    tic: 'TIC ID', tmag: 'Tmag', period: 'Period', depth: 'Depth', snr: 'SNR', lane: 'Worker lane',
  })) {
    const item = addElement(grid, 'div', { className: 'cl-cupola-briefer-stat' });
    addElement(item, 'dt', { textContent: label });
    stats[key] = { item, value: addElement(item, 'dd') };
  }
  const status = addElement(panel, 'p', { className: 'cl-cupola-briefer-status' });
  const trail = addElement(panel, 'div', { className: 'cl-cupola-briefer-trail', hidden: true }, {
    color: 'var(--cl-cupola-mint, #baf0de)', overflowWrap: 'anywhere',
  });
  trail.setAttribute('aria-label', 'Tier transition history');
  const visuals = makeBrieferVisuals(panel);
  const controls = addElement(panel, 'div', { className: 'cl-cupola-briefer-actions' });
  const buttons = {};
  for (const [key, textContent] of Object.entries({
    zoomIn: 'Zoom In', zoomOut: 'Zoom Out', center: 'Center', prev: 'Prev', next: 'Next', unpin: 'Unpin',
  })) {
    buttons[key] = addElement(controls, 'button', { type: 'button', textContent });
    listen(buttons[key], 'click', actions[key]);
  }
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'wheel']) {
    listen(panel, type, event => event.stopPropagation());
  }
  const metric = (value, unit = '') => Number.isFinite(value) ? `${value}${unit}` : MISSING;

  return { panel, close, visuals, update({target, worker}, prev, next, hasPinned) {
    const row = worker ?? target;
    title.textContent = worker ? worker.target || MISSING : targetName(target);
    const { text, shard } = batchBadge(row.batch ?? row.cycle);
    badge.textContent = text;
    badge.style.color = shard === 'triage' ? 'var(--cl-cupola-gold, #ffd181)' : '';
    if (shard) badge.dataset.shard = shard;
    else delete badge.dataset.shard;
    const {ra_deg, dec_deg} = row;
    sexagesimalCoords.textContent = `α ${sexagesimal(ra_deg / 15, true)}   δ ${sexagesimal(dec_deg)}`;
    decimalCoords.textContent = `ICRS ${ra_deg.toFixed(5)}° / ${signed(dec_deg)}${Math.abs(dec_deg).toFixed(5)}°`;
    gates.hidden = Boolean(worker);
    const earned = TIERS.indexOf(row.tier);
    for (const [index, tier] of tiers.entries()) {
      tier.className = index < earned ? 'reached' : index === earned ? 'current' : 'unreached';
      if (index === earned) tier.setAttribute('aria-current', 'step');
      else tier.removeAttribute('aria-current');
    }
    const values = {
      tic: metric(row.tic),
      tmag: metric(row.tmag, ' mag'),
      period: metric(row.period_days, ' d'),
      depth: Number.isFinite(row.depth_ppm) ? depthLabel(row.depth_ppm) : MISSING,
      snr: metric(row.snr),
      lane: metric(worker?.lane),
    };
    for (const [key, { item, value }] of Object.entries(stats)) {
      item.hidden = key === 'lane' ? !worker : Boolean(worker) && values[key] === MISSING;
      value.textContent = values[key];
    }
    status.textContent = worker ? worker.stage || MISSING : target.disposition || target.status || MISSING;
    const transitions = worker ? [] : target.transitions ?? [];
    const history = transitions.length ? transitions : !worker && row.prior_tier && row.prior_tier !== row.tier
      ? [{ from_tier: row.prior_tier, to_tier: row.tier, disposition: row.disposition }] : [];
    const steps = history.map(({ from_tier, to_tier, disposition }) =>
      `${from_tier} → ${to_tier}${disposition ? ` · ${disposition}` : ''}`);
    const lines = JSON.stringify(steps);
    if (trail.dataset.steps !== lines) {
      trail.dataset.steps = lines;
      trail.replaceChildren();
      for (const textContent of steps) addElement(trail, 'div', { textContent });
    }
    trail.hidden = steps.length === 0;
    buttons.prev.disabled = !prev;
    buttons.next.disabled = !next;
    buttons.unpin.disabled = !hasPinned;
  } };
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
  let closeUp, simulation;
  let targets = targetRoster(options.targets);
  let workers = Array.isArray(options.workers) ? options.workers : [];
  let tierFilter = new Set(options.tierFilter ?? FILTER_TIERS);
  let markers = [];
  let selected = targetCoordinates(options.pinned) ? options.pinned : null;
  let selectedLane = options.selectedLane ?? null;
  let briefed = null, brieferReturnFocus = null;
  let visible = true, destroyed = false, contextLost = false, activeBeacons = false;
  let frameId = null, previousTime = null, animationTime = 0;
  let width = 0, height = 0;
  const pixelRatio = { value: 1 };
  const focalPixels = { value: 1 };
  const time = { value: 0 };
  const closeUpOpacity = { value: 0 };
  const gridVisible = { equatorial: false, galacticEquator: false };
  const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const pointers = new Map();
  let movement = 0, pointerMoved = false;
  let previousCursor = null;
  let pickerLabels = '';
  let raycaster, pixel, look;

  const listen = (element, event, callback, opts) =>
    element.addEventListener(event, callback, { ...opts, signal: events.signal });
  const hasRecordedPin = () => Boolean(selected && !selected.workerOnly);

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
  }, tier => {
    if (tierFilter.has(tier)) tierFilter.delete(tier);
    else tierFilter.add(tier);
    syncTierButtons();
    refreshMarkers();
    options.onToggleTier?.(tier);
  });
  const briefer = makeBriefer(root, listen, {
    close: closeBriefer,
    zoomIn: () => zoom(ZOOM_IN),
    zoomOut: () => zoom(1.8),
    center: () => {
      const row = briefed?.target ?? briefed?.worker;
      if (row) flyTo(row.ra_deg, row.dec_deg);
    },
    prev: () => selectTarget(adjacentTarget(-1)),
    next: () => selectTarget(adjacentTarget(1)),
    unpin: () => {
      const hadRecordedPin = hasRecordedPin();
      selected = null;
      closeBriefer();
      refreshMarkers();
      if (hadRecordedPin) options.onUnpin?.();
    },
  });
  const help = attachXoHelp(hud.top, 'cupola', {
    root, signal: events.signal, avatarUrl: options.avatarUrl, voice: options.xoVoice,
  });
  for (const type of ['wheel', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
    listen(help.popover, type, event => event.stopPropagation());
  }
  listen(help.popover, 'pointerenter', () => {
    previousCursor = null;
    hud.tooltip.hidden = true;
  });
  help.el.style.pointerEvents = 'auto';
  listen(briefer.panel, 'pointerenter', () => {
    previousCursor = null;
    hud.tooltip.hidden = true;
  });

  function canFocus(control) {
    return control && root.contains(control) && !control.closest('[hidden], [inert]') &&
      !control.matches(':disabled') && control.getClientRects().length > 0 &&
      window.getComputedStyle(control).visibility === 'visible';
  }

  function closeBriefer() {
    if (!briefed) return;
    const restoreFocus = briefer.panel.contains(document.activeElement);
    briefed = null;
    briefer.panel.hidden = true;
    if (restoreFocus) {
      const control = canFocus(brieferReturnFocus) ? brieferReturnFocus : hud.exit;
      control.focus({ preventScroll: true });
    }
    brieferReturnFocus = null;
    syncVisuals();
    requestFrame();
  }

  function adjacentTarget(delta) {
    const index = targets.indexOf(selected);
    return index < 0 ? (delta < 0 ? targets.at(-1) : targets[0]) : targets[index + delta];
  }

  function syncBriefer() {
    if (!briefed) return;
    if (briefed.target) {
      briefed = { target: selected };
    } else {
      const worker = workers.find(row => row?.lane === briefed.worker.lane &&
        row.stage !== 'idle' && targetCoordinates(row));
      if (!worker) {
        closeBriefer();
        return;
      }
      briefed = { worker };
    }
    const wasFocused = briefer.panel.contains(document.activeElement) ? document.activeElement : null;
    briefer.update(briefed, adjacentTarget(-1), adjacentTarget(1), hasRecordedPin());
    if (wasFocused && (!canFocus(wasFocused) || !briefer.panel.contains(document.activeElement))) {
      briefer.close.focus({ preventScroll: true });
    }
  }

  function syncVisuals() {
    const row = briefed?.worker ?? selected;
    let worker = briefed?.worker;
    if (!worker && row?.workerOnly) {
      worker = workers.find(entry => entry?.stage !== 'idle' && entry?.target === targetName(row) &&
        entry.ra_deg === row.ra_deg && entry.dec_deg === row.dec_deg);
    }
    const dimMarker = Boolean(row && row === selected);
    const hasModel = row && !row.summary && ((!row.workerOnly && !worker) || depthPpm(row) !== null);
    if (hasModel) {
      const key = starKey(row);
      const certainty = companionCertaintyFor(row);
      const settings = JSON.stringify([key, row.tmag, depthPpm(row), periodDays(row), certainty.label]);
      const started = simulation && simulation.key === key ? simulation.started : animationTime;
      const profile = simulation?.settings === settings ? simulation.profile : starProfileFor(row);
      simulation = { target: row, key, settings, profile, started, dimMarker };
    } else simulation = null;
    briefer.visuals.update(simulation, worker);
  }

  function showBriefer(entry) {
    const opening = !briefed;
    if (opening) brieferReturnFocus = document.activeElement;
    briefed = entry;
    refreshMarkers();
    if (opening && briefed) {
      briefer.panel.hidden = false;
      briefer.close.focus({ preventScroll: true });
    }
  }

  function syncToggles() {
    for (const [key, control] of Object.entries(hud.toggles)) {
      control.setAttribute('aria-pressed', String(gridVisible[key]));
    }
  }

  function syncTierButtons() {
    for (const [tier, control] of hud.tierButtons) {
      control.setAttribute('aria-pressed', String(tierFilter.has(tier)));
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

  function syncProjection(view = state.getState()) {
    if (!renderer) return;
    look.set(...view.direction);
    camera.lookAt(look);
    camera.fov = view.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    const yaw = Math.sin((view.raDeg - HOME.raDeg) * DEG);
    const pitch = Math.sin((view.decDeg - HOME.decDeg) * DEG);
    const lean = clamp((HOME.fov - view.fov) / (HOME.fov - MIN_FOV), 0, 1);
    const distance = BEZEL_DISTANCE - 0.22 * lean;
    const halfHeight = Math.tan(BEZEL_FOV * DEG / 2) * distance;
    bezel.scale.set(halfHeight * structureCamera.aspect, halfHeight, 1);
    bezel.position.set(-yaw * bezel.scale.x * 0.006, -pitch * bezel.scale.y * 0.007, -distance);
    bezel.rotation.set(pitch * 0.010, yaw * 0.012, yaw * 0.003);
    bezel.updateMatrixWorld();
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
      syncProjection();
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
    if (!reduced) animationTime += dt;
    time.value = reduced ? 0.59 : animationTime;
    const seconds = simulation && !reduced ? animationTime - simulation.started : 0;
    const phase = simulation ? phaseAt(simulation.profile, seconds) : 0;
    const animateDiagrams = briefer.visuals.draw(phase, seconds, time.value);
    let showingModel = false;

    if (renderer) {
      syncProjection(view);
      focalPixels.value = height * pixelRatio.value / (2 * Math.tan(view.fov * DEG / 2));
      showingModel = closeUp.update(simulation, view.fov, phase, seconds);
      renderer.clear();
      renderer.render(sky, camera);
      renderer.clearDepth();
      renderer.render(structure, structureCamera);
      if (previousCursor && pointers.size === 0 && cameraChanged) updateHover(previousCursor);
    }
    const cameraReadout = `RA ${view.raDeg.toFixed(2)}°   DEC ${view.decDeg >= 0 ? '+' : ''}${view.decDeg.toFixed(2)}°   FOV ${view.fov.toFixed(1)}°`;
    const readout = showingModel ? `${cameraReadout}   ·   VISUAL MODEL   ·   ${simulation.profile.certainty.label}` : cameraReadout;
    if (hud.camera.textContent !== readout) hud.camera.textContent = readout;
    if (!reduced && (moving || activeBeacons || showingModel || animateDiagrams)) {
      previousTime = now;
      requestFrame();
    } else previousTime = null;
  }

  function refreshMarkers() {
    markers = cupolaMarkers(targets, workers, tierFilter);
    selected = targets.find(target => sameTarget(target, selected)) ?? selected;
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
    const index = targets.indexOf(selected);
    const value = index < 0 ? '' : String(index);
    if (hud.picker.value !== value) hud.picker.value = value;
    if (marker) activeBeacons = fillMarkers(three, marker, markers, selected, selectedLane);
    syncBriefer();
    syncVisuals();
    if (previousCursor && pointers.size === 0) updateHover(previousCursor);
    requestFrame();
  }

  function flyToEntry(row, repeated) {
    const view = state.getState();
    const effectiveFov = Math.min(view.fov, view.goalFov);
    let zoomFov;
    if (effectiveFov > 16) zoomFov = TARGET_FOV;
    else if (repeated) zoomFov = Math.max(MIN_FOV, effectiveFov * ZOOM_IN);
    flyTo(row.ra_deg, row.dec_deg, zoomFov);
  }

  function selectTarget(target, notify = true) {
    if (destroyed || !targetCoordinates(target)) return;
    target = targets.find(row => sameTarget(row, target)) ?? target;
    const repeated = !briefed?.worker && sameTarget(target, selected);
    selected = target;
    showBriefer({ target });
    flyToEntry(target, repeated);
    if (notify) options.onSelectTarget?.(target);
  }

  function selectWorker(worker) {
    const previous = briefed?.worker;
    showBriefer({ worker });
    flyToEntry(worker, previous?.lane === worker.lane && previous?.target === worker.target);
  }

  listen(hud.picker, 'change', () => selectTarget(targets[hud.picker.value]));

  function update(data = {}) {
    if (destroyed) return;
    if (data.targets !== undefined) {
      targets = targetRoster(data.targets);
    }
    if (data.workers !== undefined) workers = Array.isArray(data.workers) ? data.workers : [];
    if (data.tierFilter !== undefined) {
      tierFilter = new Set(data.tierFilter ?? FILTER_TIERS);
      syncTierButtons();
    }
    if (data.pinned !== undefined) {
      selected = targetCoordinates(data.pinned) ? data.pinned : null;
      if (briefed?.target && !sameTarget(briefed.target, selected)) closeBriefer();
    }
    if (data.selectedLane !== undefined) selectedLane = data.selectedLane;
    refreshMarkers();
  }

  function pick(event) {
    if (!marker || contextLost || !width || !height) return null;
    const { left, top } = canvas.getBoundingClientRect();
    pixel.set((event.clientX - left) * 2 / width - 1, 1 - (event.clientY - top) * 2 / height);
    const threshold = Math.tan(camera.fov * DEG / 2) * (SKY_RADIUS - 12) * 15 / height;
    raycaster.params.Points.threshold = threshold;
    raycaster.setFromCamera(pixel, camera);
    let targetHit, workerHit;
    for (const hit of raycaster.intersectObject(marker)) {
      if (markers[hit.index].worker) {
        if (!workerHit || hit.distanceToRay < workerHit.distanceToRay) workerHit = hit;
      } else if (!targetHit || hit.distanceToRay < targetHit.distanceToRay) targetHit = hit;
    }
    let hit = targetHit ?? workerHit;
    if (!hit) return null;
    if (targetHit && workerHit) {
      const separation = workerHit.distanceToRay - targetHit.distanceToRay;
      // When markers coincide, the beacon occupies the center and the target remains on the ring.
      if (separation < -threshold * 0.02 ||
          (Math.abs(separation) <= threshold * 0.02 && workerHit.distanceToRay < threshold * 0.45)) hit = workerHit;
    }
    raycaster.setFromCamera(pixel, structureCamera);
    if (raycaster.intersectObject(bezel).some(({object}) => !object.material.transparent)) return null;
    return markers[hit.index];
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

  function flyTo(ra, dec, fov) {
    if (destroyed) return;
    state.flyTo(ra, dec, fov);
    requestFrame();
  }

  function zoom(factor) {
    state.zoom(factor);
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
    try { canvas.setPointerCapture(event.pointerId); } catch {}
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
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);
    if (pointers.size) return;
    const releasedOnCanvas = event.type === 'pointerup' && event.target === canvas;
    if (releasedOnCanvas && !pointerMoved) {
      const hit = pick(event);
      if (hit?.target) selectTarget(hit.target);
      else if (hit?.worker) selectWorker(hit.worker);
    }
    let hover = releasedOnCanvas && event.pointerType === 'mouse';
    if (hover && !briefer.panel.hidden) {
      const { left, right, top, bottom } = briefer.panel.getBoundingClientRect();
      hover = event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
    }
    previousCursor = hover ? event : null;
    if (previousCursor) updateHover(previousCursor);
    else {
      hud.tooltip.hidden = true;
      canvas.style.cursor = 'grab';
    }
  }
  for (const type of ['pointerup', 'pointercancel']) listen(window, type, endPointer, { capture: true });
  listen(canvas, 'lostpointercapture', endPointer);
  listen(canvas, 'pointerleave', () => {
    previousCursor = null;
    hud.tooltip.hidden = true;
  });
  listen(canvas, 'wheel', event => {
    event.preventDefault();
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
    zoom(Math.exp(clamp(event.deltaY * units / 620, -1, 1)));
  }, { passive: false });

  listen(root, 'keydown', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if ((event.target === hud.picker || briefer.panel.contains(event.target) || help.popover.contains(event.target)) &&
        key !== 'tab' && key !== 'escape') return;
    const step = state.getState().fov / 23;
    switch (key) {
      case 'a': case 'arrowleft': slew(-step, 0); break;
      case 'd': case 'arrowright': slew(step, 0); break;
      case 'w': case 'arrowup': slew(0, step); break;
      case 's': case 'arrowdown': slew(0, -step); break;
      case '+': case '=': state.zoom(0.87); break;
      case '-': state.zoom(1.15); break;
      case 'r': state.reset(); break;
      case 'escape':
        if (briefed) closeBriefer();
        else close();
        break;
      case 'tab': {
        const controls = [...root.querySelectorAll('button, select')].filter(control =>
          control.tabIndex >= 0 && canFocus(control));
        if (!controls.length) return;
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
    const restoreFocus = root.contains(document.activeElement);
    events.abort();
    if (!media?.addEventListener) media?.removeListener?.(motionChanged);
    resizeObserver?.disconnect();
    intersection?.disconnect();
    root.remove();
    disposeScene(sky);
    disposeScene(structure);
    renderer?.dispose();
    renderer?.forceContextLoss();
    renderer = sky = structure = marker = grids = bezel = catalogue = closeUp = simulation = null;
    pointers.clear();
    if (restoreFocus) priorFocus?.focus?.({ preventScroll: true });
  }

  syncToggles();
  syncTierButtons();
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
      const aspect = width > 0 && height > 0 ? width / height : 1;
      camera = new three.PerspectiveCamera(HOME.fov, aspect, 0.1, 1600);
      structureCamera = new three.PerspectiveCamera(BEZEL_FOV, aspect, 0.1, 20);
      look = new three.Vector3();
      raycaster = new three.Raycaster();
      pixel = new three.Vector2();
      bezel = buildBezel(three);
      const key = new three.DirectionalLight(0x9bbbcf, 2.2);
      key.position.set(-1, 3, -4);
      structure.add(bezel, key, new three.HemisphereLight(0xd9e7f2, 0x715243, 1.45));
      grids = coordinateGrids(three);
      for (const [key, grid] of Object.entries(grids)) {
        grid.visible = gridVisible[key];
        sky.add(grid);
      }
      sky.add(...buildCatalogue(three, catalogue, pixelRatio, focalPixels));
      marker = points(three, {}, MARKER_VERTEX, MARKER_FRAGMENT, { pixelRatio, time, closeUpOpacity });
      marker.renderOrder = 4;
      closeUp = buildCloseUpSystem(three, camera, closeUpOpacity);
      sky.add(marker, closeUp.group);
      syncProjection();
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
    focusTarget: target => selectTarget(target, false),
  };
}
