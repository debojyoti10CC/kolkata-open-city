// The sights of New Town, along Biswa Bangla Sarani.
// Main export: gate(), the Biswa Bangla Gate, over the Narkelbagan roundabout.
import * as THREE from 'three';
import { M, fromLL, onRoad } from './geo.js';
import { Kit, stone } from './landmarks.js';
import { S as SF } from './surface.js';
const V = (x, y, z) => new THREE.Vector3(x, y, z);
/**
 * Two arches, 55 m high, that cross over the roundabout. Between them hangs a ring 60 m across, 25 m up: a glass
 * gallery with a restaurant, reached by lifts in two of the feet.
 */
export function gate(scene) {
  const [x, z] = fromLL(22.5786, 88.4716),
    // a parabola: R is where it meets the ground, so that it passes just outside the ring
    TOP = 55,
    R = 43,
    y = r => TOP * (1 - (r / R) ** 2);
  // ---- turn it so that no foot stands on a road
  let turn = 0,
    least = 9;
  for (let i = 0; i < 45; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 90;
    let n = 0;
    for (let k = 0; k < 4; k++) {
      const b = a + (k * Math.PI) / 2;
      if (onRoad(x + Math.cos(b) * R, z + Math.sin(b) * R, null, 2.2)) n++;
    }
    if (n < least) {
      least = n;
      turn = a;
    }
  }
  const K = new Kit(),
    steel = stone(0xe9edf0, { r: 0.35, m: 0.45, g: 0.85, up: '1.1,1.25,1.5', h: 55 }),
    dark = stone(0x59656e, { r: 0.4, m: 0.6, g: 0.8 }),
    glass = new THREE.MeshStandardMaterial({
      color: 0x24465c,
      roughness: 0.08,
      metalness: 0.7,
      emissive: 0xffc98a,
      emissiveIntensity: 0.12,
    }),
    foot = stone(0xb9b4a8, { s: SF.concrete });
  for (let k = 0; k < 2; k++) {
    const a = turn + (k * Math.PI) / 2,
      c = Math.cos(a),
      s = Math.sin(a),
      // each arch is a pair of tubes that lean together at the top, tied by short bars
      p = (r, side) => {
        const o = side * (0.7 + 2.1 * (1 - y(r) / TOP));
        return V(x + c * r - s * o, y(r), z + s * r + c * o);
      },
      N = 44;
    for (let i = 0; i < N; i++) {
      const r0 = -R + (2 * R * i) / N,
        r1 = r0 + (2 * R) / N;
      for (const e of [-1, 1]) {
        const A = p(r0, e),
          B = p(r1, e);
        B.addScaledVector(B.clone().sub(A).normalize(), 0.12);
        K.bar(steel, A, B, 1.15, 1.7);
      }
      if (i) K.bar(dark, p(r0, -1), p(r0, 1), 0.3, 0.3);
    }
    for (const e of [-1, 1]) {
      const fx = x + c * R * e,
        fz = z + s * R * e;
      K.box(foot, fx, 0, fz, 6, 1.4, 8, -a);
      // the feet are solid
      for (const [u, v, u1, v1] of [
        [-3, -4, 3, -4],
        [-3, 4, 3, 4],
        [-3, -4, -3, 4],
        [3, -4, 3, 4],
      ])
        M.wall(fx + c * u - s * v, fz + s * u + c * v, fx + c * u1 - s * v1, fz + s * u1 + c * v1);
      // rods from the arch down to the ring
      for (const r of [8, 15, 22])
        for (const f of [-1, 1]) {
          const b = a + f * Math.acos(r / 34);
          K.bar(dark, p(r * e, f), V(x + Math.cos(b) * 29 * e, 28.6, z + Math.sin(b) * 29 * e), 0.09, 0.09);
        }
      // a lift tower beside one foot of each arch
      if (e > 0) {
        const lx = x + c * 29.5,
          lz = z + s * 29.5;
        if (!onRoad(lx, lz, null, 2)) {
          K.cyl(glass, lx, 0, lz, 1.7, 1.7, 25, 16);
          M.wall(lx - 1.7, lz, lx + 1.7, lz);
          M.wall(lx, lz - 1.7, lx, lz + 1.7);
        }
      }
    }
  }
  // ---- the ring: floor, glass, roof
  const ring = (m, r0, r1, y0, y1) => {
    const g = new THREE.LatheGeometry(
      [
        [r0, y0],
        [r1, y0],
        [r1, y1],
        [r0, y1],
        [r0, y0],
      ].map(q => new THREE.Vector2(...q)),
      72,
    );
    K.add(m, g.translate(x, 0, z));
  };
  ring(steel, 26.4, 31.4, 24.4, 25.1);
  ring(glass, 26.8, 31, 25.1, 28.3);
  ring(steel, 26.2, 31.6, 28.3, 28.75);
  for (let i = 0; i < 72; i++) {
    const a = (i * Math.PI) / 36;
    for (const r of [26.75, 31.05])
      K.box(dark, x + Math.cos(a) * r, 25.1, z + Math.sin(a) * r, 0.14, 3.2, 0.14, -a);
  }
  const g = K.build(scene);
  return { x, z, turn, least, g };
}
