// Kulathilaka Gems — optical gem renderer (three.js r170, custom GLSL)
//
// How the stone is drawn
// - Every cut is a convex polyhedron. Its facet planes go to the GPU in a float texture,
//   so the fragment shader can follow a light path *inside* the stone exactly:
//   enter through the facet you see (Fresnel split into reflection + refraction),
//   then bounce from facet to facet. At every facet the exact dielectric Fresnel term
//   decides how much leaves and how much reflects back; past the critical angle
//   (about 34.5 deg for corundum) nothing leaves: total internal reflection.
// - Body colour is Beer–Lambert absorption along each internal path, so thin edges
//   are pale and long paths are deep, as in a real stone.
// - Pleochroism: corundum and chrysoberyl absorb differently along and across the
//   optic axis (object Y), so colour shifts with the path direction.
// - Dispersion: on capable devices R, G and B are traced with their own refractive
//   index (corundum: 0.018 between the B and G Fraunhofer lines).
// - Silk (rutile needles in three directions, 60 deg apart, perpendicular to the c-axis)
//   scatters light only where it is illuminated; colour zoning follows hexagonal
//   growth bands. Both are set per species, not added to every stone.
// - Light comes from an analytic HDR environment: studio softboxes, a diffuse tent,
//   a darkfield ring, a transmitted-light plate and the torch, which is a small very
//   bright disc in the direction of the torch. Glints and the light that returns
//   through the stone move with the torch because they ARE the torch.
// Not modelled: birefringent doubling (0.008) and true spectral rendering. Floor and
// wall light uses a straight path through the stone (coloured shadow, no caustic focusing).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* ------------------------------------------------------------------ species
   ior: mean refractive index (GIA ranges: corundum 1.762–1.770, chrysoberyl 1.746–1.755)
   disp: dispersion B–G (corundum 0.018, chrysoberyl 0.015)
   sigO / sigE: absorption per unit length (unit = girdle radius) for the two optic
   directions, tuned so the face-up colour matches photographs of each variety.
   fluor: red chromium fluorescence excited by the blue part of white light. */
export const GEMS = {
  sapphire:     { name: 'Royal Blue Sapphire', variety: 'Corundum', color: '#2a4fd6', ior: 1.766, disp: .018,
                  sigO: [3.2, 2.15, .3], sigE: [2.9, 1.55, .42], silk: .18, zone: .1, fluor: 0 },
  cornflower:   { name: 'Cornflower Sapphire', variety: 'Corundum', color: '#6d8cf0', ior: 1.766, disp: .018,
                  sigO: [.95, .52, .1], sigE: [.85, .36, .14], silk: .25, zone: .1, fluor: 0 },
  padparadscha: { name: 'Padparadscha Sapphire', variety: 'Corundum', color: '#ffb59a', ior: 1.766, disp: .018,
                  sigO: [.03, .42, .3], sigE: [.02, .5, .45], silk: .12, zone: .08, fluor: .18 },
  ruby:         { name: 'Ceylon Ruby', variety: 'Corundum', color: '#e8203f', ior: 1.766, disp: .018,
                  sigO: [.12, 2.4, .95], sigE: [.1, 2.2, 1.6], silk: .35, zone: .12, fluor: .55 },
  alexandrite:  { name: 'Alexandrite', variety: 'Chrysoberyl', color: '#2f9d78', ior: 1.75, disp: .015,
                  sigO: [1.15, .3, .75], sigE: [1.3, .36, .6],
                  sigWarm: [.22, 1.9, .85], silk: 0, zone: .04, fluor: .05 },
  yellow:       { name: 'Canary Sapphire', variety: 'Corundum', color: '#ffc93a', ior: 1.766, disp: .018,
                  sigO: [.01, .045, 1.5], sigE: [.01, .06, 1.35], silk: 0, zone: .06, fluor: 0 },
  catseye:      { name: "Cat's Eye", variety: 'Chrysoberyl', color: '#c9a03a', ior: 1.75, disp: .015, cabochon: true }
};
export const CUTS = { oval: 'Oval', cushion: 'Cushion', round: 'Round' };
export const MODES = {
  studio:      { label: 'Studio',       note: 'Softbox lighting, as in product photography.' },
  torch:       { label: 'Direct torch', note: 'One white torch in a dark room. Move it and different facets light up.' },
  transmitted: { label: 'Transmitted',  note: 'Light from underneath, up through the pavilion. Shows body colour and zoning.' },
  darkfield:   { label: 'Darkfield',    note: 'Black background, light from the sides only. Silk and inclusions catch it.' },
  diffused:    { label: 'Diffused',     note: 'Even light from a white tent. Little glare, true body colour.' }
};
//               amb  ambTop               ambBot                studio dome ring back torch  bg         floor
const PRESET = {
  studio:      [1,   [.2, .2, .21],        [.07, .068, .065],       1,    0,   0,   0,   0,     '#f3f1ec', 1],
  torch:       [.6,  [.015, .016, .02],    [.006, .006, .007],    0,    0,   0,   0,   1,     '#07090f', 1],
  transmitted: [.6,  [.01, .01, .012],     [.004, .004, .005],    0,    0,   0,   1,   0,     '#05060a', 0],
  darkfield:   [.6,  [0, 0, 0],            [0, 0, 0],             0,    0,   1,   0,   0,     '#000000', 0],
  diffused:    [1,   [.2, .2, .2],         [.2, .2, .2],          0,    1,   0,   0,   0,     '#ecebe8', 1]
};

