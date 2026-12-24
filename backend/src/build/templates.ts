import type { Op, Parts } from './shapes';

/** Hand-written designs: what Instinct builds, what wild creatures live in, and worked examples of the language. */
interface Palette { wall: string; accent: string; roof: string; trim: string; leaves: string }
interface Template { id: string; match: RegExp; title: string; make: (p: Palette) => Parts }

export const PALETTES: Record<string, Palette> = {
  warm: { wall: 'plaster', accent: 'dark_wood', roof: 'roof_tile', trim: 'gold', leaves: 'leaves' },
  blue: { wall: 'marble', accent: 'stone', roof: 'roof_tile #3f6db5', trim: 'chrome', leaves: 'leaves #3b8a5a' },
  pink: { wall: 'plaster #fbe3dc', accent: 'wood #b0706a', roof: 'roof_tile #8a5bb0', trim: 'gold', leaves: 'blossom' },
  green: { wall: 'plaster #eef0dc', accent: 'oak', roof: 'roof_tile #4d8a55', trim: 'copper', leaves: 'leaves #93c94f' },
  teal: { wall: 'plaster #f2dfb8', accent: 'clay', roof: 'roof_tile #2b8f8d', trim: 'bronze', leaves: 'leaves' },
  autumn: { wall: 'brick', accent: 'dark_stone', roof: 'slate', trim: 'copper', leaves: 'leaves #e68a35' },
};

const flowers = (count: number, size: number[], avoid: number[][] = [], pos = [0, 0, 0]): Op[] => ['#ffffff', '#f7c93e', '#ef7fa8', '#d8544f'].map((color) => ({
  op: 'scatter', pos, size, count: Math.round(count / 4), avoid, ops: [{ op: 'tube', points: [[0, 0, 0], [0.05, 0.6, 0]], radius: 0.05, sides: 4, mat: 'leaves' }, { op: 'sphere', pos: [0.05, 0.62, 0], radius: [0.2, 0.13, 0.2], mat: `satin ${color}` }],
}));
const lamp = (x: number, z: number, h = 3): Op => ({ op: 'group', pos: [x, 0, z], ops: [{ op: 'lathe', profile: [[0.3, 0], [0.12, 0.35], [0.08, h], [0.2, h + 0.1]], mat: 'iron' }, { op: 'sphere', pos: [0, h + 0.4, 0], radius: 0.36, mat: 'light' }, { op: 'cone', pos: [0, h + 0.62, 0], radius: 0.45, height: 0.4, mat: 'iron' }] });

