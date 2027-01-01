/**
 * 3D vehicles and people for the maps. Every one looks along +Z, stands on y = 0 and is 1 unit big, so the picture code only
 * needs a place, a size and a direction. Built-in ones are made here from simple shapes (own work, no licence); a model file
 * from the library is turned the right way with its stored pose (modelPose.ts).
 */
import * as THREE from 'three';
import { poseBasis, type ModelPose } from './modelPose';
import { measurePose } from './modelMeasure';
import { instantiateModel, loadModel, type Clips } from './modelLoader';
import { rnd } from './mapCamera';

export const VEHICLES = ['plane', 'fighter', 'helicopter', 'ship', 'submarine', 'boat', 'car', 'truck', 'train', 'walk', 'soldier', 'camel', 'rocket'] as const;
export type Vehicle = (typeof VEHICLES)[number];
export interface Vehicle3D { root: THREE.Group; /** moves rotors, legs, wheels */ play(t: number): void; /** longest side in metres */ lengthM: number; /** height of its middle above the ground, in units of its size */ mid: number }

const mat = (color: THREE.ColorRepresentation, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.08, ...o });
const glass = () => mat('#16232f', { roughness: 0.15, metalness: 0.5 });
type G = THREE.Object3D;
const add = (g: G, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o; };
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (r0: number, r1: number, h: number, n = 20) => new THREE.CylinderGeometry(r0, r1, h, n);
/** body turned round the Z axis: [z, radius] from tail to nose */
const lathe = (p: [number, number][], n = 28) => { const g = new THREE.LatheGeometry(p.map(([z, r]) => new THREE.Vector2(r, z)), n); g.rotateX(Math.PI / 2); return g; };
/** flat plate seen from above: [x, z] outline, thickness h */
const plate = (p: [number, number][], h: number, bevel = 0) => { const s = new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, z))), g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 8 }); g.rotateX(Math.PI / 2); g.translate(0, h, 0); return g; };
/** side outline [z, y], width w */
const profile = (p: [number, number][], w: number, bevel = 0.012) => { const s = new THREE.Shape(p.map(([z, y]) => new THREE.Vector2(z, y))), g = new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 }); g.translate(0, 0, -(w - bevel * 2) / 2); g.rotateY(-Math.PI / 2); return g; };
const both = (p: [number, number][]) => p.map(([x, z]) => [-x, z] as [number, number]).reverse();

