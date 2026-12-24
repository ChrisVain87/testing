import * as THREE from 'three';
import { speciesOf } from '../creatures/species';
import { thin } from './leaves';
import { lookOf, surface } from './materials';
import { loader } from './plots';

type Shape = { body: THREE.Mesh[]; eyes: THREE.Mesh[]; eyeAt: number };
let shapes: Map<string, Shape> | null = null;
let asked: Promise<void> | null = null;

export function loadFigures(): Promise<void> {
  asked ??= loader.loadAsync('/api/plots/species.glb').then(async (g) => {
    const all = new Map<string, Shape>();
    for (const node of g.scene.children) {
      const [id, part] = String(node.userData.name ?? node.name).split('_');
      const s = all.get(id) ?? { body: [], eyes: [], eyeAt: 0 };
      node.traverse((o) => { if (o instanceof THREE.Mesh) (part ? s.eyes : s.body).push(o); });
      if (part) { const b = new THREE.Box3(); for (const m of s.eyes) { m.geometry.computeBoundingBox(); b.union(m.geometry.boundingBox!); } s.eyeAt = (b.min.y + b.max.y) / 2; }
      all.set(id, s);
    }
    await Promise.all([...all.values()].flatMap((s) => s.body).map(async (m) => { m.geometry = await thin(m.geometry, 0.4, 0.006); }));
    shapes = all;
  }).catch((e) => { asked = null; throw e; });
  return asked;
}

const paints = new Map<string, THREE.Material>();
/** Colours ff0001 to ff0003 in the file stand for body, belly and accent. */
function paint(m: THREE.MeshStandardMaterial, skin: string[]) {
  const look = lookOf(m);
  const code = look.color.getHex(THREE.SRGBColorSpace) - 0xff0000;
  if (code >= 1 && code <= 3) look.color.set(skin[code - 1]);
  const key = `${look.color.getHex()}-${look.rough}-${look.metal}-${look.pattern}-${look.glow}`;
  let r = paints.get(key);
  if (!r) { r = surface({ ...look, soft: 1 }); paints.set(key, r); }
  return r;
}

/** A creature in the round. Null until the shapes have arrived. */
export class Figure {
  readonly root = new THREE.Group();
  readonly pose = new THREE.Group();
  private readonly eyes = new THREE.Group();
  private readonly eyeAt: number;
  static of(preset: string, variant: number) { const s = shapes?.get(speciesOf(preset).id); return s ? new Figure(s, speciesOf(preset).skins[variant] ?? speciesOf(preset).skins[0]) : null; }

  private constructor(s: Shape, skin: string[]) {
    const add = (to: THREE.Group, m: THREE.Mesh, cast: boolean) => { const c = new THREE.Mesh(m.geometry, paint(m.material as THREE.MeshStandardMaterial, skin)); c.castShadow = cast; c.receiveShadow = true; to.add(c); };
    for (const m of s.body) add(this.pose, m, true);
    for (const m of s.eyes) add(this.eyes, m, false);
    this.eyeAt = s.eyeAt;
    this.pose.add(this.eyes);
    this.root.add(this.pose);
  }
  blink(closed: boolean) { const k = closed ? 0.1 : 1; this.eyes.scale.y = k; this.eyes.position.y = this.eyeAt * (1 - k); }
}

// ── Portraits ───────────────────────────────────────────────

let studio: { r: THREE.WebGLRenderer; scene: THREE.Scene; cam: THREE.PerspectiveCamera } | null = null;
const cast = new Map<string, Figure>();
/** Draw a creature on a 2D canvas, lit like a toy on a shelf. Returns false while the shapes are still loading. */
export function portrait(canvas: HTMLCanvasElement, preset: string, variant: number, closed: boolean, turn = 0.42): boolean {
  if (!shapes) return false;
  if (!studio) {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    r.toneMapping = THREE.NeutralToneMapping;
    const scene = new THREE.Scene();
    const key = new THREE.DirectionalLight(0xfff0da, 3.4), rim = new THREE.DirectionalLight(0xa9c8ff, 2.6);
    key.position.set(-5, 8, 9);
    rim.position.set(7, 6, -8);
    scene.add(key, rim, new THREE.HemisphereLight(0xdcecff, 0xb09a86, 1.5));
    const cam = new THREE.PerspectiveCamera(22, 1, 1, 100);
    cam.position.set(0, 8.6, 31.5);
    cam.lookAt(0, 5.15, 0);
    studio = { r, scene, cam };
  }
  const id = `${preset}-${variant}`;
  const f = cast.get(id) ?? Figure.of(preset, variant);
  if (!f) return false;
  cast.set(id, f);
  f.blink(closed);
  f.root.rotation.y = turn;
  studio.scene.add(f.root);
  if (studio.r.domElement.width !== canvas.width) studio.r.setSize(canvas.width, canvas.height, false);
  studio.r.render(studio.scene, studio.cam);
  studio.scene.remove(f.root);
  const c = canvas.getContext('2d')!;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.drawImage(studio.r.domElement, 0, 0, canvas.width, canvas.height);
  return true;
}
