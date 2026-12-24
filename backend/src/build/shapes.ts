import * as THREE from 'three';
import { Surface, surfaceOf } from './materials';

/**
 * The modelling language. A design is a set of named parts, each a list of operations, and this
 * turns them into real geometry. Bounded on purpose: no input can run code or keep it busy for long.
 */
export type Op = Record<string, unknown> & { op: string };
export type Parts = Record<string, Op[]>;
export interface Mesh { surface: Surface; pos: number[]; nor: number[]; index: number[] }
export interface Part { name: string; meshes: Mesh[]; models: { asset: string; matrix: THREE.Matrix4 }[] }

export const SITE = 64;
const MAX_TRIANGLES = 420_000;
const MAX_OPS = 9000;
class Exhausted extends Error {}
interface Ctx { part: Part; by: Map<string, Mesh>; m: THREE.Matrix4; tris: number; ops: number; depth: number; notes: Set<string>; seed: number; work: { left: number }; blobs: Map<string, THREE.BufferGeometry> }

const num = (v: unknown, fallback: number, min = -400, max = 400) => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const vec = (v: unknown, d: number[]): number[] => (Array.isArray(v) ? d.map((f, i) => num(v[i], f)) : d);
const V = (v: unknown, d = [0, 0, 0]) => new THREE.Vector3(...(vec(v, d) as [number, number, number]));
const list = (v: unknown, n: number): unknown[] => (Array.isArray(v) ? v.slice(0, n) : []);
const rad = THREE.MathUtils.degToRad;
const random = (c: Ctx) => { c.seed = (Math.imul(c.seed, 1664525) + 1013904223) >>> 0; return c.seed / 4294967296; };

/** pos, rot (degrees; one number turns around the vertical) and scale. */
function placement(o: Op): THREE.Matrix4 {
  const r = typeof o.rot === 'number' ? [0, o.rot, 0] : vec(o.rot, [0, 0, 0]);
  const s = typeof o.scale === 'number' ? [o.scale, o.scale, o.scale] : vec(o.scale, [1, 1, 1]);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rad(num(r[0], 0, -3600, 3600)), rad(num(r[1], 0, -3600, 3600)), rad(num(r[2], 0, -3600, 3600)), 'YXZ'));
  return new THREE.Matrix4().compose(V(o.pos), q, new THREE.Vector3(...(s.map((v) => (Math.abs(v) < 0.001 ? 0.001 : v)) as [number, number, number])));
}

/** Add a geometry to the part, sorted by surface. */
function emit(c: Ctx, g: THREE.BufferGeometry, surface: Surface, local?: THREE.Matrix4) {
  const m = local ? c.m.clone().multiply(local) : c.m;
  const key = JSON.stringify(surface);
  let mesh = c.by.get(key);
  if (!mesh) { mesh = { surface, pos: [], nor: [], index: [] }; c.by.set(key, mesh); c.part.meshes.push(mesh); }
  const p = g.getAttribute('position');
  if (!p) return;
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const n = g.getAttribute('normal');
  const count = g.index ? g.index.count : p.count;
  if ((c.tris += count / 3) > MAX_TRIANGLES) throw new Exhausted('That is more detail than one site can hold');
  const base = mesh.pos.length / 3;
  const nm = new THREE.Matrix3().getNormalMatrix(m);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(m);
    mesh.pos.push(v.x, v.y, v.z);
    v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
    mesh.nor.push(v.x, v.y, v.z);
  }
  const flip = m.determinant() < 0;
  for (let i = 0; i < count; i += 3) {
    const [a, b, d] = [0, 1, 2].map((k) => base + (g.index ? g.index.getX(i + k) : i + k));
    mesh.index.push(a, flip ? d : b, flip ? b : d);
  }
  g.dispose();
}

/** Flat faces keep hard edges; a small bevel catches the light. */
function beveled(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  r = Math.min(r, w / 2, h / 2, d / 2);
  if (r < 0.01) return new THREE.BoxGeometry(w, h, d);
  const g = new THREE.BoxGeometry(w, h, d, 3, 3, 3);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  const half = [w / 2, h / 2, d / 2];
  const v = new THREE.Vector3();
  const f = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    f.fromBufferAttribute(n, i);
    const face = f.toArray();
    const inner = v.toArray().map((x, k) => { const e = half[k] - r; return Math.abs(x) > half[k] * 0.99 ? Math.sign(x) * e : Math.sign(x) * e; });
    const out = v.toArray().map((x, k) => (Math.abs(x) > half[k] * 0.99 ? Math.sign(x) : 0));
    // Vertices on the face itself lie flat; those on an edge or corner lean halfway over it
    const dir = new THREE.Vector3(...(out.map((s, k) => (face[k] ? s : s * 0.75)) as [number, number, number])).normalize();
    p.setXYZ(i, inner[0] + dir.x * r, inner[1] + dir.y * r, inner[2] + dir.z * r);
    n.setXYZ(i, dir.x, dir.y, dir.z);
  }
  return g;
}