type Build = (c: string) => { g: THREE.Group; play?: (t: number) => void; m: number };
const plane: Build = (c) => {
  const g = new THREE.Group(), white = mat('#f4f6f8'), grey = mat('#aab4bf', { metalness: 0.3 }), acc = mat(c), dark = glass();
  add(g, lathe([[-0.5, 0.004], [-0.44, 0.016], [-0.34, 0.034], [-0.2, 0.048], [0.3, 0.048], [0.4, 0.043], [0.46, 0.031], [0.49, 0.016], [0.5, 0.001]]), white, 0, 0.1, 0);
  const w: [number, number][] = [[0.03, 0.13], [0.47, -0.13], [0.48, -0.18], [0.2, -0.075], [0.03, -0.08]]; for (const p of [w, both(w)]) add(g, plate(p, 0.008, 0.003), grey, 0, 0.075, 0);
  const t: [number, number][] = [[0.01, -0.36], [0.17, -0.45], [0.17, -0.485], [0.01, -0.45]]; for (const p of [t, both(t)]) add(g, plate(p, 0.006, 0.002), grey, 0, 0.115, 0);
  add(g, profile([[-0.34, 0.13], [-0.46, 0.27], [-0.5, 0.27], [-0.47, 0.115]], 0.012, 0.003), acc);
  for (const s of [-1, 1]) { add(g, lathe([[-0.05, 0.012], [-0.03, 0.02], [0.03, 0.024], [0.05, 0.021]], 16), acc, s * 0.16, 0.055, 0.05); add(g, cyl(0.018, 0.018, 0.004, 16), dark, s * 0.16, 0.055, 0.101, Math.PI / 2); add(g, box(0.004, 0.05, 0.05), white, s * 0.475, 0.1, -0.155, 0, 0, -s * 0.25); add(g, box(0.004, 0.011, 0.66), dark, s * 0.0465, 0.112, -0.01); add(g, box(0.003, 0.012, 0.72), acc, s * 0.047, 0.092, -0.02); }
  add(g, box(0.05, 0.014, 0.022), dark, 0, 0.125, 0.44, 0.75); return { g, m: 60 };
};
const fighter: Build = (c) => {
  const g = new THREE.Group(), body = mat('#7d8a96', { metalness: 0.35 }), dark = glass(), w: [number, number][] = [[0.03, 0.12], [0.33, -0.2], [0.33, -0.28], [0.03, -0.3]], t: [number, number][] = [[0.03, -0.32], [0.17, -0.44], [0.17, -0.49], [0.03, -0.46]];
  add(g, lathe([[-0.48, 0.035], [-0.3, 0.05], [0.1, 0.05], [0.3, 0.034], [0.45, 0.012], [0.5, 0.001]], 18), body, 0, 0.09, 0); for (const p of [w, both(w), t, both(t)]) add(g, plate(p, 0.008, 0.002), body, 0, 0.085, 0);
  for (const s of [-1, 1]) add(g, profile([[-0.24, 0.1], [-0.4, 0.23], [-0.46, 0.23], [-0.43, 0.1]], 0.01, 0.002), mat(c), s * 0.055, 0, 0, 0, 0, -s * 0.3); const cp = add(g, new THREE.SphereGeometry(0.033, 16, 12), dark, 0, 0.13, 0.2); cp.scale.set(0.8, 0.9, 2.6); add(g, cyl(0.026, 0.03, 0.02, 16), mat('#ff9a3c', { emissive: '#ff7a1a', emissiveIntensity: 1 }), 0, 0.09, -0.485, Math.PI / 2); return { g, m: 17 };
};
const helicopter: Build = (c) => {
  const g = new THREE.Group(), body = mat('#eef2f5'), trim = mat(c), dark = glass(), grey = mat('#39434d', { metalness: 0.4 });
  const b = add(g, new THREE.SphereGeometry(0.12, 28, 20), body, 0, 0.17, 0.14); b.scale.set(0.85, 0.95, 1.55); const n = add(g, new THREE.SphereGeometry(0.113, 28, 20), dark, 0, 0.165, 0.215); n.scale.set(0.8, 0.8, 1.2);
  add(g, lathe([[-0.46, 0.012], [-0.05, 0.05], [0.02, 0.06]], 16), body, 0, 0.2, 0); add(g, profile([[-0.38, 0.2], [-0.45, 0.33], [-0.49, 0.33], [-0.47, 0.19]], 0.014, 0.003), trim); add(g, box(0.16, 0.008, 0.04), trim, 0, 0.21, -0.36);
  for (const s of [-1, 1]) { add(g, cyl(0.008, 0.008, 0.36, 8), grey, s * 0.09, 0.012, 0.14, Math.PI / 2); for (const z of [0.06, 0.22]) add(g, cyl(0.006, 0.006, 0.09, 6), grey, s * 0.08, 0.05, z, 0, 0, s * 0.25); }
  add(g, box(0.09, 0.05, 0.2), trim, 0, 0.29, 0.08); add(g, cyl(0.012, 0.016, 0.07, 10), grey, 0, 0.33, 0.1);
  const rotor = new THREE.Group(), tail = new THREE.Group(); rotor.position.set(0, 0.365, 0.1); tail.position.set(0.018, 0.29, -0.465); for (let i = 0; i < 2; i++) add(rotor, box(0.9, 0.006, 0.03), grey, 0, 0, 0, 0, (i * Math.PI) / 2); add(rotor, new THREE.CircleGeometry(0.45, 40), new THREE.MeshBasicMaterial({ color: '#cfd8e0', transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }), 0, 0.004, 0, -Math.PI / 2);
  for (let i = 0; i < 2; i++) add(tail, box(0.004, 0.15, 0.014), grey, 0, 0, 0, (i * Math.PI) / 2); g.add(rotor, tail); return { g, m: 14, play: (t) => { rotor.rotation.y = t * 23; tail.rotation.x = t * 31; } };
};
const hullShape = (w: number, stern: number): [number, number][] => { const r: [number, number][] = [[w * stern, -0.5], [w, -0.42], [w, 0.24], [w * 0.86, 0.35], [w * 0.5, 0.44], [0, 0.5]]; return [...r, ...both(r).slice(1)]; };
const ship: Build = (c) => {
  const g = new THREE.Group(), red = mat('#a8372c'), hull = mat('#1f3a55'), deck = mat('#7c4a3a'), white = mat('#eef1f4');
  add(g, plate(hullShape(0.07, 0.8), 0.022), red); add(g, plate(hullShape(0.077, 0.85), 0.05), hull, 0, 0.022); add(g, plate(hullShape(0.07, 0.8), 0.004), deck, 0, 0.072); add(g, plate([[0.05, 0.36], [0, 0.49], [-0.05, 0.36]], 0.02), hull, 0, 0.07);
  const cols = [c, '#d9534f', '#2f7dbd', '#e8b13a', '#4b9b6b', '#dfe4e8', '#c9632e'].map((x) => mat(x)), cg = box(0.021, 0.021, 0.058); let i = 0;
  for (let z = 0; z < 9; z++) for (let x = 0; x < 6; x++) { const h = 2 + Math.floor(rnd(5, z * 7 + x) * 3); for (let y = 0; y < h; y++) add(g, cg, cols[Math.floor(rnd(9, i++) * cols.length)], (x - 2.5) * 0.0225, 0.088 + y * 0.0222, 0.31 - z * 0.066 - (z > 6 ? 0.005 : 0)); }
  add(g, box(0.13, 0.12, 0.05), white, 0, 0.135, -0.345); add(g, box(0.155, 0.02, 0.035), white, 0, 0.2, -0.34); add(g, box(0.15, 0.012, 0.037), glass(), 0, 0.198, -0.338); add(g, box(0.05, 0.07, 0.04), mat(c), 0, 0.17, -0.41); add(g, cyl(0.003, 0.004, 0.06, 6), white, 0, 0.24, -0.34); return { g, m: 300 };
};
const boat: Build = (c) => { const g = new THREE.Group(), white = mat('#f3f5f7'); add(g, plate(hullShape(0.13, 0.85), 0.09), white); add(g, plate(hullShape(0.135, 0.86), 0.02), mat(c), 0, 0.05); add(g, plate(hullShape(0.115, 0.8), 0.006), mat('#b98a5a'), 0, 0.09); add(g, profile([[-0.22, 0.09], [-0.2, 0.2], [0.05, 0.2], [0.16, 0.09]], 0.17, 0.02), white); add(g, box(0.176, 0.04, 0.2), glass(), 0, 0.165, -0.06); return { g, m: 12 }; };
const submarine: Build = (c) => { const g = new THREE.Group(), b = mat('#2b3640', { roughness: 0.4, metalness: 0.4 }); add(g, lathe([[-0.5, 0.004], [-0.4, 0.03], [-0.25, 0.055], [0.35, 0.055], [0.44, 0.045], [0.49, 0.02], [0.5, 0.001]]), b, 0, 0.055, 0); add(g, plate([[0.018, 0.1], [0.018, 0.2], [0, 0.23], [-0.018, 0.2], [-0.018, 0.1], [0, 0.07]], 0.09, 0.004), b, 0, 0.09); add(g, box(0.1, 0.006, 0.03), b, 0, 0.15, 0.17); add(g, box(0.17, 0.006, 0.05), b, 0, 0.055, -0.42); add(g, box(0.006, 0.17, 0.05), b, 0, 0.055, -0.42); add(g, cyl(0.003, 0.003, 0.07, 6), mat(c), 0, 0.21, 0.16); const p = new THREE.Group(); p.position.set(0, 0.055, -0.505); for (let i = 0; i < 5; i++) add(p, box(0.014, 0.075, 0.004), mat('#b08a3c', { metalness: 0.7 }), 0, 0, 0, 0, 0.5, (i * Math.PI * 2) / 5); g.add(p); return { g, m: 110, play: (t) => { p.rotation.z = t * 6; } }; };
const wheels = (g: G, r: number, w: number, xs: number, zs: number[]) => { const tyre = mat('#1a1d21', { roughness: 0.9 }), rim = mat('#b9c0c7', { metalness: 0.7 }), all: THREE.Group[] = []; for (const z of zs) for (const s of [-1, 1]) { const o = new THREE.Group(); o.position.set(s * xs, r, z); add(o, cyl(r, r, w, 22), tyre, 0, 0, 0, 0, 0, Math.PI / 2); add(o, cyl(r * 0.6, r * 0.6, w * 1.04, 6), rim, 0, 0, 0, 0, 0, Math.PI / 2); g.add(o); all.push(o); } return (t: number) => all.forEach((o) => { o.rotation.x = t * 9; }); };
const car: Build = (c) => {
  const g = new THREE.Group(), body = mat(c, { roughness: 0.3, metalness: 0.3 }), lamp = mat('#fff6d8', { emissive: '#fff0b8', emissiveIntensity: 0.8 }), rear = mat('#e03030', { emissive: '#c01515', emissiveIntensity: 0.6 });
  add(g, profile([[-0.48, 0.09], [-0.49, 0.2], [-0.42, 0.235], [0.2, 0.225], [0.44, 0.19], [0.49, 0.15], [0.48, 0.09]], 0.4, 0.03), body); add(g, profile([[-0.36, 0.23], [-0.24, 0.335], [0.02, 0.34], [0.2, 0.225]], 0.33, 0.02), glass()); add(g, profile([[-0.23, 0.332], [-0.22, 0.35], [0.0, 0.35], [0.02, 0.337]], 0.3, 0.012), body);
  for (const s of [-1, 1]) { add(g, box(0.08, 0.035, 0.02), lamp, s * 0.13, 0.17, 0.49); add(g, box(0.09, 0.03, 0.02), rear, s * 0.13, 0.19, -0.5); } return { g, m: 4.5, play: wheels(g, 0.085, 0.07, 0.185, [-0.3, 0.3]) };
};
const truck: Build = (c) => {
  const g = new THREE.Group(), cab = mat(c, { roughness: 0.35 }), white = mat('#eef1f3'), dark = mat('#2a3037');
  add(g, box(0.17, 0.2, 0.66), white, 0, 0.18, -0.16); add(g, box(0.172, 0.03, 0.662), cab, 0, 0.115, -0.16); add(g, box(0.12, 0.03, 0.92), dark, 0, 0.065, -0.02); add(g, profile([[0.22, 0.07], [0.22, 0.27], [0.36, 0.27], [0.44, 0.19], [0.46, 0.07]], 0.165, 0.012), cab); add(g, box(0.14, 0.06, 0.012), glass(), 0, 0.215, 0.41, -0.72); add(g, box(0.17, 0.05, 0.06), glass(), 0, 0.21, 0.33); add(g, box(0.14, 0.02, 0.01), mat('#fff6d8', { emissive: '#fff0b8', emissiveIntensity: 0.8 }), 0, 0.09, 0.468);
  return { g, m: 16, play: wheels(g, 0.045, 0.035, 0.07, [-0.42, -0.32, -0.22, 0.24, 0.36]) };
};
const train: Build = (c) => {
  const g = new THREE.Group(), body = mat('#eef1f4', { roughness: 0.3, metalness: 0.25 }), acc = mat(c), dark = glass(), under = mat('#30363d');
  for (let i = 0; i < 3; i++) { const z = 0.335 - i * 0.332; if (!i) add(g, profile([[-0.155, 0.02], [-0.155, 0.1], [0.04, 0.1], [0.12, 0.07], [0.16, 0.03], [0.16, 0.02]], 0.085, 0.01), body, 0, 0, z); else add(g, box(0.085, 0.085, 0.318), body, 0, 0.062, z); add(g, box(0.087, 0.02, i ? 0.29 : 0.17), dark, 0, 0.08, z - (i ? 0 : 0.055)); add(g, box(0.088, 0.012, i ? 0.318 : 0.28), acc, 0, 0.042, z - (i ? 0 : 0.015)); add(g, box(0.06, 0.02, 0.3), under, 0, 0.012, z); add(g, box(0.05, 0.012, 0.16), under, 0, 0.112, z - 0.04); }
  add(g, box(0.06, 0.03, 0.006), dark, 0, 0.082, 0.435, -1.05); return { g, m: 75 };
};
function person(shirt: string, legs: string, soldier: boolean): ReturnType<Build> {
  const g = new THREE.Group(), skin = mat('#c98e63', { roughness: 0.8 }), top = mat(shirt, { roughness: 0.9 }), trousers = mat(legs, { roughness: 0.9 }), dark = mat(soldier ? '#2c3324' : '#33271d', { roughness: 0.9 }), cap = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 6, 14);
  const torso = add(g, cap(0.105, 0.2), top, 0, 0.62, 0); torso.scale.set(1.12, 1, 0.7); const head = new THREE.Group(); head.name = 'Head'; head.position.y = 0.8; g.add(head); add(head, cyl(0.035, 0.04, 0.06, 12), skin, 0, 0, 0); add(head, new THREE.SphereGeometry(0.075, 22, 16), skin, 0, 0.085, 0.005); add(head, new THREE.SphereGeometry(0.013, 10, 8), skin, 0, 0.078, 0.082);
  for (const s of [-1, 1]) add(head, new THREE.SphereGeometry(0.0085, 10, 8), glass(), s * 0.028, 0.098, 0.073); const mouth = add(head, new THREE.SphereGeometry(0.016, 14, 8), mat('#5a1f1c', { roughness: 0.6 }), 0, 0.05, 0.069); mouth.name = 'Mouth'; mouth.scale.set(1, 0.18, 0.4);
  if (soldier) { const h = add(head, new THREE.SphereGeometry(0.092, 22, 12, 0, 7, 0, 1.55), dark, 0, 0.097, 0); h.scale.z = 1.08; } else add(head, new THREE.SphereGeometry(0.08, 22, 12, 0, 7, 0, 1.45), dark, 0, 0.095, -0.012).rotation.x = -0.35;
  if (soldier) add(g, box(0.16, 0.2, 0.08), dark, 0, 0.64, -0.11);
  const limb = (x: number, y: number, l: number, r: number, a: THREE.Material, b: THREE.Material, foot: boolean) => { const u = new THREE.Group(), k = new THREE.Group(); u.position.set(x, y, 0); add(u, cap(r, l * 0.36), a, 0, -l * 0.25, 0); k.position.y = -l * 0.5; add(k, cap(r * 0.82, l * 0.34), b, 0, -l * 0.23, 0); if (foot) add(k, box(0.065, 0.045, 0.14), dark, 0, -l * 0.485, 0.03); else add(k, new THREE.SphereGeometry(r * 0.95, 10, 8), skin, 0, -l * 0.49, 0); u.add(k); g.add(u); return { u, k }; };
  const L = [-1, 1].map((s) => limb(s * 0.055, 0.49, 0.47, 0.048, trousers, trousers, true)), A = [-1, 1].map((s) => limb(s * 0.13, 0.752, 0.36, 0.034, top, soldier ? top : skin, false)); [L, A].forEach((pair, arm) => pair.forEach(({ u, k }, i) => { const sd = i ? 'L' : 'R', part = arm ? 'Arm' : 'Leg'; u.name = `Upper${part}.${sd}`; k.name = `Lower${part}.${sd}`; })); torso.name = 'Torso';
  if (soldier) add(A[1].k, box(0.02, 0.03, 0.34), dark, 0, -0.17, 0.08);
  const play = (t: number) => { const w = t * 6.2; [0, 1].forEach((i) => { const p = w + i * Math.PI; L[i].u.rotation.x = -0.55 * Math.sin(p); L[i].k.rotation.x = 0.15 + 0.75 * Math.max(0, Math.cos(p)); A[i].u.rotation.x = soldier && i ? -0.9 : 0.5 * Math.sin(p); A[i].k.rotation.x = soldier && i ? -0.7 : -0.35; A[i].u.rotation.z = (i ? 1 : -1) * 0.08; }); g.position.y = 0.012 * Math.abs(Math.cos(w)); }; play(0.2); return { g, m: 1.75, play };
}
const camel: Build = (c) => {
  const g = new THREE.Group(), fur = mat('#b98a55', { roughness: 0.95 }), dk = mat('#8a6238', { roughness: 0.95 }), S = (r: number, x: number, y: number, z: number, a: number, b: number, d: number, m = fur) => { const o = add(g, new THREE.SphereGeometry(r, 20, 14), m, x, y, z); o.scale.set(a, b, d); return o; };
  S(0.13, 0, 0.5, 0, 1, 1, 1.75); S(0.09, 0, 0.62, 0, 0.85, 1.25, 1.05, dk); add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.5, 0.18), new THREE.Vector3(0, 0.44, 0.3), new THREE.Vector3(0, 0.55, 0.39), new THREE.Vector3(0, 0.72, 0.4)]), 16, 0.045, 12), fur); S(0.05, 0, 0.75, 0.43, 0.8, 0.85, 1.7); add(g, cyl(0.008, 0.012, 0.22, 6), dk, 0, 0.42, -0.25, 0.25); add(g, box(0.23, 0.02, 0.18), mat(c), 0, 0.63, 0.01); for (const s of [-1, 1]) add(g, box(0.02, 0.16, 0.17), mat(c), s * 0.135, 0.55, 0.01);
  const L = [[-1, 0.15], [1, 0.15], [-1, -0.16], [1, -0.16]].map(([s, z]) => { const u = new THREE.Group(), k = new THREE.Group(); u.position.set(s * 0.075, 0.45, z); add(u, cyl(0.045, 0.026, 0.24, 10), fur, 0, -0.1, 0); k.position.y = -0.21; add(k, cyl(0.022, 0.018, 0.22, 8), fur, 0, -0.11, 0); add(k, box(0.05, 0.022, 0.07), dk, 0, -0.225, 0.01); u.add(k); g.add(u); return { u, k }; });
  return { g, m: 3, play: (t) => { L.forEach((l, i) => { const p = t * 4 + (i % 2) * Math.PI + (i > 1 ? 0.6 : 0); l.u.rotation.x = -0.38 * Math.sin(p); l.k.rotation.x = 0.35 * Math.max(0, Math.cos(p)); }); g.rotation.x = 0.02 * Math.sin(t * 4); } };
};
const rocket: Build = (c) => { const g = new THREE.Group(), white = mat('#f2f4f6'), acc = mat(c); add(g, lathe([[-0.46, 0.05], [0.25, 0.05], [0.36, 0.04], [0.46, 0.015], [0.5, 0.001]], 24), white, 0, 0.09, 0); add(g, cyl(0.0505, 0.0505, 0.05, 24), acc, 0, 0.09, 0.2, Math.PI / 2); for (let i = 0; i < 4; i++) { const f = new THREE.Group(); f.position.set(0, 0.09, 0); f.rotation.z = (i * Math.PI) / 2 + 0.785; add(f, profile([[-0.3, 0.045], [-0.45, 0.14], [-0.49, 0.14], [-0.46, 0.045]], 0.01, 0.002), acc); g.add(f); } add(g, new THREE.ConeGeometry(0.04, 0.2, 16), mat('#ffb347', { emissive: '#ff8a1f', emissiveIntensity: 1.4 }), 0, 0.09, -0.56, -Math.PI / 2); return { g, m: 60 }; };
const BUILD: Record<Vehicle, Build> = { plane, fighter, helicopter, ship, submarine, boat, car, truck, train, walk: (c) => person(c, '#2d3b4d', false), soldier: () => person('#5a6642', '#4c5738', true), camel, rocket };

