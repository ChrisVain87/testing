import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';

/** Turn a smooth ball of green into foliage: loose leaves all over it, that flutter and catch the light. */
export function leafy(g: THREE.BufferGeometry, size = 0.24, most = 1500, needles = false): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  const p = flat.getAttribute('position'), n = flat.getAttribute('normal');
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let area = 0;
  for (let i = 0; i < p.count; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); area += b.cross(c).length() / 2; }
  if (area < size * size * 25) return g;
  // A huge crown gets bigger leaves rather than bald patches
  size = Math.max(size, Math.sqrt((area * 1.1) / most));
  const count = Math.min(most, Math.round((area / (size * size)) * (needles ? 1.5 : 1.15)));
  const pos: number[] = Array.from(p.array), nor: number[] = Array.from(n.array), leaf: number[] = new Array(p.count).fill(-1);
  let seed = 7;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  // In three since r151, but missing from its types
  const pick = (new MeshSurfaceSampler(new THREE.Mesh(flat)) as MeshSurfaceSampler & { setRandomGenerator(f: () => number): MeshSurfaceSampler }).setRandomGenerator(rnd).build();
  const [at, out, along, side, tip] = Array.from({ length: 5 }, () => new THREE.Vector3());
  const box = new THREE.Box3().setFromBufferAttribute(p as THREE.BufferAttribute);
  const heart = box.getCenter(new THREE.Vector3());
  for (let i = 0; i < count; i++) {
    pick.sample(at, out);
    // Point mostly outward and a little down, like leaves do
    along.set(rnd() - 0.5, rnd() - (needles ? 1.1 : 0.62), rnd() - 0.5).normalize().addScaledVector(out, 0.75).normalize();
    side.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(along).normalize();
    const s = size * (0.7 + rnd() * 0.75) * (needles ? 1.25 : 1), w = s * (needles ? 0.13 : 0.36), r = rnd() * 0.98 + 0.01;
    at.addScaledVector(out, -s * 0.12);
    tip.copy(at).addScaledVector(along, s);
    const mid = at.clone().addScaledVector(along, s * 0.45).addScaledVector(out, s * 0.1);
    // Shade every leaf as part of the crown, not as a loose card
    const soft = at.clone().sub(heart).normalize().multiplyScalar(0.8).add(out).addScaledVector(side, 0.25).normalize();
    for (const v of [at, mid.clone().addScaledVector(side, w), tip, at, tip, mid.clone().addScaledVector(side, -w)]) { pos.push(v.x, v.y, v.z); nor.push(soft.x, soft.y, soft.z); leaf.push(r); }
  }
  const r = new THREE.BufferGeometry();
  r.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  r.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  r.setAttribute('leaf', new THREE.Float32BufferAttribute(leaf, 1));
  return r;
}
const spot = (x: number, z: number) => Math.floor((z + 64) * 2) * 256 + Math.floor((x + 64) * 2);
/** Every half unit where something other than grass lies on or just above the ground: paths, ponds, walls. */
export function coverOf(meshes: THREE.Mesh[]): Set<number> {
  const out = new Set<number>();
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const m of meshes) {
    const p = m.geometry.getAttribute('position'), ix = m.geometry.index;
    const n = ix ? ix.count : p.count, at = (i: number) => (ix ? ix.getX(i) : i);
    for (let i = 0; i < n; i += 3) {
      a.fromBufferAttribute(p, at(i)); b.fromBufferAttribute(p, at(i + 1)); c.fromBufferAttribute(p, at(i + 2));
      if (Math.min(a.y, b.y, c.y) > 1.4 || Math.max(a.y, b.y, c.y) < -0.4) continue;
      const k = Math.min(160, Math.max(1, Math.ceil(Math.max(Math.hypot(a.x - b.x, a.z - b.z), Math.hypot(a.x - c.x, a.z - c.z), Math.hypot(b.x - c.x, b.z - c.z)) * 2.5)));
      for (let u = 0; u <= k; u++) for (let v = 0; v <= k - u; v++) {
        const [f, g] = [u / k, v / k], y = a.y + (b.y - a.y) * f + (c.y - a.y) * g;
        if (y < 1.4) out.add(spot(a.x + (b.x - a.x) * f + (c.x - a.x) * g, a.z + (b.z - a.z) * f + (c.z - a.z) * g));
      }
    }
  }
  return out;
}
/** Short grass on whatever lies flat. */
export function grassy(g: THREE.BufferGeometry, covered: Set<number>, most = 14_000): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  const p = flat.getAttribute('position'), n = flat.getAttribute('normal');
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const top: number[] = [];
  let area = 0;
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a);
    b.cross(c);
    if (b.y < b.length() * 0.6) continue;
    area += b.length() / 2;
    top.push(i, area);
  }
  if (area < 4) return g;
  const each = Math.min(5, most / area);
  const pos: number[] = Array.from(p.array), nor: number[] = Array.from(n.array), leaf: number[] = new Array(p.count).fill(-1);
  let owed = 0, before = 0, seed = 11;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let k = 0; k < top.length; k += 2) {
    owed += (top[k + 1] - before) * each;
    before = top[k + 1];
    for (; owed > 0; owed--) {
      let u = rnd(), v = rnd();
      if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const i = top[k];
      a.fromBufferAttribute(p, i).multiplyScalar(1 - u - v).addScaledVector(b.fromBufferAttribute(p, i + 1), u).addScaledVector(c.fromBufferAttribute(p, i + 2), v);
      if (covered.has(spot(a.x, a.z))) continue;
      const h = 0.35 + rnd() * 0.45, t = rnd() * 6.283, w = 0.055, r = rnd() * 0.98 + 0.01;
      const [x, z] = [Math.cos(t) * w, Math.sin(t) * w];
      pos.push(a.x - x, a.y, a.z - z, a.x + x, a.y, a.z + z, a.x + (rnd() - 0.5) * 0.4, a.y + h, a.z + (rnd() - 0.5) * 0.4);
      for (let q = 0; q < 3; q++) { nor.push(0, 1, 0); leaf.push(r); }
    }
  }
  const r = new THREE.BufferGeometry();
  r.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  r.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  r.setAttribute('leaf', new THREE.Float32BufferAttribute(leaf, 1));
  return r;
}

/** The same shape with fewer triangles. Keeps the original vertices, so shading stays smooth. */
export async function thin(g: THREE.BufferGeometry, ratio: number, error = 0.03): Promise<THREE.BufferGeometry> {
  try {
    const { MeshoptSimplifier } = await import('meshoptimizer');
    await MeshoptSimplifier.ready;
    const bare = new THREE.BufferGeometry();
    for (const k of ['position', 'normal']) bare.setAttribute(k, g.getAttribute(k));
    bare.setIndex(g.index);
    const m = mergeVertices(bare, 1e-3);
    const ix = Uint32Array.from(m.index!.array);
    if (ix.length < 600) return g;
    const [next] = MeshoptSimplifier.simplify(ix, new Float32Array(m.getAttribute('position').array), 3, Math.floor((ix.length * ratio) / 3) * 3, error);
    m.setIndex(new THREE.BufferAttribute(next, 1));
    return m;
  } catch { return g; }
}
