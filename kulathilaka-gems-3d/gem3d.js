// Kulathilaka Gems — real-time 3D gem engine (three.js r170)
// Faceted cuts built procedurally, physical transmission material with dispersion,
// a torch light that makes the stone glow from inside, and twinkling facet sparkles.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const GEMS = {
  sapphire:     { name: 'Royal Blue Sapphire', variety: 'Corundum', color: '#2a4fd6', att: '#0d2aa8', dist: .32, ior: 1.77, disp: .3, glow: '#3d6bff' },
  cornflower:   { name: 'Cornflower Sapphire', variety: 'Corundum', color: '#6d8cf0', att: '#3f63d8', dist: .55, ior: 1.77, disp: .3, glow: '#8aa6ff' },
  padparadscha: { name: 'Padparadscha Sapphire', variety: 'Corundum', color: '#ffb59a', att: '#ff8a6e', dist: .9, ior: 1.77, disp: .3, glow: '#ff8a6a' },
  ruby:         { name: 'Ceylon Ruby', variety: 'Corundum', color: '#e8203f', att: '#c0062a', dist: .5, ior: 1.77, disp: .3, glow: '#ff2a4f' },
  alexandrite:  { name: 'Alexandrite', variety: 'Chrysoberyl', color: '#2f9d78', att: '#11704e', dist: .38, ior: 1.75, disp: .25, glow: '#3fd8a0',
                  torchColor: '#c43a72', torchAtt: '#8e1450', torchGlow: '#ff3f8a' },
  yellow:       { name: 'Canary Sapphire', variety: 'Corundum', color: '#ffc93a', att: '#e59a00', dist: .5, ior: 1.77, disp: .3, glow: '#ffcf4a' },
  catseye:      { name: "Cat's Eye", variety: 'Chrysoberyl', color: '#c9a03a', att: '#8a6410', dist: .4, ior: 1.75, disp: .1, glow: '#ffd36a', cabochon: true }
};
export const CUTS = { oval: 'Oval', cushion: 'Cushion', round: 'Round' };

/* ---------- geometry ---------- */
function girdle(shape) {
  if (shape === 'oval') { const a = 1.3, b = 1; return t => a * b / Math.sqrt((b * Math.cos(t)) ** 2 + (a * Math.sin(t)) ** 2); }
  if (shape === 'cushion') { const p = 3.4, a = 1.12, b = 1; return t => Math.pow(Math.abs(Math.cos(t) / a) ** p + Math.abs(Math.sin(t) / b) ** p, -1 / p); }
  return () => 1;
}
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
    tri(top, T[i], T[i1]);                 // table
    tri(T[i], T[i1], C[i]);                // star
    quad(C[im], T[i], C[i], G1[g]);        // bezel (kite)
    tri(C[i], G1[g], G1[g1]); tri(C[i], G1[g1], G1[g2]); // upper girdle
    tri(G2[g], G2[g1], P[i]); tri(G2[g1], G2[g2], P[i]); // lower girdle
    quad(G2[g], P[i], cul, P[im]);         // pavilion main
  }
  for (let j = 0; j < 2 * n; j++) { const j1 = (j + 1) % (2 * n); quad(G1[j], G1[j1], G2[j1], G2[j]); } // girdle band
  const pos = [];
  const c0 = new THREE.Vector3(0, -.1, 0);
  for (const [a, b, c] of tris) {
    const nrm = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    const cen = new THREE.Vector3().add(a).add(b).add(c).divideScalar(3).sub(c0);
    if (nrm.dot(cen) < 0) pos.push(a, c, b); else pos.push(a, b, c);
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pos);
  geo.computeVertexNormals();
  const sparkPts = [...T, ...C, ...G1.filter((_, k) => k % 2), ...P].map(v => v.clone());
  return { geo, sparkPts };
}
function cabochon() {
  const g = new THREE.SphereGeometry(1, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2);
  g.scale(1.25, .72, .95);
  g.translate(0, -.2, 0);
  return { geo: g, sparkPts: [] };
}

