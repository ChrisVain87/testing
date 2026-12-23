import * as THREE from 'three';
import type { Part } from './shapes';

/** glTF binary, written and read without dependencies: every creation and every upload is one of these. */
export interface Tri { pos: Float32Array; index: Uint32Array | null; color: [number, number, number]; alpha: number; glow: number }

export function writeGlb(parts: Part[]): Buffer {
  const chunks: Buffer[] = [];
  let size = 0;
  const views: object[] = [];
  const accessors: object[] = [];
  const add = (data: Float32Array | Int8Array | Uint32Array, target: number, accessor: object, stride?: number) => {
    const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const pad = (4 - (b.length % 4)) % 4;
    views.push({ buffer: 0, byteOffset: size, byteLength: b.length, target, ...(stride && { byteStride: stride }) });
    chunks.push(b, Buffer.alloc(pad));
    size += b.length + pad;
    return accessors.push({ bufferView: views.length - 1, ...accessor }) - 1;
  };
  const materials: object[] = [];
  const known = new Map<string, number>();
  const linear = (c: number) => { const v = new THREE.Color(c); return [v.r, v.g, v.b]; };
  const meshes: object[] = [];
  const nodes = parts.map((p) => {
    const node: Record<string, unknown> = { name: p.name };
    const box = new THREE.Box3();
    const primitives = p.meshes.filter((m) => m.index.length).map((m) => {
      const key = JSON.stringify(m.surface);
      let material = known.get(key);
      if (material === undefined) {
        const { color, rough, metal, pattern, alpha, glow } = m.surface;
        material = materials.push({
          pbrMetallicRoughness: { baseColorFactor: [...linear(color), alpha ?? 1], metallicFactor: metal, roughnessFactor: rough },
          ...(alpha && { alphaMode: 'BLEND' }), ...(glow && { emissiveFactor: linear(color).map((v) => v * glow) }), extras: { pattern, ...(glow && { glow }) },
        }) - 1;
        known.set(key, material);
      }
      const pos = new Float32Array(m.pos);
      const nor = new Int8Array((m.nor.length / 3) * 4);
      const b = new THREE.Box3();
      for (let i = 0, k = 0; i < m.nor.length; i += 3, k += 4) {
        for (let j = 0; j < 3; j++) nor[k + j] = Math.round(m.nor[i + j] * 127);
        b.expandByPoint(new THREE.Vector3(pos[i], pos[i + 1], pos[i + 2]));
      }
      box.union(b);
      return {
        attributes: {
          POSITION: add(pos, 34962, { componentType: 5126, count: pos.length / 3, type: 'VEC3', min: b.min.toArray(), max: b.max.toArray() }),
          NORMAL: add(nor, 34962, { componentType: 5120, normalized: true, count: nor.length / 4, type: 'VEC3' }, 4),
        },
        indices: add(new Uint32Array(m.index), 34963, { componentType: 5125, count: m.index.length, type: 'SCALAR' }), material,
      };
    });
    if (primitives.length) node.mesh = meshes.push({ primitives }) - 1;
    for (const m of p.models) box.expandByPoint(new THREE.Vector3().setFromMatrixPosition(m.matrix));
    // Parts turn and grow around the middle of their base
    const pivot = box.isEmpty() ? [0, 0, 0] : [(box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2];
    node.extras = { pivot: pivot.map((v) => Math.round(v * 1000) / 1000), models: p.models.map((m) => ({ asset: m.asset, matrix: m.matrix.toArray() })) };
    return node;
  });
  const json: Record<string, unknown> = { asset: { version: '2.0', generator: 'Creature World' }, extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'], scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes };
  if (size) Object.assign(json, { buffers: [{ byteLength: size }], bufferViews: views, accessors, meshes, materials });
  return pack(json, Buffer.concat(chunks));
}

function pack(json: object, bin: Buffer): Buffer {
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(20);
  const total = 20 + text.length + (bin.length ? 8 + bin.length : 0);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
  head.writeUInt32LE(text.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  if (!bin.length) return Buffer.concat([head, text]);
  const b = Buffer.alloc(8);
  b.writeUInt32LE(bin.length, 0); b.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, text, b, bin]);
}

const SAFE_EXTENSIONS = /^KHR_(materials_\w+|texture_transform|mesh_quantization)$|^EXT_texture_webp$/;
const COMPONENTS: Record<number, [size: number, read: (b: Buffer, o: number) => number, unit: number]> = {
  5120: [1, (b, o) => b.readInt8(o), 127], 5121: [1, (b, o) => b.readUInt8(o), 255], 5122: [2, (b, o) => b.readInt16LE(o), 32767], 5123: [2, (b, o) => b.readUInt16LE(o), 65535],
  5125: [4, (b, o) => b.readUInt32LE(o), 1], 5126: [4, (b, o) => b.readFloatLE(o), 1],
};
export class BadFile extends Error {}
/* eslint-disable @typescript-eslint/no-explicit-any */

/** Strict reader for files that came from outside. Anything odd is refused, nothing in it is ever fetched or run. */
export function readGlb(file: Buffer, limits = { triangles: 400_000, nodes: 3000 }): { tris: Tri[]; triangles: number; size: [number, number, number] } {
  const bad = (why: string) => new BadFile(`This file can't be used: ${why}`);
  if (file.length < 20 || file.readUInt32LE(0) !== 0x46546c67 || file.readUInt32LE(4) !== 2) throw bad('it is not a GLB');
  if (file.readUInt32LE(8) !== file.length) throw bad('it is incomplete');
  const jsonLength = file.readUInt32LE(12);
  if (file.readUInt32LE(16) !== 0x4e4f534a || 20 + jsonLength > file.length || jsonLength > 8_000_000) throw bad('its description is damaged');
  let g: any;
  try { g = JSON.parse(file.toString('utf8', 20, 20 + jsonLength)); } catch { throw bad('its description is damaged'); }
  const start = 20 + jsonLength + 8;
  const bin = start <= file.length ? file.subarray(start) : Buffer.alloc(0);
  if (!Array.isArray(g.buffers) || g.buffers.length !== 1 || g.buffers[0].uri !== undefined) throw bad('it refers to other files');
  if ((g.images ?? []).some((i: any) => i.uri !== undefined || !/^image\/(png|jpeg|webp)$/.test(i.mimeType ?? ''))) throw bad('it refers to other images');
  const odd = [...(g.extensionsUsed ?? []), ...(g.extensionsRequired ?? [])].find((e: unknown) => !SAFE_EXTENSIONS.test(String(e)));
  if (odd) throw bad(`it uses ${String(odd).slice(0, 40)}`);
  const read = (index: number, width: number): Float32Array => {
    const a = g.accessors?.[index];
    const v = g.bufferViews?.[a?.bufferView];
    const c = COMPONENTS[a?.componentType];
    if (!a || !v || !c || a.sparse || !Number.isInteger(a.count) || a.count < 0 || a.count > limits.triangles * 3) throw bad('its geometry is damaged');
    const [bytes, get, unit] = c;
    const stride = v.byteStride ?? bytes * width;
    const from = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    if (!Number.isInteger(from) || !Number.isInteger(stride) || from < 0 || stride < bytes || (a.count && from + stride * (a.count - 1) + bytes * width > bin.length)) throw bad('its geometry is damaged');
    const out = new Float32Array(a.count * width);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < width; k++) out[i * width + k] = get(bin, from + i * stride + k * bytes) / (a.normalized ? unit : 1);
    return out;
  };
  const tris: Tri[] = [];
  const box = new THREE.Box3();
  let triangles = 0;
  let visited = 0;
  const walk = (index: number, parent: THREE.Matrix4, depth: number) => {
    const n = g.nodes?.[index];
    if (!n || depth > 40 || ++visited > limits.nodes) throw bad('it is too complicated');
    const m = new THREE.Matrix4();
    if (Array.isArray(n.matrix) && n.matrix.length === 16) m.fromArray(n.matrix);
    else m.compose(new THREE.Vector3(...((n.translation ?? [0, 0, 0]) as [number, number, number])), new THREE.Quaternion(...((n.rotation ?? [0, 0, 0, 1]) as [number, number, number, number])), new THREE.Vector3(...((n.scale ?? [1, 1, 1]) as [number, number, number])));
    m.premultiply(parent);
    if (n.mesh !== undefined) for (const p of g.meshes?.[n.mesh]?.primitives ?? []) {
      if ((p.mode ?? 4) !== 4 || p.attributes?.POSITION === undefined) continue;
      const pos = read(p.attributes.POSITION, 3);
      const index = p.indices === undefined ? null : Uint32Array.from(read(p.indices, 1));
      if (index?.some((i) => i >= pos.length / 3)) throw bad('its geometry is damaged');
      triangles += (index ? index.length : pos.length / 3) / 3;
      if (triangles > limits.triangles) throw bad(`it has more than ${limits.triangles.toLocaleString('en')} triangles`);
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.length; i += 3) {
        v.set(pos[i], pos[i + 1], pos[i + 2]).applyMatrix4(m);
        if (!Number.isFinite(v.x + v.y + v.z)) throw bad('its geometry is damaged');
        pos.set([v.x, v.y, v.z], i);
        box.expandByPoint(v);
      }
      const look = g.materials?.[p.material];
      const f: number[] = look?.pbrMetallicRoughness?.baseColorFactor ?? [0.8, 0.8, 0.8, 1];
      // Textures are not decoded here; the browser that converted the file noted their average colour
      const avg: number[] = Array.isArray(look?.extras?.average) ? look.extras.average : [1, 1, 1];
      const srgb = new THREE.Color(...([0, 1, 2].map((k) => Math.min(1, Math.max(0, Number(f[k] ?? 1) * Number(avg[k] ?? 1) || 0))) as [number, number, number])).convertLinearToSRGB();
      tris.push({ pos, index, color: [srgb.r * 255, srgb.g * 255, srgb.b * 255], alpha: look?.alphaMode === 'BLEND' ? Math.min(1, Number(f[3] ?? 1)) : 1, glow: 0 });
    }
    for (const child of n.children ?? []) walk(child, m, depth + 1);
  };
  for (const root of g.scenes?.[g.scene ?? 0]?.nodes ?? []) walk(root, new THREE.Matrix4(), 0);
  if (!triangles) throw bad('there is nothing solid in it');
  return { tris, triangles, size: box.getSize(new THREE.Vector3()).toArray() };
}
