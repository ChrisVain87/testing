import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

import { COMPANIONS, FORMATS } from './formats';

const EXPORT_FIRST: Record<string, string> = { blend: 'Blender', skp: 'SketchUp', max: '3ds Max', ma: 'Maya', mb: 'Maya', c4d: 'Cinema 4D', f3d: 'Fusion', sldprt: 'SolidWorks', '3dm': 'Rhino', ztl: 'ZBrush' };
const MAX_TRIANGLES = 180_000;
/** Longest side of a freshly added model, in units */
const FIT = 24;

const extension = (n: string) => n.toLowerCase().split('.').pop() ?? '';
const base = (n: string) => n.replace(/\\/g, '/').split('/').pop()!.toLowerCase();

async function unzip(file: File): Promise<File[]> {
  const { unzipSync } = await import('three/examples/jsm/libs/fflate.module.js');
  let total = 0;
  const out = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (f: { name: string; originalSize: number }) => {
      if (f.name.startsWith('__MACOSX') || ![...FORMATS, ...COMPANIONS].includes(extension(f.name))) return false;
      if ((total += f.originalSize) > 400e6) throw new Error('This zip is too large to unpack');
      return true;
    },
  });
  return Object.entries(out).filter(([, d]) => d.length).map(([n, d]) => new File([d as Uint8Array<ArrayBuffer>], n));
}

/** CAD files describe exact curves; OpenCascade turns them into triangles. */
async function cad(file: File, kind: string): Promise<THREE.Object3D> {
  const [{ default: start }, { default: wasm }] = await Promise.all([import('occt-import-js'), import('occt-import-js/dist/occt-import-js.wasm?url')]);
  const occt = await start({ locateFile: () => wasm });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const read = { step: occt.ReadStepFile, stp: occt.ReadStepFile, iges: occt.ReadIgesFile, igs: occt.ReadIgesFile, brep: occt.ReadBrepFile }[kind]!;
  const r = read(bytes, { linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.4 });
  if (!r.success) throw new Error('This CAD file could not be read');
  const g = new THREE.Group();
  for (const m of r.meshes) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(m.attributes.position.array, 3));
    if (m.attributes.normal) geo.setAttribute('normal', new THREE.Float32BufferAttribute(m.attributes.normal.array, 3));
    geo.setIndex(Array.from(m.index.array));
    g.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: m.color ? new THREE.Color(...m.color) : 0xb8bcc6, roughness: 0.45, metalness: 0.3 })));
  }
  g.rotation.x = -Math.PI / 2; // CAD has z up
  return g;
}

async function read(main: File, all: File[]): Promise<THREE.Object3D> {
  const kind = extension(main.name);
  const urls = new Map(all.map((f) => [base(f.name), URL.createObjectURL(f)]));
  const manager = new THREE.LoadingManager();
  // Files refer to each other by path; only what was handed over is ever loaded
  manager.setURLModifier((u) => (u.startsWith('blob:') && [...urls.values()].includes(u)) || u.startsWith('data:') ? u : urls.get(base(decodeURIComponent(u.split('?')[0]))) ?? 'data:,');
  const settled = new Promise<void>((done) => { manager.onLoad = () => done(); setTimeout(done, 15_000); });
  const url = urls.get(base(main.name))!;
  const zUp = (o: THREE.Object3D) => { const g = new THREE.Group(); g.add(o); g.rotation.x = -Math.PI / 2; return g; };
  const plain = (g: THREE.BufferGeometry) => { if (!g.getAttribute('normal')) g.computeVertexNormals(); return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: g.getAttribute('color') ? 0xffffff : 0xc9ccd6, vertexColors: !!g.getAttribute('color'), roughness: 0.6 })); };
  try {
    let o: THREE.Object3D;
    switch (kind) {
      case 'glb': case 'gltf': {
        const [{ GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }] = await Promise.all([import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/loaders/DRACOLoader.js'), import('three/examples/jsm/libs/meshopt_decoder.module.js')]);
        const draco = new DRACOLoader().setDecoderPath('/draco/');
        const g: GLTF = await new GLTFLoader(manager).setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
        draco.dispose();
        o = g.scene;
        break;
      }
      case 'obj': {
        const [{ OBJLoader }, { MTLLoader }] = await Promise.all([import('three/examples/jsm/loaders/OBJLoader.js'), import('three/examples/jsm/loaders/MTLLoader.js')]);
        const l = new OBJLoader(manager);
        const mtl = all.find((f) => extension(f.name) === 'mtl');
        if (mtl) { const m = await new MTLLoader(manager).loadAsync(urls.get(base(mtl.name))!); m.preload(); l.setMaterials(m); }
        o = await l.loadAsync(url);
        break;
      }
      case 'fbx': o = await new (await import('three/examples/jsm/loaders/FBXLoader.js')).FBXLoader(manager).loadAsync(url); break;
      case 'stl': o = zUp(plain(await new (await import('three/examples/jsm/loaders/STLLoader.js')).STLLoader(manager).loadAsync(url))); break;
      case 'ply': o = plain(await new (await import('three/examples/jsm/loaders/PLYLoader.js')).PLYLoader(manager).loadAsync(url)); break;
      case 'dae': o = (await new (await import('three/examples/jsm/loaders/ColladaLoader.js')).ColladaLoader(manager).loadAsync(url))!.scene; break;
      case '3mf': o = zUp(await new (await import('three/examples/jsm/loaders/3MFLoader.js')).ThreeMFLoader(manager).loadAsync(url)); break;
      case '3ds': o = zUp(await new (await import('three/examples/jsm/loaders/TDSLoader.js')).TDSLoader(manager).loadAsync(url)); break;
      case 'amf': o = zUp(await new (await import('three/examples/jsm/loaders/AMFLoader.js')).AMFLoader(manager).loadAsync(url)); break;
      case 'wrl': o = await new (await import('three/examples/jsm/loaders/VRMLLoader.js')).VRMLLoader(manager).loadAsync(url); break;
      case 'usdz': case 'usda': case 'usdc': o = await new (await import('three/examples/jsm/loaders/USDLoader.js')).USDLoader(manager).loadAsync(url); break;
      case 'vox': {
        const r = await new (await import('three/examples/jsm/loaders/VOXLoader.js')).VOXLoader(manager).loadAsync(url) as unknown as { scene?: THREE.Object3D };
        if (!r.scene) throw new Error('This MagicaVoxel file has nothing in it');
        o = r.scene;
        break;
      }
      default: o = await cad(main, kind);
    }
    if (['obj', 'fbx', 'dae', '3ds', 'gltf'].includes(kind) && all.length > 1) await settled;
    return o;
  } finally {
    setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 30_000);
  }
}