const outline = (pts: unknown, max = 200) => list(pts, max).map((p) => { const [x, y] = vec(p, [0, 0]); return new THREE.Vector2(x, y); });
function shapeOf(o: Op): THREE.Shape | null {
  const pts = outline(o.outline);
  if (pts.length < 3) return null;
  const ring = o.smooth ? new THREE.SplineCurve([...pts, pts[0]]).getPoints(Math.min(160, pts.length * 7)).slice(0, -1) : pts;
  const s = new THREE.Shape(ring);
  for (const h of list(o.holes, 24)) { const q = outline(h); if (q.length > 2) s.holes.push(new THREE.Path(q)); }
  return s;
}

const { sqrt, abs } = Math;
/** Organic shapes: balls that melt together, meshed with surface nets. */
function blob(balls: number[][], melt: number, work: { left: number }): THREE.BufferGeometry {
  const box = new THREE.Box3();
  for (const [x, y, z, r] of balls) box.expandByPoint(new THREE.Vector3(x - r, y - r, z - r)).expandByPoint(new THREE.Vector3(x + r, y + r, z + r));
  box.expandByScalar(melt * 0.6 + 0.2);
  const size = box.getSize(new THREE.Vector3());
  const cell = Math.max(0.12, Math.cbrt((size.x * size.y * size.z) / 90_000), Math.max(size.x, size.y, size.z) / (Math.max(size.x, size.y, size.z) < 6 ? 26 : 90));
  const [nx, ny, nz] = size.toArray().map((s) => Math.ceil(s / cell) + 2);
  // Sculpting is the one operation that can get expensive, so it runs on a budget
  if ((work.left -= nx * ny * nz * balls.length) < 0) throw new Exhausted('That is too much sculpting for one creation');
  const f = new Float32Array(nx * ny * nz);
  const at = (x: number, y: number, z: number) => (z * ny + y) * nx + x;
  const flat = Float64Array.from(balls.flatMap((b) => b.slice(0, 4)));
  const field = (x: number, y: number, z: number) => {
    let d = 1e9;
    for (let i = 0; i < flat.length; i += 4) {
      const dx = x - flat[i], dy = y - flat[i + 1], dz = z - flat[i + 2];
      const e = sqrt(dx * dx + dy * dy + dz * dz) - flat[i + 3];
      const h = melt - abs(d - e);
      d = (d < e ? d : e) - (h > 0 ? (h * h) / melt / 4 : 0);
    }
    return d;
  };
  const o = box.min;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) f[at(x, y, z)] = field(o.x + x * cell, o.y + y * cell, o.z + z * cell);
  const id = new Int32Array(f.length).fill(-1);
  const pos: number[] = [];
  const nor: number[] = [];
  const index: number[] = [];
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    let n = 0;
    const s = [0, 0, 0];
    const cross = (a: number[], b: number[]) => {
      const p = f[at(x + a[0], y + a[1], z + a[2])], q = f[at(x + b[0], y + b[1], z + b[2])];
      if (p < 0 === q < 0) return;
      const t = p / (p - q);
      for (let k = 0; k < 3; k++) s[k] += a[k] + (b[k] - a[k]) * t;
      n++;
    };
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { cross([0, i, j], [1, i, j]); cross([i, 0, j], [i, 1, j]); cross([i, j, 0], [i, j, 1]); }
    if (!n) continue;
    id[at(x, y, z)] = pos.length / 3;
    const [px, py, pz] = [o.x + (x + s[0] / n) * cell, o.y + (y + s[1] / n) * cell, o.z + (z + s[2] / n) * cell];
    pos.push(px, py, pz);
    const e = cell * 0.5;
    const g = new THREE.Vector3(field(px + e, py, pz) - field(px - e, py, pz), field(px, py + e, pz) - field(px, py - e, pz), field(px, py, pz + e) - field(px, py, pz - e)).normalize();
    nor.push(g.x, g.y, g.z);
  }
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const a = f[at(x, y, z)] < 0;
    const quad = (inside: boolean, q: number[]) => { if (q.some((v) => v < 0)) return; index.push(...(inside ? [q[0], q[1], q[2], q[0], q[2], q[3]] : [q[0], q[2], q[1], q[0], q[3], q[2]])); };
    if (a !== f[at(x + 1, y, z)] < 0) quad(a, [id[at(x, y - 1, z - 1)], id[at(x, y, z - 1)], id[at(x, y, z)], id[at(x, y - 1, z)]]);
    if (a !== f[at(x, y + 1, z)] < 0) quad(a, [id[at(x - 1, y, z - 1)], id[at(x - 1, y, z)], id[at(x, y, z)], id[at(x, y, z - 1)]]);
    if (a !== f[at(x, y, z + 1)] < 0) quad(a, [id[at(x - 1, y - 1, z)], id[at(x, y - 1, z)], id[at(x, y, z)], id[at(x - 1, y, z)]]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(index);
  return g;
}

