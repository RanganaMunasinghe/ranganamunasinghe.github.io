// Cinematic intro: a hand raises a sapphire into a torch beam; the light that comes through
// the stone turns the room sapphire blue, then the page moves on to /collections.
// The stone is the same optical renderer as the collection (gem3d.js); the blue spread
// after the beam is an artistic transition, not a claim about how sapphires behave.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createGemViewer } from '../gem3d.js';
import { captureRest, solvePinch } from './handpose.js';

const SAPPHIRE = new THREE.Color('#2f5cff');

function beamMaterial(color, softness) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uI: { value: 0 }, uCol: { value: new THREE.Color(color) }, uTime: { value: 0 }, uSoft: { value: softness } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uI, uTime, uSoft; uniform vec3 uCol; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){
        float edge = pow(abs(dot(vN, vV)), uSoft);              // soft edges of the cone
        float along = smoothstep(0., .08, vUv.y) * (1. - smoothstep(.55, 1., vUv.y));
        float dust = .75 + .25 * n2(vec2(vUv.x * 18., vUv.y * 9. - uTime * .15));
        float a = edge * along * dust * uI;
        gl_FragColor = vec4(uCol * a, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
}

export async function runIntro({ canvas, reduce, onCaption, onDone, onReady, onFail, onFirstFrame }) {
  const mobile = matchMedia('(max-width: 860px), (pointer: coarse)').matches;
  const portrait = () => innerWidth / innerHeight < .9;
  const S = { hand: 0, torch: 0, blue: 0, expand: 0, cam: 0, flicker: 1 };
  let ready = false, finished = false;
  const camPos = new THREE.Vector3(), look = new THREE.Vector3();
  const v = createGemViewer(canvas, { gem: 'sapphire', cut: 'oval', controls: false, spin: false, floor: false, mode: 'torch', dark: true, darkBg: '#020308',
    manualCam: true, sweep: false, fov: 26, bloom: true, distance: 20, onFail, onFirstFrame, onFrame: (dt, now) => { if (ready) frame(dt, now); } });
  const { scene, camera, renderer, gemGroup } = v;
  renderer.shadowMap.enabled = !mobile; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  v.setTorchPower(0);

  /* ---------- hand ---------- */
  // glTF with the buffer embedded, served as JSON (MIT-licensed WebXR generic hand)
  const handJson = await (await fetch(new URL('../assets/hand-right.gltf.json', import.meta.url))).text();
  const gltf = await new Promise((res, rej) => new GLTFLoader().parse(handJson, '', res, rej));
  const handScene = gltf.scene; let skinned;
  handScene.traverse(o => { if (o.isSkinnedMesh) skinned = o; });
  const skin = new THREE.MeshPhysicalMaterial({ color: '#6e4430', roughness: .55, metalness: 0, sheen: .6, sheenColor: new THREE.Color('#e08a66'), sheenRoughness: .5, clearcoat: .12, clearcoatRoughness: .5 });
  skinned.material = skin; skinned.castShadow = skinned.receiveShadow = true; skinned.frustumCulled = false;
  const rest = captureRest(skinned.skeleton.bones);
  const pose = { index: [null, -.55, -.6, -.35], middle: [null, -1.1, -1.3, -.8], ring: [null, -1.25, -1.4, -.8], pinky: [null, -1.35, -1.3, -.8] };
  const { B } = solvePinch(skinned.skeleton.bones, rest, pose, .026);
  const K = 2.4 / .026;                       // hand scale: the pinch spans about 2.4 units
  handScene.scale.setScalar(K);
  const inner = new THREE.Group(), root = new THREE.Group(); inner.add(handScene); root.add(inner); scene.add(root);
  root.updateMatrixWorld(true);
  const wp = n => B[n].getWorldPosition(new THREE.Vector3());
  const mid = wp('thumb-tip').add(wp('index-finger-tip')).multiplyScalar(.5);
  // the stone sits just beyond the fingertips, held at its girdle, so most of it is in clear view
  const tipDir = mid.clone().sub(wp('wrist')).normalize();
  inner.position.copy(mid).addScaledVector(tipDir, 1.25).negate(); root.updateMatrixWorld(true);

  // camera direction (from the stone towards the camera), seen from the thumb side
  const Vh = new THREE.Vector3(.3, .2, -1).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const fwd = Vh.clone().negate(), right = new THREE.Vector3().crossVectors(fwd, up).normalize(), cUp = new THREE.Vector3().crossVectors(right, fwd);
  // roll the hand about the view axis so the fingers point up-left: the hand comes in from the right
  const f = new THREE.Vector3().subVectors(new THREE.Vector3(), wp('wrist')).normalize();
  const a0 = Math.atan2(f.dot(cUp), f.dot(right)), a1 = Math.atan2(.62, -.78);
  root.quaternion.setFromAxisAngle(Vh, a1 - a0); root.updateMatrixWorld(true);
  const restQ = root.quaternion.clone();
  // the stone: long axis between thumb and index, table turned towards the camera
  const u = wp('index-finger-tip').sub(wp('thumb-tip')).normalize();
  const y = Vh.clone().addScaledVector(u, -Vh.dot(u)).normalize().lerp(up, .2).normalize();
  const z = new THREE.Vector3().crossVectors(u, y).normalize(); const y2 = new THREE.Vector3().crossVectors(z, u);
  gemGroup.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, y2, z)); gemGroup.scale.setScalar(1.35);

  /* ---------- torch ---------- */
  const torchGroup = new THREE.Group(); scene.add(torchGroup);
  const prof = [[0, 0], [.62, 0], [.66, .1], [.66, 5.6], [.62, 5.7], [.6, 6.6], [.95, 8.4], [1.06, 8.5], [1.06, 9.6], [1, 9.7], [0, 9.7]].map(([r, h]) => new THREE.Vector2(r, h - 9.7));
  const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 64), new THREE.MeshPhysicalMaterial({ color: '#16171a', metalness: .85, roughness: .36, clearcoat: .35, clearcoatRoughness: .3 }));
  const knurl = new THREE.Mesh(new THREE.CylinderGeometry(.675, .675, 3.2, 64, 1, true), new THREE.MeshPhysicalMaterial({ color: '#232428', metalness: .9, roughness: .6 }));
  knurl.position.y = -6.2;
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(1.02, .07, 16, 64), new THREE.MeshPhysicalMaterial({ color: '#b9bcc2', metalness: 1, roughness: .22 }));
  bezel.rotation.x = Math.PI / 2; bezel.position.y = -.02;
  const lensMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(.05, .05, .05) });
  const lens = new THREE.Mesh(new THREE.CircleGeometry(.96, 48), lensMat); lens.rotation.x = -Math.PI / 2; lens.position.y = .001;
  [body, knurl].forEach(m => { m.castShadow = true; m.receiveShadow = true; });
  torchGroup.add(body, knurl, bezel, lens);
  const P0 = portrait();
  // vertical shot: the torch comes down from the upper left so torch, stone and hand all fit a phone screen
  const T = P0 ? new THREE.Vector3().addScaledVector(right, -4.4).addScaledVector(cUp, 7.4).addScaledVector(Vh, 2.4)
               : new THREE.Vector3().addScaledVector(right, -10.5).addScaledVector(cUp, 2.6).addScaledVector(Vh, 3.2);
  torchGroup.position.copy(T);
  torchGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), T.clone().negate().normalize());
  const lensPos = T.clone().addScaledVector(T.clone().negate().normalize(), .05);
  v.setTorchPos(lensPos); v.setBeam(1.25);

  // light on the hand: white from the torch, then the blue that has passed through the stone
  const spot = new THREE.SpotLight('#fff4e6', 0, 60, .2, .55, 1.1); spot.position.copy(lensPos); spot.target.position.set(0, 0, 0);
  spot.castShadow = true; spot.shadow.mapSize.set(1024, 1024); spot.shadow.bias = -.0004; spot.shadow.radius = 4;
  const blueL = new THREE.PointLight(SAPPHIRE, 0, 16, 1.5); blueL.position.copy(right.clone().multiplyScalar(1.2).add(Vh.clone().multiplyScalar(.6)));
  const rim = new THREE.DirectionalLight('#8da6ff', 0); rim.position.copy(Vh.clone().negate().multiplyScalar(5).add(new THREE.Vector3(0, 6, 0)));
  const amb = new THREE.HemisphereLight('#26304f', '#020203', .35);
  scene.add(spot, spot.target, blueL, rim, amb);

  // beams: white from the lens to the stone, blue onwards from the stone
  const toGem = lensPos.clone().negate(); const Lw = toGem.length(); toGem.normalize();
  const white = new THREE.Mesh(new THREE.CylinderGeometry(1.25, .9, Lw * 1.08, 48, 1, true), beamMaterial('#fff3df', 1.6));
  white.position.copy(lensPos).addScaledVector(toGem, Lw * .54); white.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), toGem);
  const blueLen = 26;
  const blueBeam = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 5.5, blueLen, 48, 1, true), beamMaterial('#3a6bff', 1.2));
  blueBeam.position.copy(toGem).multiplyScalar(blueLen * .5 + .4); blueBeam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), toGem);
  white.renderOrder = blueBeam.renderOrder = 5; scene.add(white, blueBeam);

  // dust in the air, lit only where a beam passes
  const N = mobile ? 180 : 520, dp = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) { const t = Math.random() * 1.4 - .35, rr = Math.sqrt(Math.random()) * 2.4;
    const p = lensPos.clone().lerp(toGem.clone().multiplyScalar(18), t); const a = Math.random() * 6.283;
    const o1 = new THREE.Vector3().crossVectors(toGem, up).normalize(), o2 = new THREE.Vector3().crossVectors(toGem, o1);
    p.addScaledVector(o1, Math.cos(a) * rr).addScaledVector(o2, Math.sin(a) * rr); dp.set([p.x, p.y, p.z], i * 3); seed[i] = Math.random(); }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3)); dg.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const dustMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uW: { value: 0 }, uB: { value: 0 }, uTime: { value: 0 }, uLens: { value: lensPos }, uDir: { value: toGem }, uPx: { value: renderer.getPixelRatio() } },
    vertexShader: `attribute float seed; uniform float uW, uB, uTime, uPx; uniform vec3 uLens, uDir; varying vec3 vC; varying float vA;
      void main(){ vec3 p = position + vec3(sin(uTime*.2+seed*30.)*.25, cos(uTime*.15+seed*20.)*.2, sin(uTime*.18+seed*9.)*.2);
        vec3 rel = p - uLens; float t = dot(rel, uDir); float d = length(rel - uDir * t);
        float L = length(uLens);
        float inW = (t > 0. && t < L) ? (1. - smoothstep(.0, 1.3 + .02 * t, d)) : 0.;
        float inB = t > L ? (1. - smoothstep(0., 1.2 + (t - L) * .17, d)) : 0.;
        vA = inW * uW + inB * uB * .9; vC = mix(vec3(1., .95, .88), vec3(.25, .45, 1.), clamp(inB * uB * 2., 0., 1.));
        vec4 mv = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = (1.5 + seed * 2.5) * uPx * (22. / -mv.z); }`,
    fragmentShader: `varying vec3 vC; varying float vA; void main(){ float d = length(gl_PointCoord - .5); float a = smoothstep(.5, 0., d) * vA * .8; if (a < .01) discard; gl_FragColor = vec4(vC * a, a); }` });
  const dust = new THREE.Points(dg, dustMat); dust.frustumCulled = false; scene.add(dust);

  // full-screen sapphire light: rays + caustic ripples spreading from the stone
  const veilMat = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false,
    uniforms: { uP: { value: 0 }, uC: { value: new THREE.Vector2() }, uAsp: { value: 1 }, uTime: { value: 0 } },
    vertexShader: `varying vec2 vS; void main(){ vS = position.xy; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: `uniform float uP, uAsp, uTime; uniform vec2 uC; varying vec2 vS;
      float h(float x){ return fract(sin(x * 127.1) * 43758.5); }
      float n1(float x){ float i = floor(x), f = fract(x); f = f*f*(3.-2.*f); return mix(h(i), h(i + 1.), f); }
      // interference of a few refracted wavefronts: bright thin lines, like light through a faceted stone
      float caustic(vec2 p){ float t = uTime * .3, c = 0.;
        for (int n = 0; n < 3; n++) { float fn = float(n); vec2 q = p * (1. + fn * .7) + vec2(sin(t + fn * 2.1), cos(t * .8 + fn));
          c += pow(1. - abs(sin(q.x + sin(q.y * 1.3 + t) * 1.2)), 6.) * pow(1. - abs(sin(q.y + sin(q.x * 1.1 - t) * 1.2)), 2.); }
        return clamp(c / 3., 0., 1.); }
      void main(){
        vec2 d = (vS - uC) * vec2(uAsp, 1.); float r = length(d), ang = atan(d.y, d.x);
        float R = mix(.0, 3.2, uP);
        float rays = pow(n1(ang * 7. + uTime * .05) * .55 + n1(ang * 17. - uTime * .08) * .3 + n1(ang * 41. + r * 2.) * .15, 3.);
        float core = exp(-r / max(R * .45, .001));
        float front = 1. - smoothstep(R * .15, R, r);
        float cs = caustic(d * 3.2 + uC * 2.) * front;
        vec3 deep = mix(vec3(.006, .018, .085), vec3(.03, .085, .36), exp(-r * 1.1));
        float fadeRays = 1. - smoothstep(.45, 1., uP);
        vec3 col = deep * front + vec3(.22, .4, 1.) * (rays * core * .55 * fadeRays + cs * .22 * (1. - uP * .7));
        float a = clamp(front * smoothstep(.25, 1., uP) + rays * core * .55 * smoothstep(0., .3, uP), 0., 1.);
        col = clamp(col, 0., 4.); gl_FragColor = vec4(col, clamp(a, 0., 1.) * smoothstep(0., .05, uP));
        #include <colorspace_fragment>
      }` });
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), veilMat); veil.frustumCulled = false; veil.renderOrder = 999; scene.add(veil);

  /* ---------- per-frame staging ---------- */
  const tmp = new THREE.Vector3(), qSway = new THREE.Quaternion();
  function frame(dt, now) {
    const t = now / 1000, P = portrait();
    // camera: a slow push-in with a little drift
    const dist = THREE.MathUtils.lerp(P ? 58 : 44, P ? 46 : 31, S.cam) - S.expand * 4;
    const yaw = THREE.MathUtils.lerp(-.1, .06, S.cam);
    camPos.copy(Vh).applyAxisAngle(up, yaw).multiplyScalar(dist);
    camera.position.copy(camPos); camera.up.copy(up);
    look.set(0, 0, 0).addScaledVector(right, (P ? .9 : -2.6) * (1 - S.cam * (P ? .2 : .6))).addScaledVector(cUp, P ? 2.2 - S.cam * 1.2 : 0);
    camera.lookAt(look); camera.updateMatrixWorld();
    // hand enters from the lower right, holding the stone; a slight living sway
    const e = 1 - S.hand;
    root.position.copy(right).multiplyScalar(e * (P ? 9 : 16)).addScaledVector(cUp, -e * (P ? 16 : 9) + Math.sin(t * .9) * .08 * S.hand).addScaledVector(Vh, Math.sin(t * .6) * .05);
    root.quaternion.copy(restQ).premultiply(qSway.setFromAxisAngle(Vh, Math.sin(t * .7) * .012));
    gemGroup.position.copy(root.position);
    // torch
    const p = S.torch * S.flicker;
    v.setTorchPower(p);
    lensMat.color.setScalar(.05 + p * 4.5);
    spot.intensity = p * 260; spot.target.position.copy(gemGroup.position); spot.target.updateMatrixWorld();
    white.material.uniforms.uI.value = p * .16; white.material.uniforms.uTime.value = t;
    blueBeam.position.copy(gemGroup.position).addScaledVector(toGem, blueLen * .5 + .4);
    blueBeam.material.uniforms.uI.value = S.blue * p * .34; blueBeam.material.uniforms.uTime.value = t;
    blueL.position.copy(gemGroup.position).addScaledVector(right, 1.4).addScaledVector(Vh, .8);
    blueL.intensity = S.blue * p * 45 + S.expand * 140;
    // the room itself takes on the colour of the light that came through the stone
    v.setBgMix('#0a1f6e', Math.min(1, S.expand * 1.4) * .85);
    amb.color.set('#26304f').lerp(SAPPHIRE, S.expand); amb.intensity = .35 + S.expand * 2.2;
    rim.intensity = .7 + S.blue * .6;
    dustMat.uniforms.uW.value = p; dustMat.uniforms.uB.value = S.blue * p; dustMat.uniforms.uTime.value = t;
    // veil follows the stone on screen
    tmp.copy(gemGroup.position).project(camera);
    veilMat.uniforms.uC.value.set(tmp.x, tmp.y); veilMat.uniforms.uAsp.value = camera.aspect; veilMat.uniforms.uTime.value = t;
    veilMat.uniforms.uP.value = S.expand; veil.visible = S.expand > .001;
  }

  ready = true;
  onReady && onReady();
  const gsap = window.gsap;
  if (reduce || !gsap) {
    Object.assign(S, { hand: 1, torch: 1, blue: .6, cam: .6 });
    onCaption && onCaption('Hold Ceylon to the light.');
    return { v, finish() {} };
  }
  const tl = gsap.timeline({ onComplete: () => { finished = true; onDone && onDone(); } });
  tl.to(S, { hand: 1, duration: 2.4, ease: 'power3.out' }, .2)
    .call(() => onCaption && onCaption('Ratnapura, Sri Lanka'), null, .5)
    .to(S, { torch: 1, duration: .08, ease: 'none' }, 2.0)
    .to(S, { flicker: .35, duration: .06, yoyo: true, repeat: 3, ease: 'none' }, 2.08)
    .call(() => onCaption && onCaption('Every dealer here carries a torch.'), null, 2.4)
    .to(S, { cam: 1, duration: 4.2, ease: 'power2.inOut' }, 1.6)
    .to(S, { blue: 1, duration: 2.2, ease: 'power2.inOut' }, 3.6)
    .call(() => onCaption && onCaption('Hold Ceylon to the light.'), null, 4.4)
    .to(S, { expand: 1, duration: 2.6, ease: 'power2.in' }, 6.0)
    .call(() => onCaption && onCaption(''), null, 7.2);
  const QS = new URLSearchParams(location.search);
  if (QS.has('paused')) tl.pause();
  // offline capture for the phone video: deterministic time, one frame per call
  if (QS.has('capture')) {
    tl.eventCallback('onComplete', null); tl.pause(); v.pauseRender();
    return { v, timeline: tl, shot(t) { tl.seek(t, true); frame(1 / 30, t * 1000); v.renderNow(); return renderer.domElement.toDataURL('image/jpeg', .94); } };
  }
  return { v, timeline: tl, skip() { tl.progress(1); } };
}