/** Average colour of a texture, noted for the server's own simple renderer. */
function average(t: THREE.Texture | null): number[] | null {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 8;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(t!.image as CanvasImageSource, 0, 0, 8, 8);
    const d = x.getImageData(0, 0, 8, 8).data;
    const sum = [0, 0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 4; k++) sum[k] += k === 3 ? d[i + 3] : d[i + k] * d[i + 3];
    return sum[3] ? new THREE.Color(sum[0] / sum[3] / 255, sum[1] / sum[3] / 255, sum[2] / sum[3] / 255).convertSRGBToLinear().toArray() : null;
  } catch { return null; }
}
function standard(m: THREE.Material): THREE.MeshStandardMaterial {
  const p = m as THREE.MeshPhongMaterial & THREE.MeshStandardMaterial;
  const s = new THREE.MeshStandardMaterial({
    name: m.name, color: p.color ?? 0xcccccc, map: p.map ?? null, roughness: p.isMeshStandardMaterial ? p.roughness : p.shininess ? Math.max(0.2, 1 - p.shininess / 120) : 0.8, metalness: p.isMeshStandardMaterial ? p.metalness : 0,
    normalMap: p.normalMap ?? null, roughnessMap: p.roughnessMap ?? null, metalnessMap: p.metalnessMap ?? null, emissive: p.emissive ?? 0, emissiveMap: p.emissiveMap ?? null, emissiveIntensity: Math.min(3, p.emissiveIntensity ?? 1),
    vertexColors: m.vertexColors, transparent: m.transparent && m.opacity < 1, opacity: m.opacity, alphaTest: m.alphaTest || (m.transparent && m.opacity === 1 && p.map ? 0.4 : 0), side: m.side,
  });
  const a = s.map && average(s.map);
  if (a) s.userData = { average: a };
  return s;
}