/** A skin over rings along a path: tubes, tails, hulls, horns, bodies. Points are [x,y,z,radius] or [x,y,z,rx,ry]. */
function sweep(points: number[][], sides: number, closed: boolean, steps: number): THREE.BufferGeometry {
  const curve = points.length > 2 ? new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])), closed, 'centripetal') : new THREE.LineCurve3(new THREE.Vector3(...(points[0] as [number, number, number])), new THREE.Vector3(...(points[1] as [number, number, number]))) as unknown as THREE.CatmullRomCurve3;
  const n = Math.min(300, (points.length - (closed ? 0 : 1)) * steps);
  const pos: number[] = [];
  const index: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const c = curve.getPoint(t);
    const dir = curve.getTangent(t);
    let side = new THREE.Vector3().crossVectors(up, dir);
    if (side.lengthSq() < 1e-4) side = new THREE.Vector3(1, 0, 0);
    side.normalize();
    const top = new THREE.Vector3().crossVectors(dir, side).normalize();
    const f = t * (closed ? points.length : points.length - 1);
    const a = points[Math.floor(f) % points.length];
    const b = points[Math.min(closed ? Infinity : points.length - 1, Math.floor(f) + 1) % points.length];
    const u = f - Math.floor(f);
    const s = u * u * (3 - 2 * u);
    const r = [3, 4].map((k) => (a[k] ?? a[3]) + ((b[k] ?? b[3]) - (a[k] ?? a[3])) * s);
    for (let k = 0; k < sides; k++) {
      const w = (k / sides) * Math.PI * 2;
      const p = c.clone().addScaledVector(side, Math.cos(w) * r[0]).addScaledVector(top, Math.sin(w) * r[1]);
      pos.push(p.x, p.y, p.z);
    }
  }
  for (let i = 0; i < n; i++) for (let k = 0; k < sides; k++) {
    const a = i * sides + k, b = i * sides + ((k + 1) % sides);
    index.push(a, b, a + sides, b, b + sides, a + sides);
  }
  if (!closed) for (const [i, p] of [[0, points[0]], [n, points[points.length - 1]]] as const) {
    const q = pos.length / 3;
    pos.push(p[0], p[1], p[2]);
    for (let k = 0; k < sides; k++) { const a = i * sides + k, b = i * sides + ((k + 1) % sides); index.push(...(i ? [q, a, b] : [q, b, a])); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Turn a list of flat polygons into a hard-edged geometry. */
function polygons(faces: number[][][]): THREE.BufferGeometry {
  const pos = faces.flatMap((f) => f.slice(2).flatMap((_, i) => [...f[0], ...f[i + 1], ...f[i + 2]]));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

const lift = (y: number, x = 0, z = 0) => new THREE.Matrix4().makeTranslation(x, y, z);
const facets = (r: number) => Math.min(48, Math.max(10, Math.round(10 + Math.abs(r) * 3)));

const OPS: Record<string, (c: Ctx, o: Op) => void> = {
  box(c, o) {
    const [w, h, d] = vec(o.size, [1, 1, 1]).map((v) => Math.max(0.01, Math.abs(v)));
    const least = Math.min(w, h, d);
    emit(c, beveled(w, h, d, num(o.bevel, least >= 0.7 ? Math.min(0.12, least * 0.08) : 0, 0, 50)), mat(c, o), placement(o).multiply(lift(h / 2)));
  },
  sphere(c, o) {
    const r = Array.isArray(o.radius) ? vec(o.radius, [1, 1, 1]) : [0, 0, 0].map(() => num(o.radius, 1));
    const part = num(o.part, o.half ? 0.5 : 1, 0.05, 1);
    const n = facets(Math.max(...r));
    const g = new THREE.SphereGeometry(1, n, Math.max(6, Math.round(n * 0.6 * part) + 2), 0, Math.PI * 2, 0, Math.PI * part);
    emit(c, g, mat(c, o), placement(o).multiply(new THREE.Matrix4().makeScale(...(r.map((v) => Math.max(0.01, Math.abs(v))) as [number, number, number]))));
  },
  cylinder(c, o) {
    const r = num(o.radius, 1, 0, 100);
    const top = num(o.radius_top, r, 0, 100);
    const h = num(o.height, 1, 0.01, 200);
    emit(c, new THREE.CylinderGeometry(top, r, h, Math.round(num(o.sides, facets(Math.max(r, top)), 3, 64)), 1, !!o.open), mat(c, o), placement(o).multiply(lift(h / 2)));
  },
  cone(c, o) { OPS.cylinder(c, { radius_top: 0, ...o }); },
  capsule(c, o) {
    const r = num(o.radius, 0.5, 0.01, 60);
    const h = num(o.height, 2, 0.01, 200);
    emit(c, new THREE.CapsuleGeometry(r, Math.max(0.001, h - 2 * r), 8, facets(r)), mat(c, o), placement(o).multiply(lift(h / 2)));
  },
  torus(c, o) {
    const r = num(o.radius, 2, 0.05, 100);
    const t = num(o.thickness, 0.4, 0.01, 40);
    emit(c, new THREE.TorusGeometry(r, t, Math.min(20, facets(t)), facets(r) + 12, rad(num(o.arc, 360, 5, 360))), mat(c, o), placement(o).multiply(new THREE.Matrix4().makeRotationX(o.upright ? 0 : Math.PI / 2)));
  },
  lathe(c, o) {
    let pts = outline(o.profile, 100);
    if (pts.length < 2) return void c.notes.add('A lathe needs a profile of at least two [radius, height] points');
    pts = pts.map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
    if (o.smooth) pts = new THREE.SplineCurve(pts).getPoints(Math.min(80, pts.length * 6)).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
    if (pts[0].y > pts[pts.length - 1].y) pts.reverse();
    const n = Math.round(num(o.sides, facets(Math.max(...pts.map((p) => p.x))), 3, 64));
    emit(c, new THREE.LatheGeometry(pts, n), mat(c, o), placement(o));
  },
  extrude(c, o) {
    const s = shapeOf(o);
    if (!s) return void c.notes.add('An extrude needs an outline of at least three [x, y] points');
    const d = num(o.depth, 1, 0.01, 200);
    const b = num(o.bevel, 0, 0, 5);
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 10 });
    g.translate(0, 0, -d / 2);
    // Lying down, the outline is a floor plan
    emit(c, g, mat(c, o), placement(o).multiply(o.flat ? new THREE.Matrix4().makeTranslation(0, d / 2, 0).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)) : new THREE.Matrix4()));
  },
  tube(c, o) {
    const r = num(o.radius, 0.3, 0.01, 60);
    const end = num(o.radius_end, r, 0.001, 60);
    const raw = list(o.points, 60);
    const pts = raw.map((p, i) => { const q = p as unknown[]; const f = i / Math.max(1, raw.length - 1); return [...vec(p, [0, 0, 0]), num(q?.[3], r + (end - r) * f, 0.001, 60), ...(q?.[4] === undefined ? [] : [num(q[4], r, 0.001, 60)])]; });
    if (pts.length < 2) return void c.notes.add('A tube needs at least two points');
    const thick = Math.max(...pts.map((p) => p[3]));
    emit(c, sweep(pts, Math.round(num(o.sides, Math.min(28, Math.max(6, 6 + thick * 6)), 3, 40)), !!o.closed && pts.length > 2, pts.length > 2 ? 8 : 1), mat(c, o), placement(o));
  },
  blob(c, o) {
    const balls = list(o.balls, 80).map((b) => { const [x, y, z, r] = vec(b, [0, 0, 0, 1]); return [x, y, z, Math.max(0.05, Math.abs(r))]; });
    if (!balls.length) return void c.notes.add('A blob needs balls: [[x, y, z, radius], ...]');
    const melt = num(o.melt, 1, 0.01, 20);
    const key = JSON.stringify([balls, melt]);
    let g = c.blobs.get(key);
    if (!g) c.blobs.set(key, (g = blob(balls, melt, c.work)));
    emit(c, g, mat(c, o), placement(o));
  },
  /** A straight wall with real door and window openings, so there is no need to carve. */
  wall(c, o) {
    const [ax, az] = vec(o.from, [0, 0]);
    const [bx, bz] = vec(o.to, [1, 0]);
    const y = num(o.y, 0);
    const h = num(o.height, 4, 0.1, 100);
    const t = num(o.thickness, 0.5, 0.05, 20);
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.1) return;
    const s = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(len, 0), new THREE.Vector2(len, h), ...(o.gable ? [new THREE.Vector2(len / 2, h + num(o.gable, 0, 0, 60))] : []), new THREE.Vector2(0, h)]);
    const turn = new THREE.Matrix4().makeTranslation(ax, y, az).multiply(new THREE.Matrix4().makeRotationY(-Math.atan2(bz - az, bx - ax)));
    const at = c.m;
    const surface = mat(c, o, 'plaster');
    c.m = at.clone().multiply(turn);
    try {
      for (const raw of list(o.openings, 40)) {
        const w = (raw ?? {}) as Record<string, unknown>;
        const width = Math.min(len - 0.2, num(w.width, 1.2, 0.1, 60));
        const x = Math.min(len - width / 2 - 0.1, Math.max(width / 2 + 0.1, num(w.at, len / 2)));
        const door = w.kind === 'door' || w.kind === 'gate';
        const sill = door ? 0.001 : Math.max(0.05, num(w.sill, 1, 0, 100));
        const height = Math.min(h - sill - 0.05, num(w.height, door ? 2.4 : 1.5, 0.1, 60));
        if (height <= 0.05) continue;
        const round = w.top === 'arch' || w.top === 'round';
        const [l, r] = [x - width / 2, x + width / 2];
        const spring = round ? Math.max(sill, sill + height - width / 2) : sill + height;
        const ring = (g: number) => {
          const pts = [new THREE.Vector2(l - g, door ? sill : sill - g), new THREE.Vector2(r + g, door ? sill : sill - g)];
          if (round) for (let i = 0; i <= 12; i++) { const a = (i / 12) * Math.PI; pts.push(new THREE.Vector2(x + Math.cos(a) * (width / 2 + g), spring + Math.sin(a) * ((sill + height - spring) + g))); } else pts.push(new THREE.Vector2(r + g, sill + height + g), new THREE.Vector2(l - g, sill + height + g));
          return pts;
        };
        s.holes.push(new THREE.Path(ring(0)));
        const solid = (shape: THREE.Shape, depth: number, look: Surface, z = 0) => { const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }); g.translate(0, 0, z - depth / 2); emit(c, g, look); };
        if (w.frame !== null) { const f = new THREE.Shape(ring(num(w.frame_width, 0.16, 0.02, 3))); f.holes.push(new THREE.Path(ring(0))); solid(f, t + 0.22, surfaceOf(w.frame ?? 'dark_wood', (n) => c.notes.add(n))); }
        const fill = w.fill === undefined ? (w.kind === 'gate' ? null : door ? 'dark_wood' : 'light #ffe3a6') : w.fill;
        if (fill !== null) solid(new THREE.Shape(ring(-0.01)), 0.12, surfaceOf(fill, (n) => c.notes.add(n)));
        if (!door && w.bars !== false && fill !== null) {
          const look = surfaceOf(w.frame ?? 'dark_wood', (n) => c.notes.add(n));
          emit(c, new THREE.BoxGeometry(0.08, height, 0.2), look, lift(sill + height / 2, x));
          emit(c, new THREE.BoxGeometry(width, 0.08, 0.2), look, lift(sill + height * 0.5, x));
        }
      }
      const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false });
      g.translate(0, 0, -t / 2);
      emit(c, g, surface);
    } finally { c.m = at; }
  },
  /** pos is the middle of the wall tops; size is that of the walls below. */
  roof(c, o) {
    const [w0, d0] = vec(o.size, [6, 6]).map((v) => Math.max(0.2, Math.abs(v)));
    const over = num(o.overhang, 0.6, 0, 20);
    const h = num(o.height, Math.min(w0, d0) * 0.5, 0.05, 100);
    const style = String(o.style ?? 'gable');
    const alongX = o.axis ? o.axis === 'x' : w0 >= d0;
    const [w, d] = alongX ? [w0 / 2 + over, d0 / 2 + over] : [d0 / 2 + over, w0 / 2 + over];
    const local = placement(o).multiply(new THREE.Matrix4().makeRotationY(alongX ? 0 : Math.PI / 2));
    const look = mat(c, o, 'roof_tile');
    const t = num(o.thickness, 0.28, 0.02, 5);
    if (style === 'gable' || style === 'barn' || style === 'round') {
      // Cross-section from eave to eave; the eaves hang a little below the wall tops
      const drop = (h * over) / (d - over || 1);
      const line: [number, number][] = style === 'barn' ? [[-d, -drop * 0.6], [-d * 0.62, h * 0.66], [0, h], [d * 0.62, h * 0.66], [d, -drop * 0.6]]
        : style === 'round' ? Array.from({ length: 15 }, (_, i) => { const a = Math.PI - (i / 14) * Math.PI; return [Math.cos(a) * d, Math.sin(a) * h] as [number, number]; })
        : [[-d, -drop], [0, h], [d, -drop]];
      const ring = [...line.map(([x, y]) => new THREE.Vector2(x, y + t)), ...line.slice().reverse().map(([x, y]) => new THREE.Vector2(x, y))];
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(ring), { depth: w * 2, bevelEnabled: false });
      g.translate(0, 0, -w).rotateY(Math.PI / 2);
      emit(c, g, look, local);
      if (o.gable !== null) {
        const inner = d - over;
        const tri = new THREE.Shape([new THREE.Vector2(-inner, 0), ...line.filter(([x]) => Math.abs(x) < inner).map(([x, y]) => new THREE.Vector2(x, y + 0.02)), new THREE.Vector2(inner, 0)]);
        const e = new THREE.ExtrudeGeometry(tri, { depth: (w - over) * 2 - 0.02, bevelEnabled: false });
        e.translate(0, 0, -(w - over) + 0.01).rotateY(Math.PI / 2);
        emit(c, e, surfaceOf(o.gable ?? 'plaster', (n) => c.notes.add(n)), local);
      }
      return;
    }
    // Hip and pagoda: rings from the eave up to a ridge
    const ridge = Math.max(0, w - d);
    const n = style === 'pagoda' ? 10 : 1;
    const curl = style === 'pagoda' ? num(o.curl, 0.9, 0, 8) : 0;
    const M = style === 'pagoda' ? 8 : 1;
    const point = (side: number, u: number, k: number): number[] => {
      const f = k / n;
      const y = style === 'pagoda' ? h * f ** 1.75 : h * f;
      const [hx, hz] = [w + (ridge - w) * f, d * (1 - f)];
      const corner = curl * Math.abs(u * 2 - 1) ** 5 * (1 - f) ** 3;
      const s = u * 2 - 1;
      return [[s * hx, y + corner, hz], [hx, y + corner, -s * hz], [-s * hx, y + corner, -hz], [-hx, y + corner, s * hz]][side];
    };
    const faces: number[][][] = [];
    for (let side = 0; side < 4; side++) for (let k = 0; k < n; k++) for (let i = 0; i < M; i++) {
      const [a, b, e, g] = [point(side, i / M, k), point(side, (i + 1) / M, k), point(side, (i + 1) / M, k + 1), point(side, i / M, k + 1)];
      faces.push([a, b, e, g], [b, a, g, e].map(([x, y, z]) => [x, y - t, z]));
      if (k === 0) faces.push([[a[0], a[1] - t, a[2]], [b[0], b[1] - t, b[2]], b, a]);
    }
    emit(c, polygons(faces), look, local);
  },
  stairs(c, o) {
    const n = Math.round(num(o.steps, 5, 1, 80));
    const [w, h, d] = vec(o.size, [3, n * 0.25, n * 0.4]).map((v) => Math.max(0.05, Math.abs(v)));
    const surface = mat(c, o, 'stone');
    const at = placement(o);
    // Climbs towards +z
    for (let i = 0; i < n; i++) { const y = ((i + 1) / n) * h; emit(c, new THREE.BoxGeometry(w, y, d / n), surface, at.clone().multiply(lift(y / 2, 0, -d / 2 + ((i + 0.5) / n) * d))); }
  },
  tree(c, o) {
    const h = num(o.height, 8, 0.5, 60);
    const kind = String(o.kind ?? 'oak');
    const at = c.m;
    c.m = at.clone().multiply(placement(o));
    const leaf = surfaceOf(o.leaves ?? { oak: 'leaves', birch: 'leaves #93c94f', cherry: 'blossom', autumn: 'leaves #e68a35', pine: 'leaves #2f7a55', cypress: 'leaves #3a7a4c', palm: 'leaves #55a548', bush: 'leaves #4f9e49' }[kind] ?? 'leaves', (n) => c.notes.add(n));
    const bark = surfaceOf(kind === 'birch' ? 'bark #ece7da' : kind === 'cherry' ? 'bark #5f4038' : 'bark', () => {});
    const s = c.seed;
    c.seed = (Math.abs(Math.round(num(vec(o.pos, [1, 2, 3])[0] * 97 + vec(o.pos, [1, 2, 3])[2] * 31, 5, -1e6, 1e6))) * 2654435 + 11) >>> 0;
    try {
      if (kind === 'pine') {
        emit(c, new THREE.CylinderGeometry(h * 0.025, h * 0.045, h * 0.4, 8), bark, lift(h * 0.2));
        for (let i = 0; i < 4; i++) { const f = i / 4; emit(c, new THREE.LatheGeometry([[0, 0], [h * 0.25 * (1 - f * 0.68), -h * 0.03], [h * 0.13 * (1 - f * 0.68), h * 0.13], [0, h * 0.33]].map(([x, y]) => new THREE.Vector2(x, y)).slice(1), 11), leaf, lift(h * (0.2 + f * 0.63)).multiply(new THREE.Matrix4().makeRotationY(i))); }
      } else if (kind === 'cypress') {
        emit(c, new THREE.CylinderGeometry(h * 0.02, h * 0.03, h * 0.2, 8), bark, lift(h * 0.1));
        emit(c, new THREE.LatheGeometry(new THREE.SplineCurve([[0.001, 0.06], [0.1, 0.2], [0.11, 0.4], [0.07, 0.75], [0.001, 1]].map(([x, y]) => new THREE.Vector2(x * h, y * h))).getPoints(16).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y)), 14), leaf);
      } else if (kind === 'palm') {
        const lean = h * 0.16;
        emit(c, sweep([[0, 0, 0, h * 0.045], [lean * 0.2, h * 0.4, 0, h * 0.032], [lean, h * 0.86, 0, h * 0.026]], 8, false, 6), bark);
        for (let i = 0; i < 9; i++) {
          const a = i * 0.698 + 0.2, r = h * (0.36 + (i % 2) * 0.05), [cx, cz] = [Math.cos(a), Math.sin(a)];
          emit(c, sweep([[lean, h * 0.86, 0, h * 0.01, 0.02], [lean + cx * r * 0.5, h * 0.98, cz * r * 0.5, h * 0.06, 0.03], [lean + cx * r, h * 0.78, cz * r, h * 0.008, 0.02]], 6, false, 6), leaf);
        }
      } else {
        const bush = kind === 'bush';
        const r = bush ? h * 0.42 : h * 0.24;
        if (!bush) {
          emit(c, sweep([[0, 0, 0, h * 0.055], [h * 0.02, h * 0.3, 0, h * 0.034], [0, h * 0.62, h * 0.02, h * 0.02]], 9, false, 5), bark);
          for (let i = 0; i < 3; i++) { const a = i * 2.1 + 0.4; emit(c, sweep([[0, h * 0.36, 0, h * 0.02], [Math.cos(a) * h * 0.2, h * 0.58, Math.sin(a) * h * 0.2, h * 0.009]], 6, false, 1), bark); }
        }
        const balls = [[0, bush ? h * 0.45 : h * 0.77, 0, r]];
        for (let i = 0; i < 6; i++) { const a = i * 1.047 + random(c); const q = r * (0.62 + random(c) * 0.28); balls.push([Math.cos(a) * r * 0.95, (bush ? h * 0.34 : h * 0.63) + random(c) * r * 0.5, Math.sin(a) * r * 0.95, q]); }
        for (const [x, y, z, q] of balls) {
          // Lumpy balls read as foliage; one melted skin would look like clay
          const g = new THREE.IcosahedronGeometry(q, 2);
          const p = g.getAttribute('position') as THREE.BufferAttribute;
          const n: number[] = [];
          for (let i = 0; i < p.count; i++) {
            const v = new THREE.Vector3().fromBufferAttribute(p, i);
            const k = 1 + Math.sin(v.x * (5 / q) + x) * Math.sin(v.y * (4.3 / q) + y) * Math.sin(v.z * (4.7 / q) + z) * 0.13;
            p.setXYZ(i, v.x * k, v.y * k * 0.88, v.z * k);
            v.normalize();
            n.push(v.x, v.y, v.z);
          }
          g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
          emit(c, g, leaf, lift(y, x, z));
        }
      }
    } finally { c.m = at; c.seed = s; }
  },
  /** Copies of the given ops spread over an area, each a little different. */
  scatter(c, o) {
    const [w, d] = vec(o.size, [10, 10]);
    const n = Math.round(num(o.count, 10, 1, 400));
    const gap = list(o.avoid, 12).map((a) => vec(a, [0, 0, 1]));
    const at = placement({ op: '', pos: o.pos });
    for (let i = 0; i < n; i++) {
      let [x, z] = [0, 0];
      for (let t = 0; t < 12; t++) { x = (random(c) - 0.5) * w; z = (random(c) - 0.5) * d; if (o.round && Math.hypot(x / w, z / d) > 0.5) continue; const [gx, gz] = [x + vec(o.pos, [0, 0, 0])[0], z + vec(o.pos, [0, 0, 0])[2]]; if (gap.every(([ax, az, r]) => Math.hypot(gx - ax, gz - az) > r)) break; }
      const s = 1 - num(o.vary, 0.3, 0, 0.9) * random(c);
      nested(c, o, at.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), random(c) * Math.PI * 2), new THREE.Vector3(s, s, s))));
    }
  },
  group(c, o) { nested(c, o, placement(o)); },
  repeat(c, o) {
    const step = V(o.step, [1, 0, 0]);
    const n = Math.round(num(o.count, 2, 1, 200));
    const turn = num(o.turn, 0);
    for (let i = 0; i < n; i++) nested(c, o, new THREE.Matrix4().makeTranslation(step.x * i, step.y * i, step.z * i).multiply(new THREE.Matrix4().makeRotationY(rad(turn * i))));
  },
  /** Around a centre, evenly; every copy faces outwards the same way. */
  ring(c, o) {
    const center = V(o.center);
    const n = Math.round(num(o.count, 4, 1, 200));
    const arc = num(o.arc, 360, -360, 360);
    const rise = num(o.rise, 0);
    for (let i = 0; i < n; i++) {
      const a = (arc / (Math.abs(arc) === 360 ? n : Math.max(1, n - 1))) * i + num(o.start, 0);
      nested(c, o, new THREE.Matrix4().makeTranslation(center.x, center.y + rise * i, center.z).multiply(new THREE.Matrix4().makeRotationY(rad(a))).multiply(lift(0, -center.x, -center.z)).multiply(lift(-center.y)));
    }
  },
  mirror(c, o) {
    const at = num(o.at, 0);
    nested(c, o, new THREE.Matrix4());
    nested(c, o, (o.axis === 'z' ? new THREE.Matrix4().makeScale(1, 1, -1).setPosition(0, 0, 2 * at) : new THREE.Matrix4().makeScale(-1, 1, 1).setPosition(2 * at, 0, 0)));
  },
  /** A 3D file the player added. */
  model(c, o) {
    if (typeof o.id !== 'string') return void c.notes.add('A model needs the id of one of the uploaded files');
    if (c.part.models.length >= 200) throw new Exhausted('That is too many copies of models');
    c.part.models.push({ asset: o.id.slice(0, 40), matrix: c.m.clone().multiply(placement(o)) });
  },
};
export const OP_NAMES = Object.keys(OPS);