/* ---------- textures ---------- */
function radialTex(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 256) {
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2); g.addColorStop(0, inner); g.addColorStop(1, outer);
  x.fillStyle = g; x.fillRect(0, 0, size, size); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function eyeTex() { // chatoyant band for cat's eye
  const c = document.createElement('canvas'); c.width = 256; c.height = 256; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 256, 0); [[0,"#000"],[.225,"#000"],[.25,"#fff"],[.275,"#000"],[.725,"#000"],[.75,"#fff"],[.775,"#000"],[1,"#000"]].forEach(([p,c])=>g.addColorStop(p,c));
  x.fillStyle = g; x.fillRect(0, 0, 256, 256); const t = new THREE.CanvasTexture(c); return t;
}

/* ---------- viewer ---------- */
export function createGemViewer(canvas, opts = {}) {
  const o = Object.assign({ gem: 'sapphire', cut: 'oval', autoRotate: true, controls: true, torch: false, dark: false, bloom: true, fov: 30, distance: 5.2 }, opts);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: !!o.snapshots });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .95;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
  const camera = new THREE.PerspectiveCamera(o.fov, 1, .1, 100);
  camera.position.set(0, 1.55, o.distance);
  camera.lookAt(0, 0, 0);

  const key = new THREE.DirectionalLight('#ffffff', 2.2); key.position.set(3, 5, 4); scene.add(key);
  const rim = new THREE.DirectionalLight('#cfe0ff', 1.2); rim.position.set(-4, 2, -3); scene.add(rim);
  const torch = new THREE.SpotLight('#fff1d6', 0, 20, .22, .6, 1.2); torch.position.set(0, 1, 6); scene.add(torch); scene.add(torch.target);
  const inner = new THREE.PointLight('#ffffff', 0, 4, 1.4); scene.add(inner);

  const gemGroup = new THREE.Group(); scene.add(gemGroup);
  const mat = new THREE.MeshPhysicalMaterial({ metalness: 0, roughness: 0, transmission: 1, thickness: 1.4, ior: 1.77, dispersion: .3,
    specularIntensity: 1, specularColor: new THREE.Color('#ffffff'), clearcoat: 0, flatShading: true, envMapIntensity: .9, side: THREE.FrontSide });
  const innerMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
  let mesh = null, core = null, sparks = null;

  const BG_LIGHT = new THREE.Color(o.bg || '#f3f1ec'), BG_DARK = new THREE.Color('#04060c'), DARK0 = new THREE.Color(o.darkBg || '#070a14');
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShaderMaterial({
    uniforms: { uBg: { value: new THREE.Color(o.dark ? (o.darkBg || '#070a14') : BG_LIGHT) }, uGlow: { value: new THREE.Color('#ffffff') }, uHit: { value: 0 }, uC: { value: new THREE.Vector2(0, 0) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 uBg; uniform vec3 uGlow; uniform float uHit; uniform vec2 uC; varying vec2 vUv; void main(){ vec2 p = (vUv - .5) * 30.0 - uC; float d = length(p); float g = exp(-d*d/5.0) * uHit; float vig = smoothstep(16.0, 4.0, d); vec3 c = uBg * mix(.86, 1.0, vig) + uGlow * g * .95; gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n}' }));
  backdrop.position.set(0, 0, -3.2); scene.add(backdrop);
  scene.background = new THREE.Color(o.dark ? (o.darkBg || '#070a14') : BG_LIGHT);
  // glow behind the stone + light pool cast by the torch + soft contact shadow
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTex(), color: '#ffffff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.scale.set(2.6, 2.6, 1); glow.position.set(0, 0, -1.2); scene.add(glow);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: radialTex(), color: '#ffffff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  pool.rotation.x = -Math.PI / 2; pool.position.y = -.93; pool.scale.set(3.4, 2.4, 1); scene.add(pool);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: radialTex('rgba(0,0,0,.55)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = -.95; shadow.scale.set(3.6, 2.6, 1); scene.add(shadow);

  // sparkle shader (star glints on facet corners)
  const sparkMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPx: { value: renderer.getPixelRatio() }, uAmt: { value: 1 } },
    vertexShader: `attribute float seed; uniform float uTime; uniform float uPx; uniform float uAmt; varying float vA;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vec3 n = normalize(normalMatrix * normalize(position));
        vec3 v = normalize(-mv.xyz); float f = pow(max(dot(n, normalize(v + vec3(.3,.6,.4))),0.0), 28.0);
        float tw = .5 + .5*sin(uTime*3.0 + seed*40.0); vA = f * tw * uAmt; gl_Position = projectionMatrix * mv;
        gl_PointSize = (14.0 + 26.0*vA) * uPx * (4.0 / -mv.z); }`,
    fragmentShader: `varying float vA; void main(){ vec2 p = gl_PointCoord - .5; float d = length(p);
        float star = max(0.0, 1.0 - abs(p.x)*18.0) * max(0.0, 1.0 - abs(p.y)*2.2) + max(0.0, 1.0 - abs(p.y)*18.0) * max(0.0, 1.0 - abs(p.x)*2.2);
        float core = smoothstep(.18, 0.0, d); float a = (star*.8 + core) * vA; if (a < .01) discard; gl_FragColor = vec4(vec3(1.0), a); }` });

  let gemKey = o.gem, cutKey = o.cut, torchOn = o.torch, hit = 0, hitT = 0, colorMix = 0;
  const colA = new THREE.Color(), colB = new THREE.Color(), attA = new THREE.Color(), attB = new THREE.Color(), glowCol = new THREE.Color();

  function build() {
    if (mesh) { gemGroup.remove(mesh); mesh.geometry.dispose(); }
    if (core) { gemGroup.remove(core); }
    if (sparks) { gemGroup.remove(sparks); sparks.geometry.dispose(); }
    const g = GEMS[gemKey];
    const { geo, sparkPts } = g.cabochon ? cabochon() : brilliant(cutKey);
    mesh = new THREE.Mesh(geo, mat); gemGroup.add(mesh);
    core = new THREE.Mesh(geo.clone().scale(.55, .55, .55), innerMat); gemGroup.add(core);
    if (sparkPts.length) {
      const sg = new THREE.BufferGeometry().setFromPoints(sparkPts.map(v => v.clone().multiplyScalar(1.01)));
      sg.setAttribute('seed', new THREE.BufferAttribute(new Float32Array(sparkPts.length).map(() => Math.random()), 1));
      sparks = new THREE.Points(sg, sparkMat); gemGroup.add(sparks);
    } else sparks = null;
    mat.flatShading = !g.cabochon; mat.ior = g.ior; mat.dispersion = g.disp;
    mat.transmission = g.cabochon ? .35 : 1; mat.roughness = g.cabochon ? .18 : 0;
    mat.emissiveMap = g.cabochon ? eyeTex() : null; mat.emissive = new THREE.Color(g.cabochon ? '#ffffff' : g.glow); mat.emissiveIntensity = g.cabochon ? .9 : .12;
    mat.needsUpdate = true;
    colA.set(g.color); attA.set(g.att); colB.set(g.torchColor || g.color); attB.set(g.torchAtt || g.att);
    mat.attenuationDistance = g.dist * 1.0;
    applyColor();
  }
  function applyColor() {
    const g = GEMS[gemKey];
    mat.color.copy(colA).lerp(colB, colorMix); mat.attenuationColor.copy(attA).lerp(attB, colorMix);
    glowCol.set(g.glow).lerp(new THREE.Color(g.torchGlow || g.glow), colorMix);
    glow.material.color.copy(glowCol); pool.material.color.copy(glowCol); inner.color.copy(glowCol); innerMat.color.copy(glowCol);
    backdrop.material.uniforms.uGlow.value.copy(glowCol); if (!g.cabochon) mat.emissive.copy(glowCol);
  }

  let composer = null, bloom = null;
  if (o.bloom) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), o.dark ? .55 : 0, .5, .82); composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  let controls = null;
  if (o.controls) {
    controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true; controls.dampingFactor = .07; controls.enablePan = false;
    controls.minDistance = 3.2; controls.maxDistance = 8; controls.rotateSpeed = .8;
    controls.autoRotate = o.autoRotate; controls.autoRotateSpeed = 1.6;
    controls.addEventListener('start', () => { controls.autoRotate = false; });
  }

  // torch pointer (normalised -1..1 inside the canvas)
  const ptr = new THREE.Vector2(.35, .2); let ptrActive = false, autoSweep = 0;
  const ray = new THREE.Raycaster(), planeZ = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), hitPt = new THREE.Vector3();
  function setPointer(nx, ny) { ptr.set(nx, ny); ptrActive = true; }

  function resize() {
    const r = canvas.getBoundingClientRect(); const w = Math.max(1, r.width), h = Math.max(1, r.height);
    renderer.setSize(w, h, false); camera.aspect = w / h;
    const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), fit = o.fit || 1.55;
    const dist = Math.max(o.distance, (1.45 * fit) / (tv * camera.aspect), (1.05 * fit) / tv);
    camera.position.setLength(dist);
    if (o.shiftX && w / h > 1.1) camera.setViewOffset(w, h, -w * o.shiftX, 0, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    if (composer) { composer.setSize(w, h); }
  }
  const ro = new ResizeObserver(resize); ro.observe(canvas); resize();

  build();
  scene.environmentIntensity = o.dark ? .5 : 1;

  let running = true, visible = true, last = performance.now(), tilt = new THREE.Vector2();
  const io = new IntersectionObserver(es => { visible = es[0].isIntersecting; }, { rootMargin: '100px' }); io.observe(canvas);
  function frame(now) {
    requestAnimationFrame(frame);
    if (!running || !visible) return;
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    sparkMat.uniforms.uTime.value = now / 1000;
    if (controls) controls.update(); else gemGroup.rotation.y += dt * .35;
    // torch
    if (torchOn) {
      if (!ptrActive) { autoSweep += dt * .7; const cx = camera.view && camera.view.enabled ? o.shiftX * 2 : 0; ptr.set(cx + Math.cos(autoSweep) * .3, Math.sin(autoSweep * 1.3) * .3); }
      ray.setFromCamera(ptr, camera); ray.ray.intersectPlane(planeZ, hitPt);
      const d = hitPt.length(); hitT = THREE.MathUtils.clamp(1 - (d - .25) / 1.25, 0, 1);
      torch.position.copy(camera.position).add(new THREE.Vector3(hitPt.x * .3, hitPt.y * .3, 0));
      torch.target.position.copy(hitPt); torch.intensity = 160;
      pool.position.x = -hitPt.x * .6; pool.position.z = -1.2 - hitT * .4;
      glow.position.set(-hitPt.x * .35, -hitPt.y * .35, -1.4);
    } else { hitT = 0; torch.intensity = THREE.MathUtils.lerp(torch.intensity, 0, .1); }
    hit += (hitT - hit) * Math.min(1, dt * 8);
    const want = torchOn ? 1 : 0; colorMix += (want - colorMix) * Math.min(1, dt * 3);
    if (GEMS[gemKey].torchColor) applyColor();
    inner.intensity = hit * 14; innerMat.opacity = hit * .2;
    if (!GEMS[gemKey].cabochon) mat.emissiveIntensity = .12 + hit * .9;
    glow.material.opacity = hit * .45; glow.scale.setScalar(2.2 + hit * 1.2);
    backdrop.material.uniforms.uHit.value = hit * (torchOn ? 1 : 0);
    backdrop.material.uniforms.uC.value.set(-hitPt.x * .9, -hitPt.y * .9 + .3);
    const bgT = torchOn ? (o.dark ? DARK0 : BG_DARK) : (o.dark ? DARK0 : BG_LIGHT); backdrop.material.uniforms.uBg.value.lerp(bgT, .08); scene.background.lerp(bgT, .08);
    pool.material.opacity = hit * .85;
    key.intensity = THREE.MathUtils.lerp(key.intensity, torchOn ? (o.dark ? .6 : .15) : 2.2, .08);
    rim.intensity = THREE.MathUtils.lerp(rim.intensity, torchOn ? .1 : 1.2, .08);
    scene.environmentIntensity = THREE.MathUtils.lerp(scene.environmentIntensity, torchOn ? .14 : (o.dark ? .55 : 1), .08);
    shadow.material.opacity = 1 - (torchOn ? .7 : 0);
    sparkMat.uniforms.uAmt.value = torchOn ? .6 + hit : 1;
    if (o.tilt) { tilt.lerp(ptr, .05); gemGroup.rotation.x = -tilt.y * .25; gemGroup.rotation.z = tilt.x * .12; }
    if (bloom) bloom.strength = THREE.MathUtils.lerp(bloom.strength, torchOn || o.dark ? .55 : 0, .1);
    if (composer && bloom.strength > .02) composer.render(); else renderer.render(scene, camera);
  }
  requestAnimationFrame(frame);

  return {
    setGem(k) { if (GEMS[k]) { gemKey = k; build(); } },
    setCut(k) { if (CUTS[k]) { cutKey = k; if (!GEMS[gemKey].cabochon) build(); } },
    setTorch(v) { torchOn = !!v; if (!v) ptrActive = false; },
    get torch() { return torchOn; }, get gem() { return gemKey; }, get cut() { return cutKey; },
    setPointer, releasePointer() { ptrActive = false; },
    play() { if (controls) controls.autoRotate = true; }, pause() { if (controls) controls.autoRotate = false; },
    get playing() { return controls ? controls.autoRotate : true; },
    step(dir) { const s = { v: 0 }; const start = gemGroup.rotation.y; const t0 = performance.now();
      const anim = (t) => { const p = Math.min(1, (t - t0) / 600); const e = 1 - Math.pow(1 - p, 3); gemGroup.rotation.y = start + dir * Math.PI / 4 * e; if (p < 1) requestAnimationFrame(anim); }; requestAnimationFrame(anim); },
    snapshot(k, c, size = 420) { // render a still for thumbnails
      const pk = gemKey, pc = cutKey, ry = gemGroup.rotation.y; gemKey = k; cutKey = c || pc; build();
      gemGroup.rotation.y = .6; const r = canvas.getBoundingClientRect();
      renderer.setSize(size, size, false); camera.aspect = 1; camera.clearViewOffset(); camera.updateProjectionMatrix(); if (composer) composer.setSize(size, size);
      sparkMat.uniforms.uTime.value = 1.3; renderer.render(scene, camera); renderer.render(scene, camera);
      const url = canvas.toDataURL('image/png');
      gemKey = pk; cutKey = pc; build(); gemGroup.rotation.y = ry; resize(); return url; },
    renderNow() { renderer.render(scene, camera); },
    shotSquare(size = 420) { const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d');
      const W = canvas.width, H = canvas.height, s = Math.min(W, H) * .78; x.fillStyle = '#f3f1ec'; x.fillRect(0, 0, size, size);
      x.drawImage(canvas, (W - s) / 2, (H - s) / 2 + s * .02, s, s, 0, 0, size, size); return c.toDataURL('image/webp', .86); },
    pauseRender() { running = false; }, resumeRender() { running = true; last = performance.now(); },
    renderer, scene, camera
  };
}