/* ------------------------------------------------------------------ geometry */
function girdle(shape) {
  if (shape === 'oval') { const a = 1.3, b = 1; return t => a * b / Math.sqrt((b * Math.cos(t)) ** 2 + (a * Math.sin(t)) ** 2); }
  if (shape === 'cushion') { const p = 3.4, a = 1.12, b = 1; return t => Math.pow(Math.abs(Math.cos(t) / a) ** p + Math.abs(Math.sin(t) / b) ** p, -1 / p); }
  return () => 1;
}
// Brilliant crown over a deep pavilion: table ~56%, crown ~20%, pavilion ~48% of width
// (coloured stones are cut deeper than diamonds to hold colour).
function brilliant(shape = 'oval', n = 16) {
  const R = girdle(shape);
  const ring = (s, y, off, count = n) => Array.from({ length: count }, (_, i) => { const t = (i + off) * 2 * Math.PI / count; const r = R(t) * s; return new THREE.Vector3(Math.cos(t) * r, y, Math.sin(t) * r); });
  const T = ring(.56, .42, 0), C = ring(.82, .24, .5), G1 = ring(1, .03, 0, 2 * n), G2 = ring(1, -.03, 0, 2 * n), P = ring(.52, -.48, .5);
  const top = new THREE.Vector3(0, .42, 0), cul = new THREE.Vector3(0, -.96, 0);
  const tris = [];
  const tri = (a, b, c) => tris.push([a, b, c]);
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
  for (let i = 0; i < n; i++) {
    const i1 = (i + 1) % n, im = (i - 1 + n) % n, g = 2 * i, g1 = (2 * i + 1) % (2 * n), g2 = (2 * i + 2) % (2 * n);
    tri(top, T[i], T[i1]); tri(T[i], T[i1], C[i]); quad(C[im], T[i], C[i], G1[g]);
    tri(C[i], G1[g], G1[g1]); tri(C[i], G1[g1], G1[g2]);
    tri(G2[g], G2[g1], P[i]); tri(G2[g1], G2[g2], P[i]); quad(G2[g], P[i], cul, P[im]);
  }
  for (let j = 0; j < 2 * n; j++) { const j1 = (j + 1) % (2 * n); quad(G1[j], G1[j1], G2[j1], G2[j]); }
  const pos = [], planes = [], c0 = new THREE.Vector3(0, -.1, 0);
  for (let [a, b, c] of tris) {
    const nrm = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (nrm.lengthSq() < 1e-12) continue;
    const cen = new THREE.Vector3().add(a).add(b).add(c).divideScalar(3).sub(c0);
    if (nrm.dot(cen) < 0) { [b, c] = [c, b]; nrm.negate(); }
    pos.push(a, b, c); nrm.normalize();
    const w = nrm.dot(a);
    if (!planes.some(p => p.n.dot(nrm) > .99999 && Math.abs(p.w - w) < 1e-4)) planes.push({ n: nrm, w });
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pos);
  geo.computeVertexNormals();
  return { geo, planes };
}
function planeTexture(planes) {
  const N = Math.max(planes.length, 1), data = new Float32Array(N * 4);
  planes.forEach((p, i) => { data[i * 4] = p.n.x; data[i * 4 + 1] = p.n.y; data[i * 4 + 2] = p.n.z; data[i * 4 + 3] = p.w; });
  const t = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
}

