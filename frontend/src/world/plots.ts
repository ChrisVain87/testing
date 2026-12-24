import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { api } from '../net/api';
import type { Placement, PlotInfo } from '../types';
import { UNIT, heightOf } from './land';
import { coverOf, grassy, leafy } from './leaves';
import { lookOf, revealDepth, surface } from './materials';
import { CHUNK } from './terrain';

export const loader = new GLTFLoader();
/** Uploaded files, shared between everything that shows them. Files never change, so neither does this. */
const files = new Map<string, Promise<THREE.Object3D>>();
export function loadFile(id: string): Promise<THREE.Object3D> {
  let f = files.get(id);
  if (!f) {
    f = loader.loadAsync(`/api/plots/files/${id}`).then((g) => {
      g.scene.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true; });
      return g.scene;
    });
    f.catch(() => files.delete(id));
    files.set(id, f);
    if (files.size > 80) files.delete(files.keys().next().value as string);
  }
  return f;
}

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const RAD = Math.PI / 180;

/** One named part: it can be printed into view, picked up, turned, scaled and recoloured. */
export class PartView {
  readonly group = new THREE.Group();
  private readonly content = new THREE.Group();
  readonly reveal = { value: 1e6 };
  private top = 1;
  private from = 0;
  private t = 1;
  private wait = 0;
  private readonly own: { m: THREE.MeshStandardMaterial; color: THREE.Color }[] = [];
  private tint: string | undefined;

  constructor(readonly name: string, readonly mark: string, node: THREE.Object3D, readonly pivot: THREE.Vector3, covered: Set<number>) {
    this.group.name = name;
    this.content.position.copy(pivot).negate();
    this.group.add(this.content);
    const depth = revealDepth(this.reveal);
    const box = new THREE.Box3();
    node.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const look = lookOf(o.material as THREE.MeshStandardMaterial);
      const m = surface(look, this.reveal);
      if (look.alpha === 1) this.own.push({ m, color: look.color.clone() });
      const mesh = new THREE.Mesh(look.pattern === 'leaf' ? leafy(o.geometry, 0.55, 9000) : look.pattern === 'grass' ? grassy(o.geometry, covered) : o.geometry, m);
      mesh.castShadow = look.alpha === 1 && look.glow < 0.5;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = depth;
      if (look.alpha < 1) mesh.renderOrder = 2;
      mesh.geometry.computeBoundingBox();
      box.union(mesh.geometry.boundingBox!);
      this.content.add(mesh);
    });
    if (!box.isEmpty()) { this.from = box.min.y; this.top = box.max.y; }
    for (const { asset, matrix } of (node.userData.models ?? []) as { asset: string; matrix: number[] }[]) {
      const at = new THREE.Group();
      new THREE.Matrix4().fromArray(matrix).decompose(at.position, at.quaternion, at.scale);
      this.content.add(at);
      void loadFile(asset).then((f) => {
        const copy = f.clone();
        copy.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const m = (Array.isArray(o.material) ? o.material[0] : o.material).clone() as THREE.MeshStandardMaterial;
          o.material = m;
          if (m.color) this.own.push({ m, color: m.color.clone() });
        });
        at.add(copy);
        this.paint(this.tint);
      }, () => {});
    }
  }

  place(h: Placement = {}) {
    const [p, r, s] = [h.p ?? [0, 0, 0], h.r ?? [0, 0, 0], h.s ?? [1, 1, 1]];
    this.group.position.set(p[0], p[1], p[2]).add(this.pivot);
    this.group.rotation.set(r[0] * RAD, r[1] * RAD, r[2] * RAD, 'YXZ');
    this.group.scale.set(s[0], s[1], s[2]);
    this.paint(h.c);
  }
  paint(c?: string) {
    this.tint = c;
    for (const { m, color } of this.own) if (c) m.color.set(c); else m.color.copy(color);
  }
  get placement(): Placement {
    const { position: p, rotation: r, scale: s } = this.group;
    return { p: p.clone().sub(this.pivot).toArray(), r: [r.x / RAD, r.y / RAD, r.z / RAD], s: s.toArray(), ...(this.tint && { c: this.tint }) };
  }
  print(wait: number) { this.wait = wait; this.t = 0; this.reveal.value = this.from; this.group.visible = false; }
  get printing() { return this.t < 1; }
  update(dt: number) {
    if (this.t >= 1) return;
    if ((this.wait -= dt) > 0) return;
    this.group.visible = true;
    this.t = Math.min(1, this.t + dt / Math.min(5, 1.2 + (this.top - this.from) * 0.09));
    this.reveal.value = this.t === 1 ? 1e6 : this.from + (this.top - this.from + 0.7) * (1 - (1 - this.t) ** 1.6);
  }
  glow(on: boolean) { for (const { m } of this.own) m.emissive?.set(on ? 0x2a4a66 : 0); }
  dispose(keepGeometry = false) {
    this.group.removeFromParent();
    this.content.children.forEach((o) => { if (o instanceof THREE.Mesh && !keepGeometry) o.geometry.dispose(); });
    for (const { m } of this.own) m.dispose();
  }
}

const GRID = 32;