/** Every uploaded file a design uses; the answer replaces the id. */
export function mapModels(parts: Parts, change: (id: string) => string): Parts {
  const walk = (ops: unknown): unknown => (Array.isArray(ops) ? ops.map((o) => (o && typeof o === 'object' && !Array.isArray(o)
    ? { ...o, ...((o as Op).op === 'model' && typeof (o as Op).id === 'string' && { id: change((o as Op).id as string) }), ...('ops' in o && { ops: walk((o as Op).ops) }) } : o)) : ops);
  return Object.fromEntries(Object.entries(parts).map(([k, ops]) => [k, walk(ops) as Op[]]));
}

const mat = (c: Ctx, o: Op, fallback = 'matte') => surfaceOf(o.mat ?? o.color, (n) => c.notes.add(n), fallback);

function nested(c: Ctx, o: Op, m: THREE.Matrix4) {
  if (c.depth > 7) throw new Exhausted('Too many groups inside groups');
  const at = c.m;
  c.m = at.clone().multiply(m);
  c.depth++;
  try { runOps(c, o.ops); } finally { c.m = at; c.depth--; }
}
function runOps(c: Ctx, ops: unknown) {
  if (!Array.isArray(ops)) return;
  for (const raw of ops) {
    if (!raw || typeof raw !== 'object') continue;
    const o = raw as Op;
    if (++c.ops > MAX_OPS) throw new Exhausted('That is too many steps for one creation');
    if (!Object.hasOwn(OPS, String(o.op))) { c.notes.add(`There is no operation called "${String(o.op).slice(0, 30)}"`); continue; }
    OPS[o.op](c, o);
  }
}