/* ------------------------------------------------------------------ shaders */
const COMMON = /* glsl */`
uniform sampler2D uPlanes; uniform int uNP;
uniform vec3 uSigO, uSigE; uniform float uZone, uSilk, uFluor;
uniform float uAmb; uniform vec3 uAmbTop, uAmbBot;
uniform float uStudio, uDome, uRing, uBack;
uniform vec3 uTorchW; uniform float uTorchCos, uTorchI; uniform vec3 uTorchCol;
uniform float uTime; uniform float uFloorGlow;

vec4 plane(int i){ return texelFetch(uPlanes, ivec2(i, 0), 0); }

float exitPlane(vec3 p, vec3 d, out vec3 n, out int id){
  float t = 1e6; n = vec3(0., 1., 0.); id = 0;
  for (int i = 0; i < NPMAX; i++) {
    if (i >= uNP) break;
    vec4 pl = plane(i); float dn = dot(pl.xyz, d);
    if (dn > 1e-5) { float ti = (pl.w - dot(pl.xyz, p)) / dn; if (ti < t) { t = ti; n = pl.xyz; id = i; } }
  }
  return max(t, 0.);
}
vec2 slab(vec3 o, vec3 d, out int idIn, out int idOut){
  float tn = -1e6, tf = 1e6; idIn = 0; idOut = 0;
  for (int i = 0; i < NPMAX; i++) {
    if (i >= uNP) break;
    vec4 pl = plane(i); float dn = dot(pl.xyz, d), s = pl.w - dot(pl.xyz, o);
    if (abs(dn) < 1e-6) { if (s < 0.) return vec2(1., -1.); continue; }
    float t = s / dn;
    if (dn < 0.) { if (t > tn) { tn = t; idIn = i; } } else { if (t < tf) { tf = t; idOut = i; } }
  }
  return vec2(tn, tf);
}
float fresnel(float cosi, float etai, float etat){
  cosi = clamp(cosi, 0., 1.);
  float sint = etai / etat * sqrt(max(0., 1. - cosi * cosi));
  if (sint >= 1.) return 1.;
  float cost = sqrt(max(0., 1. - sint * sint));
  float rs = (etat * cosi - etai * cost) / (etat * cosi + etai * cost);
  float rp = (etai * cosi - etat * cost) / (etai * cosi + etat * cost);
  return .5 * (rs * rs + rp * rp);
}
float rect(vec3 w, vec3 D, vec3 U, vec2 hs, float soft){
  float z = dot(w, D); if (z <= 0.) return 0.;
  vec3 R = normalize(cross(D, U)); U = cross(R, D);
  vec2 q = abs(vec2(dot(w, R), dot(w, U)) / z);
  vec2 e = 1. - smoothstep(hs * (1. - soft), hs, q);
  return e.x * e.y;
}
vec3 env(vec3 w){
  vec3 c = mix(uAmbBot, uAmbTop, smoothstep(-.35, .7, w.y)) * uAmb;
  if (uStudio > .001) {
    float s = 7. * rect(w, normalize(vec3(.75, .55, .45)), vec3(0., 1., 0.), vec2(.16, .95), .3)
            + 3.2 * rect(w, normalize(vec3(-.85, .4, .3)), vec3(0., 1., 0.), vec2(.13, .8), .3)
            + 3.2 * rect(w, normalize(vec3(-.25, 1., -.55)), vec3(0., 0., 1.), vec2(.45, .3), .35)
            + 1.6 * rect(w, normalize(vec3(.1, .25, -1.)), vec3(0., 1., 0.), vec2(1., .22), .4)
            + .18 * smoothstep(-.1, -.6, w.y);
    c += uStudio * s * vec3(1., .985, .955);
  }
  if (uDome > .001) c += uDome * vec3(.62, .615, .6) * (.78 + .22 * smoothstep(-.6, .9, w.y));
  if (uFloorGlow > .001) c += uTorchCol * uFloorGlow * smoothstep(-.15, -.55, w.y);
  if (uRing > .001) c += uRing * 2.2 * smoothstep(-.82, -.7, w.y) * smoothstep(-.18, -.32, w.y) * vec3(1., .98, .94);
  if (uBack > .001) c += uBack * 4. * smoothstep(-.8, -.9, w.y) * vec3(1., .985, .96);
  if (uTorchI > .001) {
    float tc = dot(w, uTorchW);
    // bright core of the beam + the reflector's wider spill
    c += uTorchCol * uTorchI * (smoothstep(uTorchCos - .002, uTorchCos + .0008, tc) * 60. + 1.2 * pow(max(tc, 0.), 40.) + .55 * pow(max(tc, 0.), 6.));
  }
  return c;
}
float hash13(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z); }
float zoning(vec3 p){
  float h = max(abs(p.x), max(abs(.5 * p.x + .866 * p.z), abs(.5 * p.x - .866 * p.z)));
  return 1. + uZone * (sin(h * 23. + p.y * 3.) * .7 + sin(h * 61.) * .3);
}
float silkDensity(vec3 p){
  float d = 0.;
  for (int k = 0; k < 3; k++) {
    float a = float(k) * 2.0944; vec3 ax = vec3(cos(a), 0., sin(a)), bx = vec3(-sin(a), 0., cos(a));
    float n = vnoise(vec3(dot(p, bx) * 34., p.y * 34., dot(p, ax) * 3. + float(k) * 13.));
    d += smoothstep(.7, .95, n) * .7;
  }
  return d * smoothstep(.95, .55, length(p.xz));
}
`;

const GEM_VERT = /* glsl */`
varying vec3 vPos; varying vec3 vN;
void main(){ vPos = position; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;

const GEM_FRAG = /* glsl */`
precision highp float;
${COMMON}
uniform vec3 uCamObj; uniform mat3 uObjToWorld; uniform vec3 uTorchObj;
uniform float uIor, uDisp;
varying vec3 vPos; varying vec3 vN;

vec3 Lw(vec3 dObj){ return env(normalize(uObjToWorld * dObj)); }