export const TEMPLATES: Template[] = [
  {
    id: 'castle', match: /castle|kasteel|fort|citadel|palace|paleis|knight|ridder|burcht/i, title: 'The Little Keep',
    make: (p) => ({
      grounds: [
        { op: 'cylinder', radius: 30, radius_top: 30, height: 0.12, mat: 'grass' }, { op: 'torus', pos: [0, 0.02, 0], radius: 26, thickness: 2.4, scale: [1, 0.09, 1], mat: 'water' }, { op: 'cylinder', pos: [0, 0.1, 0], radius: 22, height: 0.25, mat: 'paving' },
        { op: 'extrude', pos: [0, 1.1, 25.5], rot: [0, 90, 0], outline: [[-4.5, -1.2], [-3, -1.2], [-1.5, 0], [1.5, 0], [3, -1.2], [4.5, -1.2], [4.5, 0.3], [0, 0.8], [-4.5, 0.3]], depth: 5, mat: 'stone' },
        ...[[-26, -18], [25, -20], [-29, 9], [29, 6]].map(([x, z], i) => ({ op: 'tree', pos: [x, 0, z], kind: i % 2 ? 'cypress' : 'oak', height: 9 + i, leaves: p.leaves })),
      ],
      walls: [
        ...[[-15, -15, 15, -15], [15, -15, 15, 15], [-15, 15, -15, -15]].map(([a, b, c, d]) => ({ op: 'wall', from: [a, b], to: [c, d], height: 8, thickness: 1.8, mat: 'stone', openings: [6, 12, 18, 24].map((at) => ({ at, width: 0.7, height: 2, sill: 4, top: 'arch', bars: false })) })),
        { op: 'wall', from: [15, 15], to: [-15, 15], height: 8, thickness: 1.8, mat: 'stone', openings: [{ at: 15, kind: 'gate', width: 5, height: 6, top: 'arch', frame: 'dark_stone', frame_width: 0.5 }, { at: 5, width: 0.7, height: 2, sill: 4, top: 'arch', bars: false }, { at: 25, width: 0.7, height: 2, sill: 4, top: 'arch', bars: false }] },
        { op: 'ring', count: 4, ops: [{ op: 'repeat', count: 11, step: [2.4, 0, 0], ops: [{ op: 'box', pos: [-12, 8, 15], size: [1.2, 1.1, 1.8], mat: 'stone' }] }] },
      ],
      towers: [{ op: 'ring', count: 4, ops: [{ op: 'group', pos: [15, 0, 15], ops: [
        { op: 'lathe', profile: [[4.4, 0], [3.7, 1.5], [3.5, 12], [4.3, 13.4], [4.3, 15], [3.9, 15]], mat: 'stone', sides: 28 },
        { op: 'ring', count: 10, ops: [{ op: 'box', pos: [0, 15, 3.9], size: [1.1, 1, 0.8], mat: 'stone' }] },
        { op: 'lathe', pos: [0, 15, 0], smooth: true, profile: [[3.9, 0], [2.4, 3], [1.1, 6.4], [0.02, 10.5]], mat: p.roof, sides: 28 },
        { op: 'sphere', pos: [0, 25.6, 0], radius: 0.35, mat: p.trim }, { op: 'cylinder', pos: [0, 25.6, 0], radius: 0.06, height: 3, mat: p.trim },
        { op: 'extrude', pos: [1.1, 27.6, 0], outline: [[-1.1, -0.7], [1.2, -0.45], [0.6, 0], [1.2, 0.5], [-1.1, 0.7]], depth: 0.06, mat: 'fabric' },
        { op: 'ring', count: 4, start: 45, ops: [{ op: 'sphere', pos: [0, 9, 3.45], radius: [0.42, 0.95, 0.25], mat: 'light' }] },
      ] }] }],
      keep: [
        ...[[-7, 6, 7, 6], [7, 6, 7, -8], [7, -8, -7, -8], [-7, -8, -7, 6]].map(([a, b, c, d], i) => ({ op: 'wall', from: [a, b], to: [c, d], height: 16, thickness: 1, mat: p.wall, openings: [...(i ? [] : [{ at: 7, kind: 'door', width: 3, height: 5, top: 'arch', frame: p.trim, frame_width: 0.35 }]), ...[3, 11].flatMap((at) => [{ at, width: 1.8, height: 3.4, sill: 4, top: 'arch', frame: 'stone' }, { at, width: 1.8, height: 3.4, sill: 10.5, top: 'arch', frame: 'stone' }]), { at: 7, width: 2.6, height: 4, sill: 10, top: 'arch', frame: p.trim, fill: 'light #8fd4ff' }] })),
        { op: 'mirror', ops: [{ op: 'mirror', axis: 'z', at: -1, ops: [{ op: 'box', pos: [7, 0, 6], size: [1.9, 17, 1.9], mat: 'stone' }, { op: 'cone', pos: [7, 17, 6], radius: 1.3, height: 3.4, mat: p.roof }] }] },
        { op: 'box', pos: [0, 15.8, -1], size: [15.6, 0.7, 15.6], mat: 'stone' }, { op: 'roof', pos: [0, 16.5, -1], size: [14, 14], style: 'pagoda', curl: 0, height: 12, overhang: 0.7, mat: p.roof },
        { op: 'cylinder', pos: [0, 28, -1], radius: 0.1, height: 6, mat: p.trim }, { op: 'extrude', pos: [2.1, 32, -1], outline: [[-2, -1.3], [2.4, -0.8], [1.4, 0], [2.4, 0.9], [-2, 1.3]], depth: 0.08, mat: 'fabric #f0b93a' },
      ],
      garden: [...flowers(60, [62, 62], [[0, 0, 28.5]]), lamp(-4, 24), lamp(4, 24)],
    }),
  },
  {
    id: 'lighthouse', match: /light|vuurtoren|beacon|sea|zee|coast|kust|harbou?r|haven/i, title: 'Lamp at the End',
    make: (p) => ({
      sea: [{ op: 'cylinder', radius: 31, height: 0.35, mat: 'water' }],
      island: [
        { op: 'blob', melt: 6, balls: [[0, -8, 0, 11.6], [9, -9, 4, 11.5], [-9, -9.5, 6, 12], [-3, -10, -9, 12.4], [6, -10, 12, 11.6]], mat: 'sand' }, { op: 'blob', melt: 5, balls: [[1, -8.6, -1, 12.7], [8, -8.2, 2, 11.6], [-7, -9, 2, 12]], mat: 'grass' },
        { op: 'scatter', size: [44, 40], round: true, count: 22, avoid: [[0, 0, 15]], ops: [{ op: 'blob', melt: 0.6, balls: [[0, 0.2, 0, 1], [0.9, 0, 0.4, 0.8], [-0.5, 0.2, 0.7, 0.7]], mat: 'rock' }] },
        { op: 'tree', pos: [-13, 1.2, 8], kind: 'palm', height: 9 }, { op: 'tree', pos: [-10, 1.8, 11], kind: 'palm', height: 7, rot: 120 }, { op: 'tree', pos: [-15, 1, 3], kind: 'bush', height: 2.4 },
      ],
      tower: [
        { op: 'cylinder', pos: [4, 2.6, -1], radius: 5.6, radius_top: 5.2, height: 1.6, mat: 'stone' },
        ...Array.from({ length: 7 }, (_, i) => { const r = (y: number) => 4.4 - 1.7 * (y / 21) ** 0.7; return { op: 'cylinder', pos: [4, 4.2 + i * 3, -1], radius: r(i * 3), radius_top: r(i * 3 + 3), height: 3, mat: i % 2 ? 'satin #d23f3a' : 'satin #faf7f0' }; }),
        ...[6, 12, 18].map((y, i) => ({ op: 'group', pos: [4, y + 3.4, -1], rot: i * 70 - 40, ops: [{ op: 'sphere', pos: [0, 0, 4.05 - i * 0.55], radius: [0.55, 0.9, 0.3], mat: 'light' }] })),
        { op: 'group', pos: [4, 4.2, 3], ops: [{ op: 'extrude', outline: [[-1.1, 0], [1.1, 0], [1.1, 2.2], [0.6, 3], [0, 3.3], [-0.6, 3], [-1.1, 2.2]], depth: 1.4, mat: 'dark_wood' }, { op: 'stairs', pos: [0, -1.6, 2.6], rot: 180, size: [2.6, 1.6, 2.2], steps: 5, mat: 'stone' }] },
      ],
      lamp: [
        { op: 'lathe', pos: [4, 25, -1], profile: [[2.6, 0], [4, 0.9], [4, 1.3], [0, 1.3]], mat: 'iron' }, { op: 'torus', pos: [4, 27.3, -1], radius: 3.8, thickness: 0.09, mat: 'iron' }, { op: 'ring', center: [4, 0, -1], count: 16, ops: [{ op: 'cylinder', pos: [4, 26.2, 2.8], radius: 0.06, height: 1.1, mat: 'iron' }] },
        { op: 'cylinder', pos: [4, 26.3, -1], radius: 2.1, height: 3.4, open: true, mat: 'glass' }, { op: 'sphere', pos: [4, 28, -1], radius: [1, 1.3, 1], mat: 'light #fff3c4' },
        { op: 'lathe', pos: [4, 29.7, -1], smooth: true, profile: [[2.7, 0], [2.2, 0.9], [0.8, 1.9], [0.3, 2.4]], mat: 'copper #3f9a8c' }, { op: 'sphere', pos: [4, 32.3, -1], radius: 0.4, mat: p.trim }, { op: 'cylinder', pos: [4, 32.3, -1], radius: 0.05, height: 2.4, mat: 'iron' },
      ],
      cottage: [{ op: 'group', pos: [-6, 2.5, 0], rot: 14, ops: [
        ...[[-3.5, 2.5, 3.5, 2.5], [3.5, 2.5, 3.5, -2.5], [3.5, -2.5, -3.5, -2.5], [-3.5, -2.5, -3.5, 2.5]].map(([a, b, c, d], i) => ({ op: 'wall', from: [a, b], to: [c, d], height: 3.6, thickness: 0.4, mat: p.wall, openings: i === 0 ? [{ at: 3.5, kind: 'door', width: 1.3, height: 2.5, top: 'arch' }, { at: 1.4, width: 1.1, height: 1.2, sill: 1.2 }, { at: 5.6, width: 1.1, height: 1.2, sill: 1.2 }] : [{ width: 1.2, height: 1.2, sill: 1.2 }] })),
        { op: 'roof', pos: [0, 3.6, 0], size: [7, 5], height: 3, mat: p.roof, gable: p.wall }, { op: 'box', pos: [2.2, 4, -1], size: [0.9, 3.6, 0.9], mat: 'brick' },
      ] }],
      jetty: [{ op: 'repeat', count: 14, step: [0, 0, 1], ops: [{ op: 'box', pos: [-2, 1.3, 14.5], size: [2.8, 0.16, 0.86], mat: 'wood' }] }, { op: 'mirror', at: -2, ops: [{ op: 'repeat', count: 4, step: [0, 0, 4.2], ops: [{ op: 'cylinder', pos: [-0.5, -0.5, 15], radius: 0.2, height: 3, mat: 'bark' }] }, { op: 'sphere', pos: [-0.5, 2.8, 27.6], radius: 0.3, mat: 'light' }] },
        { op: 'group', pos: [3.4, 0.5, 22], rot: 12, ops: [{ op: 'tube', points: [[0, 0.4, -2.6, 0.05, 0.1], [0, 0.15, -1.6, 0.75, 0.45], [0, 0.1, 0.6, 0.95, 0.5], [0, 0.3, 2.2, 0.6, 0.45]], mat: 'satin #2f7fb8' }, { op: 'cylinder', pos: [0, 0.4, -0.2], radius: 0.07, height: 5, mat: 'oak' }, { op: 'extrude', pos: [0, 1.2, 0.05], rot: [0, 90, 0], outline: [[0, 0], [-2, 0.2], [0, 4.2]], depth: 0.05, mat: 'fabric #fbf6ea' }] }],
    }),
  },
  {
    id: 'pagoda', match: /pagod|temple|tempel|japan|chin|asia|azi|zen|shrine|dojo/i, title: 'Quiet Bell Pagoda',
    make: () => ({
      garden: [
        { op: 'cylinder', radius: 31, height: 0.15, mat: 'grass' }, { op: 'extrude', flat: true, smooth: true, pos: [-17, 0.1, 9], outline: [[-7, -3], [-2, -6], [5, -4], [7, 2], [2, 7], [-5, 6]], depth: 0.14, mat: 'water' },
        { op: 'repeat', count: 9, step: [0, 0, 2.1], ops: [{ op: 'cylinder', pos: [0, 0.14, 12], radius: 1.1, height: 0.12, sides: 9, mat: 'stone' }] },
        { op: 'tree', pos: [18, 0, 12], kind: 'cherry', height: 11 }, { op: 'tree', pos: [-20, 0, -12], kind: 'cherry', height: 13 }, { op: 'tree', pos: [20, 0, -14], kind: 'cherry', height: 9 }, { op: 'tree', pos: [-26, 0, 19], kind: 'cherry', height: 8 }, { op: 'tree', pos: [11, 0, 22], kind: 'pine', height: 7 },
        { op: 'scatter', pos: [-17, 0, 9], size: [19, 18], count: 16, avoid: [[-17, 9, 6.6]], ops: [{ op: 'blob', melt: 0.5, balls: [[0, 0.1, 0, 0.8], [0.7, 0, 0.2, 0.6]], mat: 'rock' }] },
        { op: 'extrude', pos: [-17, 0.3, 9], outline: [[-8, 0], [-5, 1.6], [0, 2.5], [5, 1.6], [8, 0], [8, 0.4], [5, 2], [0, 2.9], [-5, 2], [-8, 0.4]], depth: 2.4, mat: 'wood #c23b34' },
        { op: 'mirror', axis: 'z', at: 9, ops: [{ op: 'tube', points: [[-25, 1.7, 10.1], [-22, 3.2, 10.1], [-17, 4.1, 10.1], [-12, 3.2, 10.1], [-9, 1.7, 10.1]], radius: 0.14, mat: 'wood #c23b34' }] },
        { op: 'mirror', ops: [{ op: 'group', pos: [5, 0.1, 15], ops: [{ op: 'lathe', profile: [[0.8, 0], [0.5, 0.4], [0.35, 1.6], [0.9, 1.9], [0.7, 2]], mat: 'stone', sides: 6 }, { op: 'box', pos: [0, 2, 0], size: [0.9, 0.8, 0.9], mat: 'light' }, { op: 'roof', pos: [0, 2.8, 0], size: [1, 1], style: 'pagoda', overhang: 0.5, height: 0.8, curl: 0.25, thickness: 0.12, mat: 'stone' }] }] },
      ],
      gate: [{ op: 'mirror', ops: [{ op: 'cylinder', pos: [3.6, 0, 27], radius: 0.5, radius_top: 0.42, height: 8, mat: 'satin #cf3d33' }] }, { op: 'box', pos: [0, 6, 27], size: [9.4, 0.6, 0.5], mat: 'satin #cf3d33' }, { op: 'tube', points: [[-6.2, 8.9, 27, 0.5, 0.35], [-3, 8.3, 27, 0.5, 0.35], [3, 8.3, 27, 0.5, 0.35], [6.2, 8.9, 27, 0.5, 0.35]], sides: 4, mat: 'slate #2f3345' }],
      base: [{ op: 'box', pos: [0, 0.1, -2], size: [21, 1.4, 21], bevel: 0.2, mat: 'stone' }, { op: 'stairs', pos: [0, 0.1, 10], rot: 180, size: [6, 1.4, 3], steps: 5, mat: 'marble' }],
      floors: [0, 1, 2, 3, 4].map((i) => { const s = 14 - i * 2, y = 1.5 + i * 5.4; return { op: 'group', pos: [0, y, -2], ops: [
        { op: 'ring', count: 4, ops: [{ op: 'wall', from: [-s / 2, s / 2], to: [s / 2, s / 2], height: 3.8, thickness: 0.3, mat: 'plaster', openings: [{ at: s / 2, kind: i ? 'window' : 'door', sill: 0.7, width: 2, height: i ? 2.2 : 3, top: 'round', frame: 'satin #cf3d33', fill: 'light #ffdf9a' }, ...(s > 9 ? [{ at: 2, width: 1.4, height: 1.6, sill: 1.2, frame: 'satin #cf3d33' }, { at: s - 2, width: 1.4, height: 1.6, sill: 1.2, frame: 'satin #cf3d33' }] : [])] }, { op: 'cylinder', pos: [s / 2, 0, s / 2], radius: 0.32, height: 3.9, mat: 'satin #cf3d33' }, { op: 'sphere', pos: [s / 2 + 2, 3.6, s / 2 + 2], radius: [0.34, 0.45, 0.34], mat: 'light #ff9a5c' }] },
        { op: 'roof', pos: [0, 3.9, 0], size: [s, s], style: 'pagoda', overhang: 2.7, height: i === 4 ? 4.4 : 2.7, curl: 1.3, mat: 'roof_tile #2a7f7b' }, ...(i < 4 ? [{ op: 'box', pos: [0, 4.6, 0], size: [s - 1.6, 0.8, s - 1.6], mat: 'satin #cf3d33' }] : []),
      ] }; }),
      spire: [{ op: 'lathe', pos: [0, 31.2, -2], profile: [[0.9, 0], [0.5, 0.5], [0.16, 0.8], [0.7, 1.5], [0.16, 1.9], [0.55, 2.6], [0.14, 3], [0.4, 3.6], [0.1, 4], [0.02, 6.6]], mat: 'gold' }],
    }),
  },
  {
    id: 'treehouse', match: /tree|boom|forest|bos|jungle|elf|elven|nature|natuur/i, title: 'Upstairs in the Oak',
    make: (p) => ({
      ground: [{ op: 'blob', melt: 8, balls: [[0, -25, 0, 26.4], [-12, -26, 8, 26.6], [13, -26, -6, 26.5]], mat: 'grass' }, ...flowers(70, [50, 50], [[0, 0, 7]], [0, 0.9, 0]), { op: 'tree', pos: [-22, 0.3, -15], kind: 'pine', height: 13 }, { op: 'tree', pos: [22, 0.3, -17], kind: 'pine', height: 10 }, { op: 'tree', pos: [21, 0.5, 14], kind: 'bush', height: 3.4 }, { op: 'scatter', pos: [0, 1, 0], size: [46, 46], count: 14, avoid: [[0, 0, 9]], ops: [{ op: 'lathe', smooth: true, profile: [[0.22, 0], [0.16, 0.6], [0.2, 0.9]], mat: 'skin' }, { op: 'sphere', pos: [0, 0.8, 0], radius: [0.75, 0.6, 0.75], half: 'top', mat: 'gloss #d8443c' }] }],
      trunk: [
        { op: 'tube', points: [[0, 0, 0, 4.6], [0.4, 5, 0.3, 3.1], [-0.3, 13, 0, 2.6], [0.2, 23, 0.3, 1.9]], sides: 18, mat: 'bark' }, { op: 'ring', count: 7, ops: [{ op: 'tube', points: [[0, 3.6, 2.2, 1.3], [0.5, 1.5, 4.8, 1], [0.2, 0.7, 8.4, 0.3]], sides: 10, mat: 'bark' }] },
        { op: 'ring', count: 6, start: 20, ops: [{ op: 'tube', points: [[0, 19, 0.6, 1.1], [0.6, 23, 5, 0.7], [0.2, 27, 9, 0.25]], sides: 9, mat: 'bark' }] },
      ],
      crown: [{ op: 'ring', count: 6, start: 20, ops: [{ op: 'tree', pos: [0, 21, 8.6], kind: 'bush', height: 12, leaves: p.leaves }] }, { op: 'tree', pos: [0, 24.5, 0], kind: 'bush', height: 16, leaves: p.leaves }, { op: 'scatter', pos: [0, 19.6, 0], size: [24, 24], round: true, count: 22, avoid: [[0, 0, 4]], ops: [{ op: 'cylinder', pos: [0, 0.6, 0], radius: 0.03, height: 3, mat: 'iron' }, { op: 'sphere', pos: [0, 0.3, 0], radius: 0.32, mat: 'light' }] }],
      house: [
        { op: 'cylinder', pos: [0, 10, 0], radius: 8.6, height: 0.45, mat: 'wood' }, { op: 'ring', count: 8, ops: [{ op: 'tube', points: [[0, 10, 7.4], [0, 6, 2.4]], radius: 0.22, mat: 'bark' }, { op: 'cylinder', pos: [0, 10.4, 8.3], radius: 0.13, height: 1.5, mat: 'bark' }] }, { op: 'torus', pos: [0, 11.8, 0], radius: 8.3, thickness: 0.12, mat: 'bark' },
        { op: 'ring', count: 8, ops: [{ op: 'wall', from: [-2.32, 5.4], to: [2.32, 5.4], y: 10.45, height: 4.4, thickness: 0.35, mat: 'wood #d9ab70', openings: [{ width: 1.5, height: 1.9, sill: 1.4, top: 'round' }] }, { op: 'cylinder', pos: [2.3, 10.4, 5.45], radius: 0.28, height: 4.6, mat: 'bark' }] },
        { op: 'lathe', pos: [0, 14.7, 0], smooth: true, profile: [[7.7, -0.6], [5.4, 1.3], [3.2, 3.7], [2.3, 6]], mat: 'thatch' },
        { op: 'group', pos: [0, 10.45, 5.9], ops: [{ op: 'extrude', outline: [[-1, 0], [1, 0], [1, 2.2], [0, 3.1], [-1, 2.2]], depth: 0.4, mat: 'satin #3f8f8a' }, { op: 'sphere', pos: [0.6, 1.3, 0.25], radius: 0.13, mat: 'gold' }] },
      ],
      steps: [{ op: 'ring', count: 24, arc: 300, start: 40, rise: 0.415, ops: [{ op: 'box', pos: [0, 0.6, 5.4], size: [1.4, 0.2, 3], mat: 'wood' }, { op: 'cylinder', pos: [0, 0.8, 6.7], radius: 0.07, height: 1.2, mat: 'bark' }] }],
      swing: [{ op: 'group', pos: [11.5, 0, 3], ops: [{ op: 'tube', points: [[-0.8, 23, 0], [-0.8, 2.4, 0.6]], radius: 0.06, mat: 'thatch' }, { op: 'tube', points: [[0.8, 23, 0], [0.8, 2.4, 0.6]], radius: 0.06, mat: 'thatch' }, { op: 'box', pos: [0, 2.3, 0.6], size: [2.2, 0.16, 0.8], mat: 'satin #d8443c' }] }],
    }),
  },
  {
    id: 'ship', match: /ship|schip|boat|boot|pirat|piraat|sail|zeil/i, title: 'The Salty Biscuit',
    make: (p) => ({
      sea: [{ op: 'cylinder', radius: 31, height: 0.6, mat: 'water' }, { op: 'scatter', pos: [0, 0.6, 0], size: [56, 56], round: true, count: 26, avoid: [[0, 0, 13]], ops: [{ op: 'torus', radius: 1.3, thickness: 0.09, arc: 140, scale: [1, 0.6, 0.5], mat: 'gloss #ffffff' }] }],
      hull: [
        { op: 'tube', points: [[0, 5.2, -15.6, 2.6, 2.2], [0, 3.6, -13, 4, 3.4], [0, 2.9, -5, 4.9, 3.6], [0, 2.9, 4, 4.7, 3.6], [0, 3.7, 11, 2.7, 3], [0, 5.6, 16, 0.25, 1.4]], sides: 22, mat: 'wood #8a5636' },
        ...[2.6, 4.2].map((y, i) => ({ op: 'mirror', ops: [{ op: 'tube', points: [[4.0 + i * 0.1, y + 1.4, -13], [5 - i * 0.1, y, -5], [4.8 - i * 0.1, y, 4], [2.8, y + 0.9, 11], [0.3, y + 2.6, 15.8]], radius: 0.2, mat: i ? p.trim : 'dark_wood' }] })),
        { op: 'extrude', flat: true, smooth: true, pos: [0, 5.5, 0], outline: [[-4, 13], [-4.7, 5], [-4.5, -4], [-2.4, -11], [0, -14.4], [2.4, -11], [4.5, -4], [4.7, 5], [4, 13]], depth: 0.4, mat: 'wood #e0b87e' },
        { op: 'mirror', ops: [{ op: 'tube', points: [[4.1, 7.4, -13], [4.7, 6.9, -5], [4.5, 6.9, 4], [2.4, 7.3, 11], [0.2, 8.2, 15]], radius: 0.18, mat: 'dark_wood' }, { op: 'repeat', count: 9, step: [0, 0, 2.2], ops: [{ op: 'cylinder', pos: [4.45, 5.7, -11], radius: 0.1, height: 1.3, mat: 'dark_wood' }] }, { op: 'repeat', count: 4, step: [0, 0, 3.4], ops: [{ op: 'group', pos: [4.5, 3.9, -6.5], rot: [0, 0, -90], ops: [{ op: 'lathe', profile: [[0.45, 0], [0.38, 0.8], [0.5, 1.1], [0.3, 1.1]], mat: 'iron' }] }] }] },
      ],
      cabin: [
        { op: 'group', pos: [0, 5.7, -12], ops: [...[[-3.6, 2.6, 3.6, 2.6], [3.6, 2.6, 3.2, -3], [3.2, -3, -3.2, -3], [-3.2, -3, -3.6, 2.6]].map(([a, b, c, d], i) => ({ op: 'wall', from: [a, b], to: [c, d], height: 3.6, thickness: 0.35, mat: 'wood #a2623c', openings: i === 0 ? [{ kind: 'door', width: 1.5, height: 2.7, top: 'arch', frame: p.trim }] : [1, 3, 5].map((at) => ({ at, width: 1.1, height: 1.7, sill: 1, top: 'arch', frame: p.trim })) })), { op: 'box', pos: [0, 3.6, -0.2], size: [8, 0.35, 6.4], bevel: 0.1, mat: 'wood #e0b87e' }] },
        { op: 'group', pos: [0, 9.7, -12.6], ops: [{ op: 'cylinder', radius: 0.16, height: 1.4, mat: 'dark_wood' }, { op: 'torus', pos: [0, 1.5, 0.3], upright: true, radius: 0.8, thickness: 0.09, mat: 'dark_wood' }, { op: 'ring', count: 4, ops: [] }] },
        { op: 'mirror', ops: [{ op: 'sphere', pos: [3.4, 10.7, -15], radius: [0.42, 0.6, 0.42], mat: 'light' }, { op: 'cylinder', pos: [3.4, 9.6, -15], radius: 0.08, height: 0.8, mat: p.trim }] },
      ],
      masts: [[-4.5, 24], [5.5, 20]].map(([z, h]) => ({ op: 'group', pos: [0, 5.5, z], ops: [
        { op: 'cylinder', radius: 0.42, radius_top: 0.2, height: h, mat: 'oak' }, { op: 'lathe', pos: [0, h - 3.6, 0], profile: [[0.5, 0], [1.3, 0.8], [1.4, 1.8], [1.2, 1.8]], mat: 'dark_wood' },
        ...[[h * 0.16, h * 0.38, 6.6], [h * 0.58, h * 0.24, 4.8]].flatMap(([y, s, w]) => [
          { op: 'tube', points: [[-w, y + s, 0.4], [w, y + s, 0.4]], radius: 0.18, mat: 'dark_wood' }, { op: 'tube', points: [[-w * 1.06, y, 0.4], [w * 1.06, y, 0.4]], radius: 0.18, mat: 'dark_wood' },
          ...Array.from({ length: 6 }, (_, i) => ({ op: 'extrude', pos: [-w + (i + 0.5) * (w / 3), y, 0.6], rot: [0, 90, 0], outline: [[0, 0], [-0.8, s * 0.12], [-2.1, s * 0.4], [-2.2, s * 0.6], [-1, s * 0.9], [0, s], [0.12, s], [-0.85, s * 0.9], [-2.02, s * 0.6], [-1.92, s * 0.4], [-0.65, s * 0.12], [0.12, 0]], smooth: false, depth: w / 3 + 0.01, mat: i % 2 ? 'fabric #fdf8ec' : 'fabric #d8453f' })),
        ]),
        { op: 'extrude', pos: [0, h + 0.2, -1.3], rot: [0, 90, 0], outline: [[-0.2, -0.9], [2.6, -0.5], [2.2, 0.1], [2.6, 0.8], [-0.2, 0.9]], depth: 0.06, mat: 'fabric #26262f' },
        { op: 'mirror', ops: [{ op: 'tube', points: [[0.1, h - 4, 0], [4.5, 1.5, -1.6]], radius: 0.05, mat: 'thatch' }, { op: 'tube', points: [[0.1, h - 4, 0], [4.5, 1.5, 1.6]], radius: 0.05, mat: 'thatch' }] },
      ] })),
      bow: [{ op: 'tube', points: [[0, 6.4, 13], [0, 10.4, 21]], radius: 0.28, radius_end: 0.12, mat: 'oak' }, { op: 'tube', points: [[0, 10.3, 20.8], [0, 22, 5.5]], radius: 0.05, mat: 'thatch' }, { op: 'blob', melt: 0.5, balls: [[0, 6.6, 16.4, 0.6], [0, 7.4, 16.9, 0.55], [0, 8.2, 17.2, 0.45]], mat: p.trim }],
    }),
  },
  {
    id: 'windmill', match: /mill|molen|farm|boerderij|dutch|holland|tulip|tulp|field|veld/i, title: 'Tulips and Turning',
    make: () => ({
      ground: [{ op: 'cylinder', radius: 31, height: 0.15, mat: 'grass' }, { op: 'box', pos: [0, 0.02, 7], size: [56, 0.2, 3.4], mat: 'water' }, { op: 'extrude', pos: [6, 0.2, 7], rot: [0, 90, 0], outline: [[-3, 0], [-1.5, 0.9], [1.5, 0.9], [3, 0], [3, 0.25], [1.5, 1.2], [-1.5, 1.2], [-3, 0.25]], depth: 3, mat: 'wood' }, { op: 'tree', pos: [-23, 0, -13], kind: 'birch', height: 11 }, { op: 'tree', pos: [-26, 0, -4], kind: 'oak', height: 9 }, { op: 'tree', pos: [24, 0, -14], kind: 'oak', height: 11 }],
      fields: ['#e0413c', '#f7c93e', '#ef7fa8', '#f28a34', '#8d59c4', '#fdf8f0'].map((color, i) => ({ op: 'group', pos: [-12.5 + i * 5, 0.14, 18], ops: [{ op: 'box', size: [3.6, 0.14, 16], mat: 'dirt' }, { op: 'repeat', count: 4, step: [0.9, 0, 0], ops: [{ op: 'repeat', count: 15, step: [0, 0, 1.05], ops: [{ op: 'cylinder', pos: [-1.35, 0.1, -7.4], radius: 0.05, height: 0.8, sides: 4, mat: 'leaves' }, { op: 'lathe', pos: [-1.35, 0.8, -7.4], profile: [[0.06, 0], [0.24, 0.2], [0.2, 0.55]], sides: 7, mat: `satin ${color}` }] }] }] })),
      mill: [
        { op: 'cylinder', pos: [8, 0.1, -9], radius: 7.6, radius_top: 7.1, height: 6, mat: 'brick', sides: 8 }, { op: 'cylinder', pos: [8, 6, -9], radius: 10, height: 0.35, mat: 'wood', sides: 8 }, { op: 'ring', center: [8, 0, -9], count: 24, ops: [{ op: 'cylinder', pos: [8, 6.3, 0.2], radius: 0.09, height: 1.2, mat: 'satin #ffffff' }] }, { op: 'torus', pos: [8, 7.6, -9], radius: 9.2, thickness: 0.1, mat: 'satin #ffffff' }, { op: 'ring', center: [8, 0, -9], count: 8, start: 22.5, ops: [{ op: 'tube', points: [[8, 6, 0.4], [8, 2.5, -2]], radius: 0.16, mat: 'dark_wood' }] },
        { op: 'lathe', pos: [8, 6.3, -9], sides: 8, profile: [[6.4, 0], [5.4, 4], [4.5, 9], [4, 13.4]], mat: 'thatch #b99a5a' }, { op: 'torus', pos: [8, 19.7, -9], radius: 4, thickness: 0.3, mat: 'satin #ffffff' }, { op: 'sphere', pos: [8, 19.6, -9], radius: [4.2, 4.6, 5], half: 'top', mat: 'thatch #7a5a40' },
        { op: 'ring', center: [8, 0, -9], count: 4, ops: [{ op: 'sphere', pos: [8, 11, -3.9], radius: [0.8, 1, 0.3], mat: 'light' }, { op: 'sphere', pos: [8, 16, -4.6], radius: [0.6, 0.8, 0.3], mat: 'light' }] }, { op: 'group', pos: [8, 0.1, -1.95], ops: [{ op: 'extrude', outline: [[-1.5, 0], [1.5, 0], [1.5, 3], [0, 4.2], [-1.5, 3]], depth: 0.5, mat: 'satin #2f7f5c' }] },
      ],
      sails: [{ op: 'group', pos: [8, 21.4, -3.2], ops: [{ op: 'cylinder', rot: [90, 0, 0], pos: [0, 0, -2.4], radius: 0.5, height: 3.4, mat: 'dark_wood' }, { op: 'sphere', pos: [0, 0, 1.1], radius: 0.7, mat: 'satin #d8443c' }, ...[0, 90, 180, 270].map((a) => ({ op: 'group', rot: [0, 0, a + 24], ops: [{ op: 'box', pos: [0, 0, 0.6], size: [0.36, 14, 0.36], mat: 'wood' }, { op: 'repeat', count: 10, step: [0, 1.15, 0], ops: [{ op: 'box', pos: [1, 2.8, 0.6], size: [2.2, 0.1, 0.12], mat: 'wood' }] }, { op: 'box', pos: [1.95, 2.7, 0.6], size: [0.12, 10.8, 0.12], mat: 'wood' }, { op: 'box', pos: [1.05, 2.8, 0.5], size: [1.7, 10.4, 0.05], mat: 'fabric #fdf8ec' }] }))] }],
      house: [{ op: 'group', pos: [-14, 0.1, -10], rot: 12, ops: [
        ...[[-5.5, 3.6, 5.5, 3.6], [5.5, 3.6, 5.5, -3.6], [5.5, -3.6, -5.5, -3.6], [-5.5, -3.6, -5.5, 3.6]].map(([a, b, c, d], i) => ({ op: 'wall', from: [a, b], to: [c, d], height: 4.2, thickness: 0.45, mat: 'brick', gable: i % 2 ? 4.9 : 0, openings: i === 0 ? [{ at: 5.5, kind: 'door', width: 1.6, height: 3, frame: 'satin #ffffff', fill: 'satin #2f7f5c' }, ...[1.9, 9.1].map((at) => ({ at, width: 1.8, height: 1.7, sill: 1.2, frame: 'satin #ffffff' }))] : i % 2 ? [{ at: 3.6, width: 1.4, height: 1.7, sill: 1.2, frame: 'satin #ffffff' }] : [] })),
        { op: 'roof', pos: [0, 4.2, 0], size: [11, 7.2], height: 5, gable: null, mat: 'roof_tile #d9723a' }, { op: 'box', pos: [3.4, 6, -0.8], size: [1.2, 5, 1.2], mat: 'brick' },
      ] }],
      details: [lamp(3.4, 3.6), lamp(8.6, 3.6), { op: 'scatter', pos: [12, 0.1, 1.5], size: [20, 5], count: 5, ops: [{ op: 'blob', melt: 0.5, balls: [[0, 1.2, 0, 0.8], [0.7, 1.25, 0, 0.75], [1.5, 1.6, 0, 0.45]], mat: 'fur #f7f3ea' }, { op: 'repeat', count: 2, step: [0.9, 0, 0], ops: [{ op: 'mirror', axis: 'z', ops: [{ op: 'cylinder', pos: [-0.1, 0, 0.35], radius: 0.1, height: 0.9, mat: 'matte black' }] }] }, { op: 'sphere', pos: [1.95, 1.6, 0], radius: [0.32, 0.26, 0.24], mat: 'matte black' }] }],
    }),
  },
  {
    id: 'dragon', match: /dragon|draak|monster|beast|creature|animal|dier|statue|beeld|cat|kat|dog|hond/i, title: 'Dragon on a Lunch Break',
    make: () => ({
      hill: [{ op: 'blob', melt: 7, balls: [[0, -9, -2, 14], [-10, -12, 5, 15], [11, -12, -4, 15], [2, -13, 12, 15.4]], mat: 'grass' }, { op: 'scatter', pos: [0, 1.4, 0], size: [44, 40], round: true, count: 20, avoid: [[0, 0, 13]], ops: [{ op: 'blob', melt: 0.8, balls: [[0, 0, 0, 1.3], [1.1, 0.1, 0.5, 1], [-0.7, 0.4, 0.8, 0.8]], mat: 'rock' }] }, ...flowers(40, [44, 44], [[0, 0, 15]], [0, 0.8, 0]), { op: 'tree', pos: [-23, 0, -13], kind: 'pine', height: 11 }, { op: 'tree', pos: [24, 0, -11], kind: 'pine', height: 9 }],
      body: [
        { op: 'blob', melt: 3, balls: [[0, 10, -6, 5], [0, 9.6, -1, 5.2], [0, 11.6, 3.4, 4.1], [4.2, 7.6, -7, 3], [-4.2, 7.6, -7, 3], [3.7, 7.4, 3, 2.1], [-3.7, 7.4, 3, 2.1]], mat: 'scales #2f9e78' },
        { op: 'blob', melt: 2.4, balls: [[0, 8.6, 1.2, 4.3], [0, 10.6, 4.6, 3.3], [0, 8.4, -3, 4.2]], mat: 'satin #f3d88f' },
        { op: 'mirror', ops: [{ op: 'blob', melt: 1.5, balls: [[4.6, 6, 3.6, 1.5], [4.9, 5, 5.2, 1.3], [5, 4.9, 6.8, 1.1], [5.6, 5.6, -6, 2.1], [6, 5.2, -3.6, 1.6], [6.2, 5, -1.8, 1.2]], mat: 'scales #2f9e78' }, { op: 'repeat', count: 3, step: [0.7, 0, 0], ops: [{ op: 'cone', pos: [4.3, 5, 7.4], rot: [75, 0, 0], radius: 0.25, height: 0.9, mat: 'gloss #f8f1dd' }, { op: 'cone', pos: [5.5, 5, -1.2], rot: [75, 0, 0], radius: 0.25, height: 0.9, mat: 'gloss #f8f1dd' }] }] },
      ],
      neck: [{ op: 'tube', points: [[0, 12, 3, 3.6], [0, 17, 6.4, 2.4], [0, 22, 6, 1.9], [0, 25.6, 6.6, 1.8]], sides: 18, mat: 'scales #2f9e78' }, { op: 'tube', points: [[0, 11.5, 5.4, 2.4], [0, 16.6, 8, 1.5], [0, 21.8, 7.3, 1.15], [0, 24.6, 7.8, 0.9]], sides: 14, mat: 'satin #f3d88f' }],
      head: [
        { op: 'blob', melt: 1.6, balls: [[0, 26.6, 7.2, 2.5], [0, 26, 9.6, 1.9], [0, 25.6, 11.8, 1.5], [0.8, 26.2, 12.6, 0.75], [-0.8, 26.2, 12.6, 0.75], [1.3, 28, 7.8, 1.1], [-1.3, 28, 7.8, 1.1]], mat: 'scales #2f9e78' }, { op: 'blob', melt: 1, balls: [[0, 24.3, 9, 1.3], [0, 24, 11, 1.05], [0, 24, 12.2, 0.8]], mat: 'scales #2a8a6a' },
        { op: 'mirror', ops: [{ op: 'sphere', pos: [1.72, 28.2, 8.7], radius: 0.72, mat: 'gloss #ffd54a' }, { op: 'sphere', pos: [1.95, 28.25, 9.22], radius: [0.24, 0.46, 0.24], mat: 'gloss #17141f' }, { op: 'tube', points: [[1.2, 28.6, 6.2, 0.6], [2.2, 31, 4, 0.42], [2.5, 32.6, 1, 0.06]], mat: 'gloss #f3e7c6' }, { op: 'sphere', pos: [0.75, 26.9, 13], radius: 0.18, mat: 'matte black' }, { op: 'tube', points: [[2.2, 27, 6.4, 0.5, 0.2], [4, 27.6, 4.6, 0.7, 0.12], [5, 27.4, 3, 0.05, 0.04]], mat: 'satin #f09a4a' }] },
        { op: 'group', pos: [0, 24.6, 13], ops: [{ op: 'box', pos: [0, -0.2, 0.4], size: [3.6, 0.5, 2.4], bevel: 0.22, mat: 'satin #e8c07a' }, { op: 'box', pos: [0, 0.3, 0.4], size: [3.8, 0.22, 2.6], mat: 'leaves' }, { op: 'box', pos: [0, 0.5, 0.4], size: [3.6, 0.5, 2.4], bevel: 0.22, mat: 'satin #e8c07a' }] },
      ],
      wings: [{ op: 'mirror', ops: [
        { op: 'tube', points: [[2.6, 14, -2, 0.9], [8, 21, -4, 0.6], [12, 26, -6, 0.45], [22, 25, -9, 0.1]], mat: 'scales #2f9e78' }, ...[[[12, 26, -6], [17, 17, -10]], [[12, 26, -6], [11, 13, -10]]].map((pts) => ({ op: 'tube', points: pts, radius: 0.3, radius_end: 0.08, mat: 'scales #2f9e78' })),
        { op: 'extrude', pos: [3, 13, -5.2], rot: [16, 14, 0], outline: [[0, 0], [9, 13.4], [19.5, 12], [16.6, 8.2], [14.2, 4], [11, 4.6], [8.4, 0.3], [4.6, 2.4]], depth: 0.16, mat: 'satin #f09a4a' },
      ] }],
      tail: [{ op: 'tube', points: [[0, 9, -8, 3.7], [2, 6, -14, 2.4], [9, 4.4, -16, 1.7], [15, 3.6, -11, 1.2], [17, 3.2, -4, 0.7], [15.4, 3.4, 1, 0.25]], sides: 16, mat: 'scales #2f9e78' }, { op: 'group', pos: [15.1, 3.4, 1.8], rot: [0, -18, 0], ops: [{ op: 'extrude', flat: true, outline: [[0, 1.4], [1.7, 0], [0, -2.6], [-1.7, 0]], depth: 0.4, bevel: 0.08, mat: 'satin #f09a4a' }] }, ...[[0, 15.2, -6], [0, 15.3, -3.4], [0, 15.8, -0.6], [0, 17.8, 3.3], [0, 21.4, 4.4], [0, 24.6, 4.8], [0.6, 11.4, -11]].map((pos, i) => ({ op: 'cone', pos: [pos[0], pos[1] - 0.8, pos[2]], rot: [-24, 0, 0], radius: 0.8 - (i > 2 ? 0.2 : 0), height: 2.2, sides: 5, scale: [0.5, 1, 1], mat: 'satin #f09a4a' }))],
    }),
  },
  {
    id: 'cottage', match: /house|huis|cottage|cabin|hut|cosy|gezellig|village|dorp|home|garden|tuin/i, title: 'Crooked Chimney Cottage',
    make: (p) => ({
      garden: [
        { op: 'cylinder', radius: 31, height: 0.15, mat: 'grass' }, { op: 'repeat', count: 8, step: [0, 0, 2.2], ops: [{ op: 'cylinder', pos: [0, 0.12, 11], radius: 1.25, height: 0.14, sides: 8, mat: 'stone' }] }, ...flowers(120, [58, 58], [[0, 0, 13], [0, 18, 3], [0, 26, 3], [18, 10, 7]]),
        { op: 'extrude', flat: true, smooth: true, pos: [18, 0.1, 10], outline: [[-5, -2], [0, -5], [5, -2], [4, 4], [-2, 5]], depth: 0.14, mat: 'water' }, { op: 'scatter', pos: [18, 0, 10], size: [14, 14], count: 18, avoid: [[18, 10, 5.2]], ops: [{ op: 'blob', melt: 0.4, balls: [[0, 0.1, 0, 0.6], [0.5, 0, 0.2, 0.45]], mat: 'rock' }] },
        { op: 'tree', pos: [-21, 0, -9], kind: 'oak', height: 14, leaves: p.leaves }, { op: 'tree', pos: [22, 0, -13], kind: 'birch', height: 13 }, { op: 'tree', pos: [-23, 0, 14], kind: 'cherry', height: 9 }, { op: 'tree', pos: [-10.5, 0, 9], kind: 'bush', height: 2.4 }, { op: 'tree', pos: [10.5, 0, 9], kind: 'bush', height: 2.2 }, lamp(-2.6, 26, 2.6), lamp(2.6, 26, 2.6),
      ],
      fence: [{ op: 'mirror', ops: [{ op: 'repeat', count: 14, step: [1.5, 0, 0], ops: [{ op: 'extrude', pos: [4, 0.1, 28], outline: [[-0.3, 0], [0.3, 0], [0.3, 1.5], [0, 1.9], [-0.3, 1.5]], depth: 0.14, mat: 'satin #fffdf6' }] }, { op: 'box', pos: [13.8, 0.6, 27.9], size: [20.4, 0.18, 0.1], mat: 'satin #fffdf6' }, { op: 'box', pos: [13.8, 1.2, 27.9], size: [20.4, 0.18, 0.1], mat: 'satin #fffdf6' }] }],
      house: [
        { op: 'box', pos: [0, 0.1, 0], size: [19.4, 1, 13.4], bevel: 0.15, mat: 'stone' },
        ...[[-9, 6, 9, 6], [9, 6, 9, -6], [9, -6, -9, -6], [-9, -6, -9, 6]].map(([a, b, c, d], i) => ({ op: 'wall', from: [a, b], to: [c, d], y: 1.1, height: 5.6, thickness: 0.6, mat: p.wall, openings: i === 0 ? [3.2, 14.8].map((at) => ({ at, width: 2.8, height: 2.4, sill: 1.6, frame: p.accent })) : (i % 2 ? [3, 9] : [4, 9, 14]).map((at) => ({ at, width: 1.8, height: 2.2, sill: 1.6, frame: p.accent })) })),
        { op: 'mirror', ops: [{ op: 'mirror', axis: 'z', ops: [{ op: 'box', pos: [9, 1.1, 6], size: [0.9, 5.7, 0.9], mat: p.accent }] }, { op: 'tube', points: [[6.6, 1.2, 6.35], [8.6, 3, 6.35]], radius: 0.18, sides: 4, mat: p.accent }, { op: 'group', pos: [5.8, 2.2, 6.7], ops: [{ op: 'box', size: [3.2, 0.5, 0.8], mat: 'wood' }, { op: 'repeat', count: 6, step: [0.5, 0, 0], ops: [{ op: 'sphere', pos: [-1.25, 0.65, 0], radius: 0.3, mat: 'leaves' }, { op: 'sphere', pos: [-1.1, 0.9, 0.15], radius: 0.17, mat: 'satin #ef5f7f' }] }] }] },
        { op: 'roof', pos: [0, 6.7, 0], size: [18, 12], height: 8.4, overhang: 1.2, thickness: 0.45, mat: p.roof, gable: p.wall }, { op: 'mirror', ops: [{ op: 'sphere', pos: [9.05, 10, 0], radius: [0.2, 1.1, 1.1], mat: 'light' }] },
      ],
      porch: [
        { op: 'box', pos: [0, 0.1, 8], size: [6.4, 0.9, 4], bevel: 0.1, mat: 'wood' }, { op: 'stairs', pos: [0, 0.1, 10.9], rot: 180, size: [3.6, 0.9, 1.8], steps: 4, mat: 'wood' }, { op: 'mirror', ops: [{ op: 'lathe', pos: [2.8, 1, 9.6], profile: [[0.3, 0], [0.2, 0.3], [0.17, 3], [0.3, 3.4], [0.3, 3.7]], mat: p.accent }] }, { op: 'roof', pos: [0, 4.7, 8.1], size: [6, 4], axis: 'z', height: 2.6, overhang: 0.5, mat: p.roof, gable: p.accent },
        { op: 'group', pos: [0, 1.1, 6.35], ops: [{ op: 'extrude', outline: [[-1.1, 0], [1.1, 0], [1.1, 2.4], [0.7, 3.2], [0, 3.5], [-0.7, 3.2], [-1.1, 2.4]], depth: 0.3, mat: 'satin #3d8f88' }, { op: 'sphere', pos: [0.7, 1.6, 0.2], radius: 0.14, mat: 'gold' }] }, { op: 'sphere', pos: [0, 4.4, 8.6], radius: 0.36, mat: 'light' },
      ],
      dormers: [{ op: 'mirror', ops: [{ op: 'group', pos: [5, 8.4, 3.4], ops: [{ op: 'wall', from: [-1.5, 1.6], to: [1.5, 1.6], height: 2.4, gable: 1.5, thickness: 0.3, mat: p.wall, openings: [{ width: 1.4, height: 1.6, sill: 0.5, top: 'arch', frame: p.accent }] }, { op: 'box', pos: [0, 0, -0.2], size: [3, 2.4, 3.4], mat: p.wall }, { op: 'roof', pos: [0, 2.4, -0.7], size: [3, 4.8], axis: 'z', height: 1.6, overhang: 0.4, thickness: 0.25, mat: p.roof, gable: p.wall }] }] }],
      chimney: [{ op: 'group', pos: [5.6, 9, -2.6], rot: [3, 0, -4], ops: [{ op: 'box', size: [2, 6.6, 2], mat: 'brick' }] }, { op: 'group', pos: [6, 15.3, -2.4], rot: [-2, 10, 5], ops: [{ op: 'box', size: [1.9, 2.8, 1.9], mat: 'brick' }, { op: 'box', pos: [0, 2.8, 0], size: [2.5, 0.4, 2.5], mat: 'stone' }, { op: 'lathe', pos: [0, 3.2, 0], profile: [[0.5, 0], [0.4, 0.9], [0.55, 1]], mat: 'clay' }] }, { op: 'blob', melt: 1.2, balls: [[6, 21, -2.4, 0.7], [6.9, 22.6, -2.7, 1], [8.4, 24.4, -3, 1.4]], mat: 'gloss #ffffff' }],
    }),
  },
];

const COLOURS: [RegExp, string][] = [[/blue|blauw|white|wit|ice|ijs/i, 'blue'], [/pink|roze|purple|paars|candy/i, 'pink'], [/green|groen|moss|mos/i, 'green'], [/teal|turquoise|sand|zand|desert|woestijn/i, 'teal'], [/autumn|herfst|orange|oranje|brick|baksteen/i, 'autumn'], [/red|rood|warm/i, 'warm']];

/** Rule-based stand-in for a model: picks a design and a palette from the words in the request. */
export function instinctBuild(request: string): { title: string; say: string; parts: Parts; known: boolean } {
  const known = TEMPLATES.find((t) => t.match.test(request));
  const t = known ?? TEMPLATES[Math.floor(Math.random() * TEMPLATES.length)];
  const palette = PALETTES[COLOURS.find(([re]) => re.test(request))?.[1] ?? 'warm'];
  return {
    title: t.title, parts: t.make(palette), known: !!known,
    say: known ? 'I know how to make one of those!' : 'That is beyond my instincts, so I made something I do know. A real AI model can follow your exact wishes.',
  };
}
