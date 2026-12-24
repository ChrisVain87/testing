import { applyChange, estimate, parseDesign } from '../src/build/design';
import { BadFile, readGlb, writeGlb } from '../src/build/glb';
import { LANDSCAPE, SHELF } from '../src/build/models';
import { render } from '../src/build/picture';
import { build, Op } from '../src/build/shapes';
import { instinctBuild, TEMPLATES, PALETTES } from '../src/build/templates';

const shape = (...ops: Op[]) => build({ part: ops });
const size = (...ops: Op[]) => readGlb(writeGlb(shape(...ops).parts)).size.map(Math.round);

describe('modelling language', () => {
  it('makes shapes of the size that was asked for', () => {
    expect(size({ op: 'box', size: [4, 6, 2] })).toEqual([4, 6, 2]);
    expect(size({ op: 'sphere', pos: [0, 5, 0], radius: [2, 3, 1] })).toEqual([4, 6, 2]);
    expect(size({ op: 'cylinder', radius: 2, height: 7 })).toEqual([4, 7, 4]);
  });
  it('mirrors, repeats and turns', () => {
    expect(size({ op: 'mirror', ops: [{ op: 'box', pos: [5, 0, 0], size: [2, 2, 2] }] })[0]).toBe(12);
    expect(size({ op: 'repeat', count: 4, step: [3, 0, 0], ops: [{ op: 'box', size: [1, 1, 1] }] })[0]).toBe(10);
    expect(size({ op: 'ring', count: 4, ops: [{ op: 'box', pos: [0, 0, 5], size: [2, 1, 2] }] })).toEqual([12, 1, 12]);
  });
  it('knows every operation it promises and draws something with it', () => {
    const samples: Op[] = [
      { op: 'lathe', profile: [[1, 0], [2, 3]] }, { op: 'extrude', outline: [[0, 0], [2, 0], [1, 2]], depth: 1 }, { op: 'tube', points: [[0, 0, 0], [0, 4, 2], [3, 5, 2]] },
      { op: 'blob', balls: [[0, 2, 0, 2], [2, 2, 0, 1]] }, { op: 'wall', from: [0, 0], to: [8, 0], height: 4, openings: [{ kind: 'door' }, { at: 6, top: 'arch' }] }, { op: 'torus', radius: 2, thickness: 0.4 },
      { op: 'capsule', radius: 1, height: 4 }, { op: 'stairs', size: [2, 2, 3], steps: 4 }, ...['gable', 'hip', 'barn', 'round', 'pagoda'].map((style) => ({ op: 'roof', size: [6, 4], style })),
      ...['oak', 'pine', 'birch', 'cherry', 'palm', 'cypress', 'autumn', 'bush'].map((kind) => ({ op: 'tree', kind, height: 6 })), { op: 'scatter', size: [9, 9], count: 5, ops: [{ op: 'cone', radius: 1, height: 1 }] },
    ];
    for (const s of samples) expect([s.op, shape(s).triangles > 0, shape(s).notes]).toEqual([s.op, true, []]);
  });
  it('survives nonsense and reports it', () => {
    const r = shape({ op: 'explode' }, { op: 'box', size: ['x', null, {}] as never }, { op: 'tube', points: 'no' as never }, { op: 'lathe' }, null as never, { op: 'box', mat: 'unobtainium' });
    expect(r.notes.join()).toMatch(/explode.*two points.*profile.*unobtainium/s);
  });
  it('stops runaway designs quickly', () => {
    let bomb: Op = { op: 'sphere', radius: 1 };
    for (let i = 0; i < 12; i++) bomb = { op: 'repeat', count: 200, step: [1, 0, 0], ops: [bomb] };
    const balls = Array.from({ length: 80 }, (_, i) => [i % 30, 5, i % 25, 5]);
    const start = Date.now();
    expect(shape(bomb).notes[0]).toMatch(/skipped/);
    expect(build({ a: Array.from({ length: 200 }, (_, i) => ({ op: 'blob', melt: 1 + i / 100, balls })) }).notes[0]).toMatch(/sculpting/);
    expect(Date.now() - start).toBeLessThan(8000);
  });
  it('builds all of its own designs without complaints', () => {
    for (const t of TEMPLATES) {
      const r = build(t.make(PALETTES.warm));
      expect([t.id, r.notes.filter((n) => !n.startsWith('Something sticks out'))]).toEqual([t.id, []]);
      expect(r.triangles).toBeLessThan(250_000);
    }
    expect(build(SHELF).notes).toEqual([]);
    expect(readGlb(LANDSCAPE).triangles).toBeGreaterThan(5000);
  });
  it('picks a design that fits the words', () => {
    expect(instinctBuild('een kasteel met een draakje').title).toBe('The Little Keep');
    expect(instinctBuild('zxcv').known).toBe(false);
  });
});

describe('designs from a model', () => {
  it('keeps the order of parts and changes only what was named', () => {
    const d = parseDesign('Here: {"say":"ok","parts":{"Roof Top":[{"op":"cone"}],"old":null}}');
    const next = applyChange({ base: [], old: [], tower: [] }, d.change);
    expect(Object.keys(next)).toEqual(['base', 'tower', 'roof_top']);
  });
  it('estimates more for more looks', () => {
    const [a, b] = [0, 2].map((r) => estimate('claude-opus-5-6', 5000, r).dollars!);
    expect(b[1]!).toBeGreaterThan(a[1]!);
    expect(estimate('something-else', 5000, 1).dollars).toBeNull();
  });
});

describe('files from outside', () => {
  const pack = (json: object, bin = Buffer.alloc(0)) => {
    const text = Buffer.from(JSON.stringify(json).padEnd(Math.ceil(JSON.stringify(json).length / 4) * 4));
    const b = Buffer.alloc(28 + text.length + bin.length);
    b.writeUInt32LE(0x46546c67, 0); b.writeUInt32LE(2, 4); b.writeUInt32LE(b.length, 8); b.writeUInt32LE(text.length, 12); b.writeUInt32LE(0x4e4f534a, 16);
    text.copy(b, 20); b.writeUInt32LE(bin.length, 20 + text.length); b.writeUInt32LE(0x004e4942, 24 + text.length); bin.copy(b, 28 + text.length);
    return b;
  };
  it('refuses links, loops, lies about size and unknown extensions', () => {
    const one = { buffers: [{ byteLength: 4 }], scenes: [{ nodes: [0] }] };
    for (const bad of [
      Buffer.from('hello'), pack({ buffers: [{ uri: 'http://x/y' }] }), pack({ ...one, images: [{ uri: '//x/y.png' }] }), pack({ ...one, nodes: [{ children: [0] }] }), pack({ ...one, extensionsUsed: ['EVIL_thing'], nodes: [] }), pack({ ...one, nodes: [] }),
      pack({ ...one, nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [{ bufferView: 0, componentType: 5126, count: 1000 }], bufferViews: [{ byteOffset: -40 }] }),
    ]) expect(() => readGlb(bad)).toThrow(BadFile);
  });
});

it('draws a picture', () => {
  const { tris } = readGlb(writeGlb(shape({ op: 'sphere', pos: [0, 4, 0], radius: 4, mat: 'red' }).parts));
  const png = render(tris, 'front', 64);
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect(png.length).toBeGreaterThan(500);
});