vec3 traceInside(vec3 p, vec3 d, float ior){
  vec3 thr = vec3(1.), acc = vec3(0.);
  for (int b = 0; b < BOUNCES; b++) {
    vec3 n; int id; float t = exitPlane(p, d, n, id);
    vec3 q = p + d * t;
    vec3 sig = mix(uSigO, uSigE, d.y * d.y) * zoning(.5 * (p + q));
    #if SILK_STEPS > 0
    if (b < 2 && (uSilk > 0. || uFluor > 0.)) {
      vec3 lightIn = uTorchCol * uTorchI * 1.2 + vec3(uRing * 1.6 + uBack * .6 + uDome * .06 + uStudio * .08);
      float ph = .35 + .65 * pow(max(dot(-d, uTorchObj), 0.), 3.);
      vec3 sc = vec3(0.);
      for (int k = 0; k < SILK_STEPS; k++) {
        float s = (float(k) + .5) / float(SILK_STEPS) * t; vec3 x = p + d * s;
        vec3 a = exp(-sig * s);
        sc += a * (uSilk * silkDensity(x) * ph * .9 * lightIn
                 + uFluor * vec3(1., .05, .03) * (uTorchI * uTorchCol.b * .9 + uStudio * .12 + uDome * .1 + uBack * .3));
      }
      acc += thr * sc * (t / float(SILK_STEPS)) * .6;
    }
    #endif
    thr *= exp(-sig * t);
    vec3 rd = refract(d, -n, ior);
    float F = dot(rd, rd) < 1e-6 ? 1. : fresnel(dot(d, n), ior, 1.);
    if (F < 1.) acc += thr * (1. - F) * Lw(rd);
    thr *= F;
    d = reflect(d, -n); p = q - n * 1e-4;
    if (max(thr.r, max(thr.g, thr.b)) < .015) break;
  }
  return acc + thr * Lw(d) * .25;
}
vec3 shade(vec3 v, vec3 n, float ior){
  float F = fresnel(dot(-v, n), 1., ior);
  vec3 refl = Lw(reflect(v, n));
  vec3 d = refract(v, n, 1. / ior);
  return F * refl + (1. - F) * traceInside(vPos - n * 1e-4, d, ior);
}
void main(){
  vec3 v = normalize(vPos - uCamObj);
  vec3 n = normalize(vN);
  vec3 col;
  #if RGB == 1
    float h = uDisp * .5;
    col = vec3(shade(v, n, uIor - h).r, shade(v, n, uIor).g, shade(v, n, uIor + h).b);
  #else
    col = shade(v, n, uIor);
  #endif
  gl_FragColor = vec4(col, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const RECV_VERT = /* glsl */`
varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const RECV_FRAG = /* glsl */`
precision highp float;
${COMMON}
uniform mat4 uWorldToObj; uniform vec3 uTorchPos, uBeamAxis; uniform vec2 uCone;
uniform vec3 uBg; uniform vec3 uN; uniform float uFloorI, uContact, uIor, uWall;
varying vec3 vW;
void main(){
  float r = length(vW.xz);
  vec3 L = uTorchPos - vW; float dist = length(L); L /= dist;
  float spot = smoothstep(uCone.y, uCone.x, dot(-L, uBeamAxis));
  vec3 light = uTorchCol * uTorchI * spot * max(dot(uN, L), 0.) * 22. / (dist * dist);
  if (uNP > 0) {
    vec3 o = (uWorldToObj * vec4(vW, 1.)).xyz, dd = normalize((uWorldToObj * vec4(L, 0.)).xyz);
    int a, b; vec2 s = slab(o, dd, a, b);
    if (s.y > s.x && s.y > 0.) {
      float len = s.y - max(s.x, 0.);
      vec3 sig = mix(uSigO, uSigE, dd.y * dd.y);
      float facet = .55 + .9 * fract(sin(float(a) * 12.989 + float(b) * 78.233) * 43758.55);
      float T = (1. - fresnel(.8, 1., uIor)) * (1. - fresnel(.8, uIor, 1.));
      light *= exp(-sig * len * .6) * T * facet;
    }
  }
  float fade = uWall > .5 ? 1. : smoothstep(9., 2.5, r);
  vec3 base = uBg;
  if (uWall < .5) base *= 1. - uContact * .5 * exp(-r * r * 1.6) * uFloorI;
  vec3 col = base + light * (uBg * uFloorI + .05) * 1.6 * fade;
  gl_FragColor = vec4(col, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/* ------------------------------------------------------------------ viewer */
export function createGemViewer(canvas, opts = {}) {
  const o = Object.assign({ gem: 'sapphire', cut: 'oval', autoRotate: true, controls: true, torch: false, mode: null, dark: false,
    bloom: true, fov: 30, distance: 5.2, wall: false, quality: 'auto' }, opts);
  const isMobile = matchMedia('(max-width: 860px), (pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: !!o.snapshots, powerPreference: 'high-performance' });
  if (!renderer.capabilities.isWebGL2) throw new Error('WebGL2 required');
  let dprCap = isMobile ? 1 : 1.75;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, dprCap));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // report failure to the page so it can fall back instead of hanging
  const fail = why => { if (failed) return; failed = true; running = false; o.onFail && o.onFail(why); };
  let failed = false, firstFrame = false;
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); fail('context lost'); });
  let hqCompiling = false, hqBroken = false;
  renderer.debug.onShaderError = (gl, prog, vs, fs) => { const msg = 'shader: ' + (gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(prog) || '').slice(0, 200); if (hqCompiling) { hqBroken = true; o.onLog && o.onLog('full-quality shader unavailable: ' + msg); return; } fail(msg); };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(o.fov, 1, .1, 100);
  camera.position.set(0, 1.55, o.distance); camera.lookAt(0, 0, 0);

  const U = {
    uPlanes: { value: null }, uNP: { value: 0 }, uSigO: { value: new THREE.Vector3() }, uSigE: { value: new THREE.Vector3() },
    uZone: { value: 0 }, uSilk: { value: 0 }, uFluor: { value: 0 },
    uAmb: { value: 1 }, uAmbTop: { value: new THREE.Color() }, uAmbBot: { value: new THREE.Color() },
    uStudio: { value: 1 }, uDome: { value: 0 }, uRing: { value: 0 }, uBack: { value: 0 },
    uTorchW: { value: new THREE.Vector3(0, .5, 1).normalize() }, uTorchCos: { value: Math.cos(.07) }, uTorchI: { value: 0 },
    uTorchCol: { value: new THREE.Vector3(1, .975, .94) }, uTime: { value: 0 }, uFloorGlow: { value: 0 }
  };
  const gemMat = new THREE.ShaderMaterial({ vertexShader: GEM_VERT, fragmentShader: GEM_FRAG,
    uniforms: Object.assign({}, U, { uCamObj: { value: new THREE.Vector3() }, uObjToWorld: { value: new THREE.Matrix3() }, uTorchObj: { value: new THREE.Vector3() },
      uIor: { value: 1.766 }, uDisp: { value: .018 } }), defines: { NPMAX: 160, RGB: 0, BOUNCES: 4, SILK_STEPS: 2 } });
  const recvUniforms = () => Object.assign({}, U, { uWorldToObj: { value: new THREE.Matrix4() }, uTorchPos: { value: new THREE.Vector3() }, uBeamAxis: { value: new THREE.Vector3() },
    uCone: { value: new THREE.Vector2() }, uBg: { value: new THREE.Color() }, uN: { value: new THREE.Vector3(0, 1, 0) }, uFloorI: { value: 1 }, uContact: { value: 1 }, uIor: { value: 1.766 }, uWall: { value: 0 } });
  const floorMat = new THREE.ShaderMaterial({ vertexShader: RECV_VERT, fragmentShader: RECV_FRAG, uniforms: recvUniforms(), defines: { NPMAX: 160 } });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), floorMat); floor.rotation.x = -Math.PI / 2; floor.position.y = -.97; if (o.floor !== false) scene.add(floor);
  const receivers = [floorMat];
  if (o.wall) { const wm = new THREE.ShaderMaterial({ vertexShader: RECV_VERT, fragmentShader: RECV_FRAG, uniforms: recvUniforms(), defines: { NPMAX: 160 } });
    wm.uniforms.uN.value.set(0, 0, 1); wm.uniforms.uWall.value = 1; wm.uniforms.uContact.value = 0;
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), wm); wall.position.set(0, 0, -3.4); scene.add(wall); receivers.push(wm); }

  const gemGroup = new THREE.Group(); scene.add(gemGroup);
  let mesh = null, cab = null;
  const cabMat = new THREE.MeshPhysicalMaterial({ color: '#c9a03a', roughness: .16, metalness: 0, transmission: .25, thickness: 1.5, ior: 1.75,
    attenuationColor: new THREE.Color('#8a6410'), attenuationDistance: .6, clearcoat: 1, clearcoatRoughness: .05, sheen: 1, sheenColor: new THREE.Color('#fff2c8'), sheenRoughness: .25 });
  const cabLight = new THREE.DirectionalLight('#ffffff', 2.2), cabFill = new THREE.HemisphereLight('#ffffff', '#3a3226', .6);
  cabLight.position.set(3, 5, 4); scene.add(cabLight, cabFill);
  let eyeTexture = null;
  function eyeTex() { if (eyeTexture) return eyeTexture; const c = document.createElement('canvas'); c.width = 256; c.height = 256; const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 256, 0); [[0, '#000'], [.228, '#000'], [.25, '#fff'], [.272, '#000'], [.728, '#000'], [.75, '#fff'], [.772, '#000'], [1, '#000']].forEach(([p, col]) => g.addColorStop(p, col));
    x.fillStyle = g; x.fillRect(0, 0, 256, 256); return (eyeTexture = new THREE.CanvasTexture(c)); }

  let gemKey = o.gem, cutKey = o.cut, mode = o.mode || (o.torch ? 'torch' : 'studio'), torchWarm = 0;
  const sigWarmV = new THREE.Vector3(), sigDayO = new THREE.Vector3(), sigDayE = new THREE.Vector3();
  const cur = { amb: 1, top: new THREE.Color(), bot: new THREE.Color(), studio: 1, dome: 0, ring: 0, back: 0, torch: 0, bg: new THREE.Color('#f3f1ec'), floor: 1 };
  const tgt = { amb: 1, top: new THREE.Color(), bot: new THREE.Color(), studio: 1, dome: 0, ring: 0, back: 0, torch: 0, bg: new THREE.Color(), floor: 1 };

  function build() {
    if (mesh) { gemGroup.remove(mesh); mesh.geometry.dispose(); mesh = null; }
    if (cab) { gemGroup.remove(cab); cab.geometry.dispose(); cab = null; }
    const g = GEMS[gemKey];
    if (g.cabochon) {
      const geo = new THREE.SphereGeometry(1, 96, 48, 0, Math.PI * 2, 0, Math.PI / 2); geo.scale(1.25, .72, .95); geo.translate(0, -.2, 0);
      cabMat.emissiveMap = eyeTex(); cabMat.emissive = new THREE.Color('#fff4d8');
      cab = new THREE.Mesh(geo, cabMat); gemGroup.add(cab);
      U.uNP.value = 0; return;
    }
    const { geo, planes } = brilliant(cutKey);
    if (U.uPlanes.value) U.uPlanes.value.dispose();
    U.uPlanes.value = planeTexture(planes); U.uNP.value = planes.length;
    mesh = new THREE.Mesh(geo, gemMat); gemGroup.add(mesh);
    sigDayO.fromArray(g.sigO); sigDayE.fromArray(g.sigE); sigWarmV.fromArray(g.sigWarm || g.sigO);
    U.uZone.value = g.zone; U.uSilk.value = g.silk; U.uFluor.value = g.fluor;
    gemMat.uniforms.uIor.value = g.ior; gemMat.uniforms.uDisp.value = g.disp;
    receivers.forEach(m => m.uniforms.uIor.value = g.ior);
    applySigma();
  }
  function applySigma() {
    const g = GEMS[gemKey]; if (g.cabochon) return;
    // Colour-change stones: an RGB renderer cannot integrate a spectrum, so absorption is
    // given per illuminant (daylight / incandescent) and blended by how warm the light is.
    const w = g.sigWarm ? torchWarm * Math.min(1, cur.torch * 1.2) : 0;
    U.uSigO.value.copy(sigDayO).lerp(sigWarmV, w); U.uSigE.value.copy(sigDayE).lerp(sigWarmV, w);
  }
  function setMode(m) {
    if (!PRESET[m]) return; mode = m; const p = PRESET[m];
    tgt.amb = p[0]; tgt.top.setRGB(...p[1]); tgt.bot.setRGB(...p[2]); tgt.studio = p[3]; tgt.dome = p[4]; tgt.ring = p[5]; tgt.back = p[6]; tgt.torch = p[7];
    tgt.bg.set(o.dark && (m === 'torch' || m === 'studio') ? (o.darkBg || '#07090f') : p[8]); tgt.floor = p[9];
  }
  function snapLighting() { cur.amb = tgt.amb; cur.top.copy(tgt.top); cur.bot.copy(tgt.bot); cur.studio = tgt.studio; cur.dome = tgt.dome; cur.ring = tgt.ring; cur.back = tgt.back; cur.torch = tgt.torch; cur.bg.copy(tgt.bg); cur.floor = tgt.floor; }
  setMode(mode); snapLighting();

  const torch = { az: .55, el: .55, aimX: 0, aimY: 0, width: 1, dist: 5.2, fixed: null, power: 1 };
  let ptrActive = false, autoSweep = 0;
  function setPointer(nx, ny) {
    const cx = camera.view && camera.view.enabled ? (o.shiftX || 0) * 2 : 0;
    const x = nx - cx, y = ny;
    torch.az = THREE.MathUtils.clamp(x * 1.35, -1.5, 1.5); torch.el = THREE.MathUtils.clamp(.35 + y * .9, -.25, 1.35);
    torch.aimX = x; torch.aimY = y; ptrActive = true;
  }
  function setTorchDir(az, el) { torch.az = az; torch.el = el; torch.aimX = torch.aimY = 0; ptrActive = true; }

  let composer = null, bloom = null;
  if (o.bloom) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .3, .35, 1.6); composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }
  let controls = null;
  if (o.controls) {
    controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true; controls.dampingFactor = .07; controls.enablePan = false;
    controls.minDistance = 2.6; controls.maxDistance = 10; controls.rotateSpeed = .8;
    controls.minPolarAngle = .15; controls.maxPolarAngle = 1.62;
    controls.autoRotate = o.autoRotate; controls.autoRotateSpeed = 1.4;
    controls.addEventListener('start', () => { controls.autoRotate = false; });
    controls.addEventListener('change', () => poke());
  }

  // quality 2: dispersion (3 traces) + 6 bounces · 1: one trace, 5 bounces · 0: 3 bounces, DPR 1
  let q = o.quality === 'auto' ? (isMobile ? 1 : 2) : o.quality;
  // quality is compiled into the shader: 2 = dispersion, 6 bounces, silk · 1 = 4 bounces, light silk · 0 = 3 bounces
  // on phones: the light shader while moving, the full-quality shader for the still frame
  const hqMat = (o.idleHQ && q < 2) ? new THREE.ShaderMaterial({ vertexShader: GEM_VERT, fragmentShader: GEM_FRAG, uniforms: gemMat.uniforms, defines: { NPMAX: 160, RGB: 1, BOUNCES: 6, SILK_STEPS: 5 } }) : null;
  let lastAct = 0, hqReady = false, hqShown = false;
  const poke = () => { lastAct = performance.now(); };
  function applyQuality() { gemMat.defines = { NPMAX: 160, RGB: q >= 2 ? 1 : 0, BOUNCES: q >= 2 ? 6 : q === 1 ? 4 : 3, SILK_STEPS: q >= 2 ? 5 : q === 1 ? 2 : 0 }; gemMat.needsUpdate = true; }
  applyQuality();
  let slowFrames = 0;

  let fitDist = o.distance;
  function resize() {
    const r = canvas.getBoundingClientRect(); const w = Math.max(1, r.width), h = Math.max(1, r.height);
    renderer.setSize(w, h, false); camera.aspect = w / h;
    const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), fit = o.fit || 1.55;
    fitDist = Math.max(o.distance, (1.45 * fit) / (tv * camera.aspect), (1.05 * fit) / tv);
    if (!o.manualCam) camera.position.setLength(fitDist);
    if (o.shiftX && w / h > 1.1) camera.setViewOffset(w, h, -w * o.shiftX, 0, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    if (composer) composer.setSize(w, h);
    poke(); hqShown = false;
  }
  const ro = new ResizeObserver(resize); ro.observe(canvas); resize();
  build();

  const tmpV = new THREE.Vector3(), tmpM = new THREE.Matrix4(), camSph = new THREE.Spherical(), torchPos = new THREE.Vector3(), beamAxis = new THREE.Vector3();
  const camRight = new THREE.Vector3(), camUp = new THREE.Vector3(), toGem = new THREE.Vector3(), warmCol = new THREE.Vector3(1, .72, .42);
  function updateUniforms(dt) {
    const k = Math.min(1, dt * 4);
    cur.amb += (tgt.amb - cur.amb) * k; cur.top.lerp(tgt.top, k); cur.bot.lerp(tgt.bot, k);
    cur.studio += (tgt.studio - cur.studio) * k; cur.dome += (tgt.dome - cur.dome) * k; cur.ring += (tgt.ring - cur.ring) * k;
    cur.back += (tgt.back - cur.back) * k; cur.torch += (tgt.torch - cur.torch) * k; cur.bg.lerp(tgt.bg, k); cur.floor += (tgt.floor - cur.floor) * k;
    camSph.setFromVector3(camera.position);
    if (cur.torch > .01 && !ptrActive && o.sweep !== false) { autoSweep += dt * .55; torch.az = Math.sin(autoSweep) * .8; torch.el = .5 + Math.sin(autoSweep * 1.37) * .3; torch.aimX = torch.aimY = 0; }
    const az = camSph.theta + torch.az, el = torch.el;
    if (torch.fixed) torchPos.copy(torch.fixed);
    else torchPos.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(torch.dist);
    camera.updateMatrixWorld(); camRight.setFromMatrixColumn(camera.matrixWorld, 0); camUp.setFromMatrixColumn(camera.matrixWorld, 1);
    tmpV.set(0, 0, 0).addScaledVector(camRight, torch.aimX * 2.2).addScaledVector(camUp, torch.aimY * 1.6);
    beamAxis.copy(tmpV).sub(torchPos).normalize();
    const inner = .085 * torch.width, outer = .2 * torch.width;
    toGem.copy(torchPos).negate().normalize();
    const onGem = THREE.MathUtils.smoothstep(beamAxis.dot(toGem), Math.cos(outer), Math.cos(inner));
    U.uTorchI.value = cur.torch * onGem * 2.4 * torch.power;
    // light pool on the table under the stone bounces back up into the pavilion
    const poolSpot = THREE.MathUtils.smoothstep(beamAxis.dot(tmpV.set(0, -.97, 0).sub(torchPos).normalize()), Math.cos(outer * 1.6), Math.cos(inner * .9));
    U.uFloorGlow.value = cur.torch * cur.floor * poolSpot * Math.max(0, torchPos.y / torch.dist) * .25 + (o.wall ? cur.torch * .25 * onGem : 0);
    U.uTorchW.value.copy(torchPos).normalize();
    U.uTorchCol.value.set(1, .975, .94).lerp(warmCol, torchWarm);
    U.uAmb.value = cur.amb; U.uAmbTop.value.copy(cur.top); U.uAmbBot.value.copy(cur.bot);
    U.uStudio.value = cur.studio; U.uDome.value = cur.dome; U.uRing.value = cur.ring; U.uBack.value = cur.back;
    applySigma();
    gemGroup.updateMatrixWorld();
    const ref = mesh || cab;
    const inv = tmpM.copy(ref.matrixWorld).invert();
    if (mesh) {
      gemMat.uniforms.uCamObj.value.copy(camera.position).applyMatrix4(inv);
      gemMat.uniforms.uObjToWorld.value.setFromMatrix4(mesh.matrixWorld);
      gemMat.uniforms.uTorchObj.value.copy(torchPos).applyMatrix4(inv).normalize();
    }
    receivers.forEach(m => { m.uniforms.uWorldToObj.value.copy(inv); m.uniforms.uTorchPos.value.copy(torchPos); m.uniforms.uBeamAxis.value.copy(beamAxis);
      m.uniforms.uCone.value.set(Math.cos(inner * .9), Math.cos(outer * 1.6)); m.uniforms.uBg.value.copy(cur.bg);
      m.uniforms.uFloorI.value = cur.floor; m.uniforms.uContact.value = Math.max(cur.studio, cur.dome) * .9; });
    scene.background = bgMix.k > 0 ? bgOut.copy(cur.bg).lerp(bgMix.c, bgMix.k) : cur.bg;
    cabLight.intensity = 2.4 * (cur.studio + cur.dome) + 6 * U.uTorchI.value;
    if (U.uTorchI.value > .1) cabLight.position.copy(torchPos); else cabLight.position.set(3, 5, 4);
    cabFill.intensity = .7 * (cur.studio + cur.dome) + .15 * (cur.ring + cur.back) + .03;
    if (bloom) bloom.strength = .15 + .3 * cur.torch + .2 * cur.ring;
  }

  const bgMix = { c: new THREE.Color(), k: 0 }, bgOut = new THREE.Color();
  let running = true, visible = true, last = performance.now(), frameAvg = 16;
  const tilt = new THREE.Vector2(), tiltT = new THREE.Vector2();
  const io = new IntersectionObserver(es => { visible = es[0].isIntersecting; }, { rootMargin: '100px' }); io.observe(canvas);
  function render() { if (composer) composer.render(); else renderer.render(scene, camera); }
  let raf = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!running || !visible || document.hidden) { last = now; return; }
    const dt = Math.min(.05, (now - last) / 1000); frameAvg += ((now - last) - frameAvg) * .05; last = now;
    U.uTime.value = now / 1000;
    if (controls) controls.update(); else if (o.spin !== false) gemGroup.rotation.y += dt * .3;
    if (o.onFrame) o.onFrame(dt, now);
    if (o.tilt) { tilt.lerp(tiltT.set(torch.aimX, torch.aimY), .04); gemGroup.rotation.x = -tilt.y * .18; gemGroup.rotation.z = tilt.x * .08; }
    updateUniforms(dt);
    if (hqMat && mesh && hqReady && !hqBroken) {
      const settling = Math.abs(cur.torch - tgt.torch) + Math.abs(cur.studio - tgt.studio) + Math.abs(cur.dome - tgt.dome) + Math.abs(cur.ring - tgt.ring) + Math.abs(cur.back - tgt.back) > .004;
      const moving = (controls && controls.autoRotate) || now - lastAct < 450 || settling || (cur.torch > .01 && !ptrActive && o.sweep !== false);
      if (moving) { if (mesh.material !== gemMat) mesh.material = gemMat; hqShown = false; render(); }
      else if (!hqShown) { mesh.material = hqMat; render(); hqShown = true; }
    } else render();
    if (!firstFrame) {
      firstFrame = true; o.onFirstFrame && o.onFirstFrame();
      if (hqMat) { hqCompiling = true; const probe = new THREE.Mesh(brilliant('round').geo, hqMat);
        Promise.resolve(renderer.compileAsync ? renderer.compileAsync(probe, camera, scene) : renderer.compile(probe, camera, scene))
          .then(() => { hqReady = !hqBroken; o.onLog && o.onLog(hqReady ? 'full-quality still frame ready' : 'full-quality off'); })
          .catch(e => { hqBroken = true; o.onLog && o.onLog('full-quality off: ' + e); })
          .finally(() => { hqCompiling = false; probe.geometry.dispose(); }); }
    }
    if (o.quality === 'auto') {
      if (frameAvg > 30) { if (++slowFrames > 120 && q > 0) { q--; applyQuality(); slowFrames = 0; if (q === 0) { dprCap = 1; renderer.setPixelRatio(1); resize(); } } }
      else slowFrames = Math.max(0, slowFrames - 1);
    }
  }
  raf = requestAnimationFrame(frame);

  return {
    setGem(k) { if (GEMS[k]) { gemKey = k; build(); poke(); } },
    setCut(k) { if (CUTS[k]) { cutKey = k; if (!GEMS[gemKey].cabochon) build(); poke(); } },
    setMode(m) { setMode(m); poke(); }, snapLighting, get mode() { return mode; },
    setTorch(v) { setMode(v ? 'torch' : 'studio'); if (!v) ptrActive = false; poke(); },
    get torch() { return mode === 'torch'; }, get gem() { return gemKey; }, get cut() { return cutKey; },
    setPointer(x, y) { setPointer(x, y); poke(); }, setTorchDir(a, e) { setTorchDir(a, e); poke(); }, releasePointer() { ptrActive = false; poke(); }, holdTorch() { ptrActive = true; },
    get torchState() { return { az: torch.az, el: torch.el }; },
    setBeam(w) { torch.width = w; poke(); }, setTorchPos(v) { torch.fixed = v ? v.clone() : null; torch.aimX = torch.aimY = 0; ptrActive = true; }, setTorchPower(p) { torch.power = p; },
    get torchWorld() { return torchPos; }, get torchIntensity() { return U.uTorchI.value; }, setWarm(v) { torchWarm = v ? 1 : 0; poke(); }, get warm() { return torchWarm > .5; },
    play() { if (controls) controls.autoRotate = true; poke(); }, pause() { if (controls) controls.autoRotate = false; poke(); },
    get playing() { return controls ? controls.autoRotate : true; },
    step(dir) { const start = gemGroup.rotation.y; const t0 = performance.now();
      const anim = t => { poke(); const p = Math.min(1, (t - t0) / 600); const e = 1 - Math.pow(1 - p, 3); gemGroup.rotation.y = start + dir * Math.PI / 4 * e; if (p < 1) requestAnimationFrame(anim); }; requestAnimationFrame(anim); },
    renderNow() { updateUniforms(1); render(); },
    shotSquare(size = 420) { const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d');
      const W = canvas.width, H = canvas.height, s = Math.min(W, H) * .78; x.drawImage(canvas, (W - s) / 2, (H - s) / 2 + s * .02, s, s, 0, 0, size, size); return c.toDataURL('image/webp', .86); },
    setBgMix(c, k) { bgMix.c.set(c); bgMix.k = k; },
    setQuality(v) { q = v; applyQuality(); }, get quality() { return q; },
    pauseRender() { running = false; }, resumeRender() { running = true; last = performance.now(); },
    dispose() { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); controls && controls.dispose();
      scene.traverse(x => { if (x.geometry) x.geometry.dispose(); if (x.material) x.material.dispose(); });
      U.uPlanes.value && U.uPlanes.value.dispose(); eyeTexture && eyeTexture.dispose(); composer && composer.dispose(); renderer.dispose(); },
    renderer, scene, camera, gemGroup, controls
  };
}