/** Any supported file in, one tidy GLB out: standing on the ground, sensibly sized and not too heavy. */
export async function convert(input: File[], say: (s: string) => void): Promise<{ name: string; glb: Blob; triangles: number }> {
  say('Reading the file');
  const all = (await Promise.all(input.map((f) => (extension(f.name) === 'zip' ? unzip(f) : [f])))).flat();
  const main = FORMATS.filter((f) => f !== 'zip').map((k) => all.find((f) => extension(f.name) === k)).find(Boolean);
  if (!main) {
    const app = input.map((f) => EXPORT_FIRST[extension(f.name)]).find(Boolean);
    throw new Error(app ? `${app} files can only be opened by ${app} itself. Export it there as GLB, then add that` : 'There is no 3D model in there that I know how to read');
  }
  let source: THREE.Object3D;
  try {
    let timer = 0;
    const late = new Promise<never>((_, no) => { timer = window.setTimeout(() => no(new Error('This file takes too long to read. Try a smaller one, or export it as GLB')), 90_000); });
    source = await Promise.race([read(main, all), late]).finally(() => clearTimeout(timer));
  } catch (e) {
    throw new Error(e instanceof Error && e.message.startsWith('This ') ? e.message : `This .${extension(main.name)} file could not be read. It may be damaged or use a feature that is not supported`);
  }

  say('Tidying up');
  source.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  const mats = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  source.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh || !o.visible) return;
    const m = o as THREE.Mesh | THREE.SkinnedMesh | THREE.InstancedMesh;
    const from = m.geometry;
    const count = from.getAttribute('position')?.count;
    if (!count) return;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) { m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld); pos.set([v.x, v.y, v.z], i * 3); }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    for (const k of ['uv', 'color']) if (from.getAttribute(k)) g.setAttribute(k, from.getAttribute(k).clone());
    if (from.index) g.setIndex(from.index.clone());
    const skinned = (m as THREE.SkinnedMesh).isSkinnedMesh;
    if (from.getAttribute('normal') && !skinned) {
      const n = from.getAttribute('normal');
      const nm = new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
      const out = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) { v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); out.set([v.x, v.y, v.z], i * 3); }
      g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
    } else g.computeVertexNormals();
    if (m.matrixWorld.determinant() < 0) { const ix = g.index ?? new THREE.BufferAttribute(Uint32Array.from({ length: count }, (_, i) => i), 1); for (let i = 0; i + 2 < ix.count; i += 3) { const b = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, b); } g.setIndex(ix); }
    const list = Array.isArray(m.material) ? m.material : [m.material];
    const groups = Array.isArray(m.material) && from.groups.length ? from.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
    for (const part of groups) {
      const mat = list[part.materialIndex ?? 0] ?? list[0];
      if (!mats.has(mat)) mats.set(mat, standard(mat));
      let piece = g;
      if (groups.length > 1) {
        piece = g.clone();
        const src = g.index ? g.index.array : Uint32Array.from({ length: count }, (_, i) => i);
        piece.setIndex(new THREE.BufferAttribute(Uint32Array.from((src as Uint32Array).slice(part.start, part.start + part.count)), 1));
      }
      meshes.push(new THREE.Mesh(piece, mats.get(mat)!));
    }
  });
  const count = (m: THREE.Mesh) => (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3;
  let triangles = meshes.reduce((n, m) => n + count(m), 0);
  if (!triangles) throw new Error('There is nothing solid in this file');
  if (triangles > 6_000_000) throw new Error('This model is far too detailed. Reduce it to under 6 million triangles first');

  const { mergeVertices } = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
  for (const m of meshes) if (!m.geometry.index) m.geometry = mergeVertices(m.geometry);
  if (triangles > MAX_TRIANGLES) {
    say(`Simplifying ${Math.round(triangles / 1000)} thousand triangles`);
    const { MeshoptSimplifier } = await import('meshoptimizer');
    await MeshoptSimplifier.ready;
    const ratio = MAX_TRIANGLES / triangles;
    for (const m of meshes) {
      const ix = Uint32Array.from(m.geometry.index!.array);
      const p = m.geometry.getAttribute('position').array as Float32Array;
      const goal = Math.max(36, Math.floor((ix.length * ratio) / 3) * 3);
      if (ix.length <= goal) continue;
      let [next] = MeshoptSimplifier.simplify(ix, p, 3, goal, 0.03, ['LockBorder']);
      // Scans full of loose bits ignore borders; then shape matters more than seams
      if (next.length > goal * 1.6) [next] = MeshoptSimplifier.simplifySloppy(ix, p, 3, null, goal, 0.2);
      m.geometry.setIndex(new THREE.BufferAttribute(next, 1));
      m.geometry = compact(m.geometry);
    }
    triangles = meshes.reduce((n, m) => n + count(m), 0);
  }

  const box = new THREE.Box3();
  for (const m of meshes) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox!); }
  const size = box.getSize(new THREE.Vector3());
  const k = FIT / Math.max(size.x, size.y, size.z, 1e-9);
  if (!Number.isFinite(k)) throw new Error('This file contains broken coordinates');
  const mid = box.getCenter(new THREE.Vector3());
  const fit = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-mid.x, -box.min.y, -mid.z));
  const scene = new THREE.Scene();
  for (const m of meshes) { m.geometry.applyMatrix4(fit); scene.add(m); }

  say('Packing');
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
  for (const maxTextureSize of [1024, 512, 256]) {
    const out = (await new GLTFExporter().parseAsync(scene, { binary: true, maxTextureSize })) as ArrayBuffer;
    if (out.byteLength < 15.5e6) return { name: main.name.split('/').pop()!, glb: new Blob([out], { type: 'model/gltf-binary' }), triangles: Math.round(triangles) };
  }
  throw new Error('This model stays too large, even simplified');
}

/** Drop vertices that no triangle uses any more. */
function compact(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const map = new Map<number, number>();
  const index = Uint32Array.from(g.index!.array, (i) => { let n = map.get(i); if (n === undefined) map.set(i, (n = map.size)); return n; });
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) {
    const b = a as THREE.BufferAttribute;
    const array = new (b.array.constructor as new (n: number) => Float32Array)(map.size * b.itemSize);
    for (const [from, to] of map) for (let k = 0; k < b.itemSize; k++) array[to * b.itemSize + k] = b.array[from * b.itemSize + k];
    out.setAttribute(name, new THREE.BufferAttribute(array, b.itemSize, b.normalized));
  }
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}