/** Hills are easiest to make from big balls; nobody needs the half that is underground. */
function trim(m: Mesh) {
  const keep: number[] = [];
  const map = new Map<number, number>();
  const pos: number[] = [];
  const nor: number[] = [];
  for (let i = 0; i < m.index.length; i += 3) {
    const t = m.index.slice(i, i + 3);
    if (t.every((v) => m.pos[v * 3 + 1] < -0.05)) continue;
    for (const v of t) {
      let n = map.get(v);
      if (n === undefined) { map.set(v, (n = pos.length / 3)); pos.push(...m.pos.slice(v * 3, v * 3 + 3)); nor.push(...m.nor.slice(v * 3, v * 3 + 3)); }
      keep.push(n);
    }
  }
  Object.assign(m, { index: keep, pos, nor });
}

export function build(parts: Parts): { parts: Part[]; triangles: number; notes: string[] } {
  const notes = new Set<string>();
  const out: Part[] = [];
  let [tris, ops] = [0, 0];
  const work = { left: 40_000_000 };
  const blobs = new Map<string, THREE.BufferGeometry>();
  for (const [name, list_] of Object.entries(parts)) {
    const c: Ctx = { part: { name, meshes: [], models: [] }, by: new Map(), m: new THREE.Matrix4(), tris, ops, depth: 0, notes, seed: 1234567 + name.length * 7919, work, blobs };
    out.push(c.part);
    try { runOps(c, list_); } catch (e) {
      if (!(e instanceof Exhausted)) throw e;
      notes.add(`${e.message}. The rest of "${name}" was skipped`);
    }
    [tris, ops] = [Math.min(c.tris, MAX_TRIANGLES), Math.min(c.ops, MAX_OPS)];
  }
  for (const p of out) for (const m of p.meshes) trim(m);
  const box = new THREE.Box3();
  for (const p of out) for (const m of p.meshes) for (let i = 0; i < m.pos.length; i += 3) box.expandByPoint(new THREE.Vector3(m.pos[i], m.pos[i + 1], m.pos[i + 2]));
  const edge = SITE / 2 + 2;
  if (!box.isEmpty() && Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z) > edge) notes.add(`Something sticks out of the site: x runs from ${box.min.x.toFixed(0)} to ${box.max.x.toFixed(0)}, z from ${box.min.z.toFixed(0)} to ${box.max.z.toFixed(0)}, and the site ends at 32`);
  if (box.max.y > 90) notes.add(`The top is at ${box.max.y.toFixed(0)}, above the limit of 90`);
  return { parts: out, triangles: Math.round(tris), notes: [...notes].slice(0, 8) };
}