/** One creation in the world. */
export class PlotView {
  readonly group = new THREE.Group();
  readonly parts = new Map<string, PartView>();
  private version = 0;
  private shape = 0;
  private fetching = false;
  /** Set while the owner drags something, so an update does not pull it out of their hands */
  hold = false;
  /** Highest point per 2x2 units, for deciding which name tags are out of sight */
  private tops = new Float32Array(GRID * GRID);
  onChange: () => void = () => {};

  /** `at`: where the server keeps it. Contest entries are frozen copies with an address of their own. */
  constructor(public info: PlotInfo, private readonly at = `/plots/${info.id}`, private readonly printFirst = false) {
    this.group.scale.setScalar(UNIT);
    this.group.position.set(info.cx * CHUNK + CHUNK / 2, heightOf(info.ground), info.cy * CHUNK + CHUNK / 2);
  }

  async sync(info: PlotInfo): Promise<void> {
    this.info = info;
    if (this.fetching || this.version >= info.version) return;
    this.fetching = true;
    let ok = false;
    try {
      const s = await api.scene(this.at);
      if (s.shape !== this.shape) await this.load(`/api${this.at}/shape.glb?v=${s.shape}`, this.shape > 0 || this.printFirst);
      this.shape = s.shape;
      this.version = s.version;
      if (!this.hold) for (const [name, p] of this.parts) p.place(s.place[name]);
      this.measure();
      ok = true;
      this.onChange();
    } catch { /* tried again on the next event or visit */ } finally {
      this.fetching = false;
    }
    if (ok && this.version < this.info.version) return this.sync(this.info);
  }

  private async load(url: string, show: boolean) {
    const g = await loader.loadAsync(url);
    const solid: THREE.Mesh[] = [];
    g.scene.traverse((o) => { if (o instanceof THREE.Mesh && lookOf(o.material as THREE.MeshStandardMaterial).pattern !== 'grass') solid.push(o); });
    const covered = coverOf(solid);
    const seen = new Set<string>();
    let wait = 0;
    for (const node of [...g.scene.children]) {
      const name = String(node.userData.name ?? node.name);
      seen.add(name);
      const mark = fingerprint(node);
      const old = this.parts.get(name);
      if (old?.mark === mark) continue;
      const p = new PartView(name, mark, node, new THREE.Vector3(...((node.userData.pivot ?? [0, 0, 0]) as [number, number, number])), covered);
      old?.dispose();
      this.parts.set(name, p);
      this.group.add(p.group);
      if (show && !still()) { p.print(wait); wait += 0.55; }
    }
    for (const [name, p] of this.parts) if (!seen.has(name)) { p.dispose(); this.parts.delete(name); }
  }

  private measure() {
    this.tops.fill(-1);
    const v = new THREE.Vector3();
    this.group.updateMatrixWorld(true);
    const inverse = this.group.matrixWorld.clone().invert();
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const p = o.geometry.getAttribute('position') as THREE.BufferAttribute;
      const m = inverse.clone().multiply(o.matrixWorld);
      for (let i = 0; i < p.count; i += p.count > 20_000 ? 5 : 1) {
        v.fromBufferAttribute(p, i).applyMatrix4(m);
        const x = Math.floor((v.x + 32) / 2), z = Math.floor((v.z + 32) / 2);
        if (x >= 0 && z >= 0 && x < GRID && z < GRID) this.tops[z * GRID + x] = Math.max(this.tops[z * GRID + x], v.y);
      }
    });
  }
  get height() { return Math.max(4, ...this.tops); }
  /** Does the creation stand between these two points? */
  hides(eye: THREE.Vector3, to: THREE.Vector3) {
    const a = eye.clone().sub(this.group.position).divideScalar(UNIT);
    const b = to.clone().sub(this.group.position).divideScalar(UNIT);
    const steps = Math.ceil(a.distanceTo(b) / 1.5);
    const p = new THREE.Vector3();
    for (let i = 1; i < steps - 2; i++) {
      p.lerpVectors(a, b, i / steps);
      const x = Math.floor((p.x + 32) / 2), z = Math.floor((p.z + 32) / 2);
      if (x >= 0 && z >= 0 && x < GRID && z < GRID && p.y > 0.5 && p.y < this.tops[z * GRID + x] - 0.5) return true;
    }
    return false;
  }

  pick(ray: THREE.Raycaster): PartView | null {
    const hit = ray.intersectObject(this.group, true).find((h) => h.object.visible && !(h.object instanceof THREE.Line));
    for (let o = hit?.object ?? null; o; o = o.parent) { const p = o.parent === this.group ? this.parts.get(o.name) : undefined; if (p) return p; }
    return null;
  }
  update(dt: number) { for (const p of this.parts.values()) p.update(dt); }
  dispose() {
    for (const p of this.parts.values()) p.dispose();
    this.group.removeFromParent();
  }
}

/** Cheap way to see whether a part really changed. */
function fingerprint(node: THREE.Object3D): string {
  let h = 2166136261;
  const add = (n: number) => { h = Math.imul(h ^ Math.round(n * 512), 16777619); };
  node.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const a = (o.geometry.getAttribute('position') as THREE.BufferAttribute).array;
    add(a.length);
    for (let i = 0; i < a.length; i += Math.max(1, Math.floor(a.length / 900))) add(a[i]);
    const m = o.material as THREE.MeshStandardMaterial;
    [m.color.r, m.color.g, m.color.b, m.roughness, m.metalness, m.opacity].forEach(add);
  });
  return `${h}${JSON.stringify(node.userData.models ?? [])}`;
}