const middle = (o: THREE.Object3D) => { const b = new THREE.Box3().setFromObject(o, true); return (b.max.y + b.min.y) / 2; };
export const isVehicle = (s: unknown): s is Vehicle => VEHICLES.includes(s as Vehicle);
export function builtInVehicle(kind: Vehicle, color = '#e8443a'): Vehicle3D {
  const b = BUILD[kind](color), root = new THREE.Group(); root.add(b.g); return { root, play: b.play ?? (() => {}), lengthM: b.m, mid: middle(root) };
}
/** the built-in vehicle as a GLB file for Blender, with its movement (legs, rotors, wheels) as one looping clip */
export async function vehicleGlb(kind: Vehicle, color?: string): Promise<ArrayBuffer> {
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js'), v = builtInVehicle(kind, color), fps = 24, len = LOOP[kind] ?? 0, n = Math.round(len * fps), nodes: THREE.Object3D[] = [], track = new Map<THREE.Object3D, { q: number[]; p: number[] }>();
  v.root.traverse((o) => { nodes.push(o); track.set(o, { q: [], p: [] }); }); nodes.forEach((o, i) => { if (!o.name) o.name = `part${i}`; });
  for (let i = 0; i <= n; i++) { v.play((i * len) / n); for (const o of nodes) { const t = track.get(o)!; t.q.push(...o.quaternion.toArray()); t.p.push(...o.position.toArray()); } }
  const times = Array.from({ length: n + 1 }, (_, i) => (i * len) / Math.max(1, n)), moves = (a: number[], k: number) => a.some((x, i) => Math.abs(x - a[i % k]) > 1e-5), tracks: THREE.KeyframeTrack[] = [];
  if (n) for (const [o, t] of track) { if (moves(t.q, 4)) tracks.push(new THREE.QuaternionKeyframeTrack(`${o.uuid}.quaternion`, times, t.q)); if (moves(t.p, 3)) tracks.push(new THREE.VectorKeyframeTrack(`${o.uuid}.position`, times, t.p)); }
  return new GLTFExporter().parseAsync(v.root, { binary: true, onlyVisible: false, animations: tracks.length ? [new THREE.AnimationClip('Move', len, tracks)] : [] }) as Promise<ArrayBuffer>;
}
/** seconds after which the movement starts again */
const LOOP: Partial<Record<Vehicle, number>> = { helicopter: (Math.PI * 2) / 23, submarine: (Math.PI * 2) / 6, car: (Math.PI * 2) / 9, truck: (Math.PI * 2) / 9, walk: (Math.PI * 2) / 6.2, soldier: (Math.PI * 2) / 6.2, camel: Math.PI / 2 };
/** a model file: turned to look along +Z, standing on the ground (or as deep in the water as its pose says), 1 unit big */
export async function fileVehicle(url: string, given: ModelPose | null, o: { clip?: Clips; speed?: number; name?: string } = {}): Promise<Vehicle3D> {
  const { object, play } = instantiateModel(await loadModel({ url, name: url.split('?')[0] })), pose = given ?? measurePose(object, o.name ?? url), root = new THREE.Group(), turned = new THREE.Group(), [r, u, f] = poseBasis(pose);
  turned.applyMatrix4(new THREE.Matrix4().set(r[0], r[1], r[2], 0, u[0], u[1], u[2], 0, f[0], f[1], f[2], 0, 0, 0, 0, 1)); turned.add(object); turned.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(turned, true), s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3()), k = 1 / Math.max(s.x, s.y, s.z, 1e-6), g = new THREE.Group();
  g.add(turned); g.scale.setScalar(k); g.position.set(-c.x * k, -(b.min.y + s.y * pose.ground) * k, -c.z * k); root.add(g);
  const run = play({ clip: o.clip, speed: o.speed ?? 1, loop: true }); return { root, play: run ?? (() => {}), lengthM: pose.lengthM, mid: middle(root) };
}

