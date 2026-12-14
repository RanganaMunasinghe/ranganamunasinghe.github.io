// Pose the WebXR generic hand. Its joints are siblings (flat hierarchy, each with an absolute
// pose), so forward kinematics is done here: rotating a joint carries every joint after it.
import * as THREE from 'three';
const CHAINS = {
  thumb: ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'],
  index: ['index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip'],
  middle: ['middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip'],
  ring: ['ring-finger-metacarpal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip'],
  pinky: ['pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip']
};
export function captureRest(bones) { const r = {}; for (const b of bones) r[b.name] = { p: b.position.clone(), q: b.quaternion.clone() }; return r; }
const _q = new THREE.Quaternion(), _ax = new THREE.Vector3(), _v = new THREE.Vector3();
// pose: { index: [a1,a2,a3], thumb: [{x,z}, a2, a3], ... } angles in radians (negative curls to the palm)
export function applyPose(bones, rest, pose) {
  const B = {}; for (const b of bones) { B[b.name] = b; b.position.copy(rest[b.name].p); b.quaternion.copy(rest[b.name].q); }
  for (const [finger, chain] of Object.entries(CHAINS)) {
    const angles = pose[finger]; if (!angles) continue;
    angles.forEach((ang, k) => {
      const j = B[chain[k]]; if (!j || ang == null) return;
      const rots = typeof ang === 'number' ? [[1, 0, 0, ang]] : [[1, 0, 0, ang.x || 0], [0, 1, 0, ang.y || 0], [0, 0, 1, ang.z || 0]];
      for (const [x, y, z, a] of rots) {
        if (!a) continue;
        _ax.set(x, y, z).applyQuaternion(j.quaternion).normalize();
        _q.setFromAxisAngle(_ax, a);
        const pivot = j.position.clone();
        for (let m = k; m < chain.length; m++) { const t = B[chain[m]]; _v.copy(t.position).sub(pivot).applyQuaternion(_q); t.position.copy(pivot).add(_v); t.quaternion.premultiply(_q); }
      }
    });
  }
  return B;
}
export function tipGap(B) { return B['thumb-tip'].position.distanceTo(B['index-finger-tip'].position); }
// find thumb rotations so the thumb tip meets the index tip at the given gap (pinch)
export function solvePinch(bones, rest, pose, gap) {
  let best = null;
  for (let a = -1; a <= 1; a += .1) for (let b = -1; b <= 1; b += .1) for (let c = -1.2; c <= .4; c += .2) {
    const B = applyPose(bones, rest, Object.assign({}, pose, { thumb: [{ x: a, z: b }, c, c * .6] }));
    const d = Math.abs(tipGap(B) - gap);
    if (!best || d < best.d) best = { d, a, b, c };
  }
  const B = applyPose(bones, rest, Object.assign({}, pose, { thumb: [{ x: best.a, z: best.b }, best.c, best.c * .6] }));
  return { B, best };
}