// ---------------------------------------------------------------- pictures
let R: THREE.WebGLRenderer | null = null; const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-0.8, 0.8, 0.8, -0.8, 0.01, 10);
const sun = new THREE.DirectionalLight('#fff3df', 2.9), fill = new THREE.DirectionalLight('#bcd8ff', 0.7), sky = new THREE.HemisphereLight('#e6f1ff', '#5d5647', 1.35); scene.add(sun, sun.target, fill, sky); sun.position.set(-2.2, 4, -1.2); fill.position.set(2, 1.2, 2.5);
export interface VehiclePicture { /** direction it goes on the ground: x to the right, y towards the viewer */ dir: [number, number]; /** camera tilt in degrees: 0 = from straight above */ tilt: number; /** leaning into a turn, nose up, radians */ bank?: number; climb?: number; t: number; size: number }
/** transparent square picture, SPAN times as wide as the vehicle is long; the vehicle's middle is in the centre, the ground under it `mid * sin(tilt) * size` lower */
export const SPAN = 1.6;
export function vehiclePicture(v: Vehicle3D, o: VehiclePicture): HTMLCanvasElement {
  const px = Math.max(32, Math.min(1400, Math.round((o.size * SPAN) / 32) * 32));
  if (!R) { R = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); R.setPixelRatio(1); R.toneMapping = THREE.NoToneMapping; }
  if (R.domElement.width !== px) R.setSize(px, px, false);
  const a = (o.tilt * Math.PI) / 180; cam.left = cam.bottom = -SPAN / 2; cam.right = cam.top = SPAN / 2; cam.position.set(0, v.mid + 4 * Math.cos(a), 4 * Math.sin(a)); cam.up.set(0, Math.sin(a), -Math.cos(a)); cam.lookAt(0, v.mid, 0); cam.updateProjectionMatrix();
  v.play(o.t); v.root.rotation.set(-(o.climb ?? 0), Math.atan2(o.dir[0], o.dir[1]), o.bank ?? 0, 'YXZ'); scene.add(v.root); R.render(scene, cam); scene.remove(v.root); return R.domElement;
}
