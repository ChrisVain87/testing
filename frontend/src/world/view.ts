import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { socket } from '../net/socket';
import type { CreatureView, PlotInfo } from '../types';
import { ChunkStore, type Chunk } from './chunks';
import { FLORA, INSET, SURFACE, UNIT, groundAt, heightOf, inPlot, meshChunk } from './land';
import { Figure, loadFigures } from './figures';
import { leafy, thin } from './leaves';
import { grassMaterial, motes, sow, tend } from './meadow';
import { Post } from './post';
import { landMaterial, lookOf, surface, waterMaterial } from './materials';
import { PlotView, loader, type PartView } from './plots';
import { Sky } from './sky';
import { CHUNK, SEA, TERRAIN, chunkOf, css, mod } from './terrain';

interface Actor {
  view: CreatureView; x: number; y: number; h: number; seen: number; hop: number; speed: number; heading: number; rest: number; blinkAt: number;
  mesh: THREE.Group; figure: Figure | null; shadow: THREE.Mesh; hidden: boolean; checkAt: number; label: HTMLDivElement; bubble: HTMLDivElement | null; bubbleUntil: number;
}
function makeIsland(): THREE.Group {
  const g = new THREE.Group();
  const look = (color: number, pattern: string) => surface({ color: new THREE.Color(color), rough: 1, metal: 0, pattern, alpha: 1, glow: 0 });
  const rock: [number, number][] = [[0, -34], [3, -31], [7, -22], [13, -15], [21, -8], [27.4, -3], [28.4, -1.2]];
  const lawn: [number, number][] = [[28.4, -1.3], [28.9, -0.7], [28.2, -0.12], [0, -0.06]];
  for (const [profile, m] of [[rock, look(0x9a8577, 'rock')], [lawn, look(0x6d9f4a, 'grass')]] as const) {
    const geo = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 72);
    const p = geo.getAttribute('position');
    // Rough it up below the grass, or it looks turned on a lathe
    for (let i = 0; i < p.count; i++) { const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]; if (y > -1.4) continue; const k = 1 + Math.sin(Math.atan2(z, x) * 5 + y * 0.3) * 0.08 + Math.sin(Math.atan2(z, x) * 11 - y * 0.5) * 0.05; p.setXYZ(i, x * k, y, z * k); }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, m);
    mesh.receiveShadow = true;
    g.add(mesh);
  }
  return g;
}
export interface TileInfo { x: number; y: number; name: string; color: number; invented: boolean; owner?: string; structure?: { type: string; name: string | null } }
export type Tool = 'translate' | 'rotate' | 'scale';
type Piece = { geometry: THREE.BufferGeometry; plain: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; team: boolean };
type Growth = { model: string; m: THREE.Matrix4; c: THREE.Color; team?: THREE.Color };
/** Plants closer than this get all their leaves */
const LUSH = 46;
const TEAM = new THREE.Color(0xff00ff);

const hash = (x: number, y: number, k: number) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(k, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const FOV = 40;
const TAN = Math.tan((FOV * Math.PI) / 360);
const clamp = THREE.MathUtils.clamp;

/** The world in 3D. Mounted once; every screen of the app is laid over it. */
export class WorldView {
  readonly store = new ChunkStore();
  readonly actors = new Map<string, Actor>();
  /** Camera target in tiles; `y` is south, like everywhere else in the game */
  x = 0; y = 0;
  onSelect: (c: CreatureView | null) => void = () => {};
  onTile: (t: TileInfo | null) => void = () => {};
  onPlotTap: (p: PlotInfo) => void = () => {};
  onFollow: (id: string | null) => void = () => {};
  onPart: (name: string | null) => void = () => {};
  onArrange: (part: PartView) => void = () => {};

  private lift = 1; private yaw = 0.7; private pitch = 0.78; private dist = 60;
  private goalYaw = 0.7; private goalPitch = 0.78; private goalDist = 40;
  private vx = 0; private vy = 0;
  private flight: { x0: number; y0: number; l0: number; x1: number; y1: number; l1: number | null; d0: number; d1: number; t: number; dur: number } | null = null;
  private followId: string | null = null;
  private tour = false; private tourUntil = 0;
  private mineId: string | null = null;
  /** Orbiting a creation instead of roaming the map */
  private site: PlotInfo | null = null;
  private spin = false;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 900);
  private readonly sky: Sky;
  private readonly labels = document.createElement('div');
  private readonly landMat = landMaterial();
  private readonly seaMat = waterMaterial();
  private readonly grassMat = grassMaterial();
  private readonly motes = motes();
  private readonly post: Post;
  private readonly lands = new Map<string, { land?: THREE.Mesh; sea?: THREE.Mesh; grass?: THREE.Mesh | null; of: Chunk }>();
  private readonly dirty = new Set<string>();
  private kit: Map<string, Piece[]> | null = null;
  private readonly flora = new Map<string, THREE.InstancedMesh[]>();
  private readonly plants = new Map<string, Growth[]>();
  private floraDirty = true; private floraAt = '';
  readonly plots = new Map<string, PlotView>();
  private readonly plotTags = new Map<string, HTMLDivElement>();
  private readonly card = new THREE.PlaneGeometry(1, 1);
  private readonly blob: THREE.MeshBasicMaterial;
  private readonly gizmo: TransformControls;
  private studio = false;
  private chosen: string | null = null;
  private readonly fence: THREE.LineLoop;
  private readonly bits: { p: THREE.Vector3; v: THREE.Vector3; life: number; c: THREE.Color }[] = [];
  private readonly bitMesh: THREE.InstancedMesh;

  private readonly pointers = new Map<number, { x: number; y: number }>();
  private button = 0; private moved = 0; private lastMoveAt = 0;
  private readonly keys = new Set<string>();
  private readonly abort = new AbortController();
  private w = 1; private h = 1;
  private last = performance.now(); private asked = 0; private raf = 0;
  private quality = 1; private pace = 16; private judged = performance.now() + 5000;

  constructor(private readonly host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.post = new Post(this.renderer);
    this.labels.className = 'world-labels';
    host.append(this.renderer.domElement, this.labels);
    this.sky = new Sky(this.scene, this.renderer);
    this.scene.add(this.motes);

    const soft = document.createElement('canvas');
    soft.width = soft.height = 64;
    const c = soft.getContext('2d')!;
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(20,16,50,.6)');
    g.addColorStop(0.55, 'rgba(20,16,50,.34)');
    g.addColorStop(1, 'rgba(20,16,50,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    this.blob = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(soft), transparent: true, depthWrite: false, depthTest: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const rim = Array.from({ length: 65 }, (_, i) => { const a = Math.floor(i / 16) % 4, t = (i % 16) / 16; const [x, z] = [[t, 0], [1, t], [1 - t, 1], [0, 1 - t]][a]; return new THREE.Vector3((x - 0.5) * 64 * UNIT, 0.12, (z - 0.5) * 64 * UNIT); });
    this.fence = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(rim), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }));
    this.fence.visible = false;
    // Listens on the same element as we do, and first, so it can claim a drag
    this.gizmo = new TransformControls(this.camera, host);
    this.gizmo.setSize(0.85);
    this.gizmo.addEventListener('mouseUp', () => { const part = this.part; if (part) this.onArrange(part); });
    this.bitMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.15, 1), new THREE.MeshBasicMaterial(), 160);
    this.bitMesh.count = 0;
    this.bitMesh.frustumCulled = false;
    this.scene.add(this.fence, this.bitMesh, this.gizmo.getHelper());

    this.store.onChunk = (ch) => this.touch(ch, true);
    this.store.onTiles = (ch, changed) => {
      this.touch(ch);
      for (const t of changed) if (Math.random() < 0.4) this.burst(ch.cx * CHUNK + (t.i % CHUNK) + 0.5, ch.cy * CHUNK + Math.floor(t.i / CHUNK) + 0.5, 1, this.store.owners.get(t.o ?? '')?.color ?? 0xffffff);
    };
    this.store.onStructure = (ch, s) => { this.touch(ch); this.burst(s.x + 0.5, s.y + 0.5, 22, 0xfff2c4); };
    this.store.onPlot = (ch) => { if (ch.plot) void this.plots.get(ch.plot.id)?.sync(ch.plot); };

    this.loadKitSoon();
    const folk = () => { loadFigures().catch(() => setTimeout(folk, 2500)); };
    folk();
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    this.listen();
    socket.on('creatures', this.onCreatures);
    socket.on('say', this.onSay);
    socket.on('fight', this.onFight);
    this.raf = requestAnimationFrame(this.frame);
  }

  private loadKitSoon() {
    loader.loadAsync('/api/plots/landscape.glb').then(async (g) => {
      const kit = new Map<string, Piece[]>();
      for (const node of g.scene.children) {
        const list: Piece[] = [];
        node.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const look = lookOf(o.material as THREE.MeshStandardMaterial);
          const name = String(node.userData.name ?? node.name), needles = name === 'pine' || name === 'firsnow';
          const team = look.color.equals(TEAM);
          const crown = look.pattern === 'leaf' || (name === 'firsnow' && look.color.r > 0.5);
          if (crown) look.pattern = 'leaf';
          list.push({ geometry: crown ? leafy(o.geometry, name === 'bush' ? 0.2 : 0.33, 620, needles) : o.geometry, plain: o.geometry, material: surface(team ? { ...look, pattern: 'shingle', color: new THREE.Color(0xffffff), rough: 0.75 } : look), team });
        });
        kit.set(String(node.userData.name ?? node.name), list);
      }
      await Promise.all([...kit.values()].flat().map(async (p) => { p.plain = await thin(p.plain, 0.22, 0.05); }));
      this.kit = kit;
      for (const ch of this.store.chunks.values()) this.touch(ch);
    }, () => setTimeout(() => this.loadKitSoon(), 2500));
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    socket.off('creatures', this.onCreatures);
    socket.off('say', this.onSay);
    socket.off('fight', this.onFight);
    this.gizmo.dispose();
    this.abort.abort();
    this.store.destroy();
    for (const p of this.plots.values()) p.dispose();
    this.sky.dispose();
    this.post.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.host.replaceChildren();
  }

  // ── Camera API ────────────────────────────────────────────

  /** Pixels per tile at the centre of the screen, for things that scale with zoom */
  get zoom() { return this.h / (2 * TAN * this.dist); }
  get following() { return this.followId; }

  private launch(x: number, y: number, dist: number, lift: number | null = null) {
    const d = Math.hypot(x - this.x, y - this.y);
    this.goalDist = dist;
    if (d > 700 || reduced()) { this.x = x; this.y = y; this.dist = dist; if (lift !== null) this.lift = lift; this.flight = null; return; }
    this.flight = { x0: this.x, y0: this.y, l0: this.lift, x1: x, y1: y, l1: lift, d0: this.dist, d1: dist, t: 0, dur: Math.min(2.8, 0.8 + d / 130) };
  }
  private release() { this.tour = false; this.flight = null; if (this.followId) { this.followId = null; this.onFollow(null); } }
  /** Show something on a floating island above the clouds, so every contest entry gets the same stage. */
  exhibit(id: string, at = `/contests/entries/${id}`, version = 1, print = false) {
    // Same thing, newer version: update it where it stands
    if (this.stage?.id === id) { if (version) void this.stage.view.sync({ ...this.stage.view.info, version }); return; }
    this.release();
    this.clearStage();
    const [cx, cy] = [chunkOf(this.x), chunkOf(this.y)];
    const ground = SEA + 6.5 * 132;
    const info = { id, cx, cy, ground, version, title: '' } as PlotInfo;
    const v = new PlotView(info, at, print);
    v.onChange = () => { if (this.stage?.view === v) this.launch(this.x, this.y, this.fit() * 1.18, heightOf(ground) + clamp(v.height * UNIT * 0.4, 4, 15)); };
    this.plots.set(id, v);
    this.island ??= makeIsland();
    this.island.position.copy(v.group.position);
    this.scene.add(v.group, this.island);
    this.stage = { id, view: v };
    this.site = info;
    this.studio = this.fence.visible = false;
    this.spin = !reduced();
    this.goalPitch = 0.34;
    // Version 0 is an empty stage, waiting for its first build
    if (version) void v.sync(info);
    // Rise straight up the first time; from one entry to the next the camera stays where it is
    if (this.lift < 60) this.launch(cx * CHUNK + CHUNK / 2, cy * CHUNK + CHUNK / 2, this.fit() * 1.18, heightOf(ground) + 9);
  }
  private stage: { id: string; view: PlotView } | null = null;
  private island: THREE.Group | null = null;
  /** Leave room for a panel on the right */
  aside = false;
  private clearStage() {
    if (!this.stage) return;
    this.stage.view.dispose();
    this.plots.delete(this.stage.id);
    this.island?.removeFromParent();
    this.stage = null;
  }

  private leaveSite() { this.clearStage(); this.choose(null); this.site = null; this.studio = this.spin = this.fence.visible = false; }

  flyTo(x: number, y: number) { this.leaveSite(); this.release(); this.goalPitch = 0.78; this.launch(x, y, 46); }
  follow(id: string, at: { x: number; y: number }) {
    this.leaveSite();
    this.tour = false;
    this.goalPitch = 0.86;
    this.launch(at.x, at.y, this.w < this.h ? 38 : 30);
    this.followId = id;
    this.onFollow(id);
  }
  spectate() { this.leaveSite(); this.followId = null; this.tour = true; this.tourUntil = 0; }
  /** Circle around a creation. In the studio you hold the camera; on a visit it turns slowly by itself. */
  visit(p: PlotInfo, studio = false) {
    this.clearStage();
    this.release();
    this.choose(null);
    this.site = p;
    this.studio = this.fence.visible = studio;
    this.spin = !studio && !reduced();
    this.fence.position.set(p.cx * CHUNK + CHUNK / 2, heightOf(p.ground), p.cy * CHUNK + CHUNK / 2);
    this.goalPitch = 0.36;
    // Creations face +z, so arrive from there; take the short way round
    const front = -0.55;
    this.goalYaw = front + Math.round((this.yaw - front) / (2 * Math.PI)) * 2 * Math.PI;
    const v = this.plots.get(p.id);
    const tall = v?.height ?? 24;
    this.launch(p.cx * CHUNK + CHUNK / 2, p.cy * CHUNK + CHUNK / 2, this.fit(), heightOf(p.ground) + clamp(tall * UNIT * 0.4, 4, 15));
  }
  private fit = () => (this.w / this.h < 0.8 ? 112 : 70);
  setMine(id: string | null) { this.mineId = id; for (const a of this.actors.values()) this.dress(a); }
  zoomBy(f: number) { this.goalDist = clamp(this.goalDist / f, 9, 150); }

  // ── Arranging parts by hand ───────────────────────────────

  private get plotHere() { return this.site ? this.plots.get(this.site.id) ?? null : null; }
  get part(): PartView | null { return this.chosen ? this.plotHere?.parts.get(this.chosen) ?? null : null; }
  choose(name: string | null) {
    this.part?.glow(false);
    this.chosen = name;
    const p = this.part;
    if (p) { p.glow(true); this.gizmo.attach(p.group); } else { this.chosen = null; this.gizmo.detach(); }
    this.onPart(this.chosen);
  }
  setTool(t: Tool) { this.gizmo.setMode(t); this.gizmo.setSpace(t === 'translate' ? 'world' : 'local'); }

  // ── Input ─────────────────────────────────────────────────

  private listen() {
    const { host } = this;
    const on = { signal: this.abort.signal };
    host.addEventListener('contextmenu', (e) => e.preventDefault(), on);
    host.addEventListener('pointerdown', (e) => {
      if (this.gizmo.dragging) { const v = this.plotHere; if (v) v.hold = true; return; }
      host.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) { this.moved = 0; this.button = e.button; } else this.moved = 99;
      this.vx = this.vy = 0;
    }, on);
    host.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const before = [...this.pointers.values()].map((q) => ({ ...q }));
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      this.moved += Math.abs(dx) + Math.abs(dy);
      if (this.moved < 6) return;
      if (this.pointers.size === 1) {
        if (this.site ? this.button !== 2 : this.button === 2 || e.shiftKey) this.turn(dx, dy);
        else this.pan(dx, dy, e.timeStamp);
      } else if (this.pointers.size === 2) {
        const after = [...this.pointers.values()];
        const span = (q: { x: number; y: number }[]) => Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y);
        const angle = (q: { x: number; y: number }[]) => Math.atan2(q[1].y - q[0].y, q[1].x - q[0].x);
        this.zoomBy(span(after) / Math.max(1, span(before)));
        this.dist = this.goalDist;
        let twist = angle(after) - angle(before);
        if (twist > Math.PI) twist -= 2 * Math.PI;
        if (twist < -Math.PI) twist += 2 * Math.PI;
        this.goalYaw = this.yaw += twist;
        if (this.site) this.pan(dx / 2, dy / 2, e.timeStamp);
        else this.goalPitch = clamp(this.goalPitch + dy * 0.002, 0.16, 1.45);
      }
    }, on);
    const up = (e: PointerEvent) => {
      if (!this.pointers.delete(e.pointerId)) return;
      if (e.type === 'pointerup' && this.moved < 6 && !this.pointers.size) this.tap(e.clientX, e.clientY, e.button);
      if (e.timeStamp - this.lastMoveAt > 70) this.vx = this.vy = 0;
    };
    host.addEventListener('pointerup', up, on);
    host.addEventListener('pointercancel', up, on);
    host.addEventListener('dblclick', (e) => { if (!this.site) { const g = this.groundUnder(e.clientX, e.clientY); if (g) this.flyTo(g.x, g.y); } }, on);
    host.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0014)));
      this.flight = null;
    }, { ...on, passive: false });
    const typing = (e: KeyboardEvent) => (e.target as HTMLElement).closest?.('input, textarea, select, [role=dialog]');
    addEventListener('keydown', (e) => {
      if (typing(e) || e.metaKey || e.ctrlKey) return;
      if (e.key === '+' || e.key === '=') this.zoomBy(1.25);
      if (e.key === '-') this.zoomBy(0.8);
      this.keys.add(e.key.toLowerCase());
    }, on);
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()), on);
    addEventListener('blur', () => this.keys.clear(), on);
  }

  private turn(dx: number, dy: number) {
    this.spin = false;
    this.goalYaw -= dx * 0.0058;
    this.goalPitch = clamp(this.goalPitch + dy * 0.005, 0.06, 1.5);
  }
  private pan(dx: number, dy: number, at: number) {
    if (!this.site) this.release();
    this.spin = false;
    this.flight = null;
    const k = (2 * TAN * this.dist) / this.h;
    const [sx, sy] = [dx * k, (dy * k) / Math.max(0.45, Math.sin(this.pitch))];
    const [c, s] = [Math.cos(this.yaw), Math.sin(this.yaw)];
    let mx = -(sx * c) - sy * s;
    let my = sx * s - sy * c;
    if (this.site) {
      // Stay with the creation, but allow looking up and around it
      this.lift = clamp(this.lift + dy * k, 1, heightOf(this.site.ground) + 60);
      mx = -(sx * c); my = sx * s;
      this.x = clamp(this.x + mx, this.site.cx * CHUNK, (this.site.cx + 1) * CHUNK);
      this.y = clamp(this.y + my, this.site.cy * CHUNK, (this.site.cy + 1) * CHUNK);
      return;
    }
    this.x += mx;
    this.y += my;
    const dt = Math.max(8, at - this.lastMoveAt) / 1000;
    this.vx = clamp(mx / dt, -160, 160);
    this.vy = clamp(my / dt, -160, 160);
    this.lastMoveAt = at;
  }

  private rayAt(cx: number, cy: number) {
    const r = this.host.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((cx - r.left) / this.w) * 2 - 1, 1 - ((cy - r.top) / this.h) * 2), this.camera);
    return ray;
  }

  private tap(cx: number, cy: number, button: number) {
    if (button === 1) return;
    if (this.studio) { const plot = this.plotHere; if (plot && !this.gizmo.axis) this.choose(plot.pick(this.rayAt(cx, cy))?.name ?? null); return; }
    const r = this.host.getBoundingClientRect();
    const [px, py] = [cx - r.left, cy - r.top];
    let hit: Actor | null = null;
    let best = Math.max(26, this.zoom * 1.3);
    for (const a of this.actors.values()) {
      const s = this.project(a.x + 0.5, a.h + 1, a.y + 0.5);
      const d = s ? Math.hypot(s.x - px, s.y - py) : Infinity;
      if (d < best) { best = d; hit = a; }
    }
    this.onSelect(hit?.view ?? null);
    if (hit) return this.onTile(null);
    const ray = this.rayAt(cx, cy);
    for (const v of this.plots.values()) if (v.pick(ray)) { this.onTile(null); return this.onPlotTap(v.info); }
    const g = this.groundUnder(cx, cy);
    if (!g) return this.onTile(null);
    const [tx, ty] = [Math.floor(g.x), Math.floor(g.y)];
    const site = this.store.tile(tx, ty)?.chunk.plot;
    if (site && inPlot(mod(tx, CHUNK), mod(ty, CHUNK))) { this.onTile(null); return this.onPlotTap(site); }
    const info = this.store.describe(tx, ty);
    this.onTile(info && { x: tx, y: ty, name: info.name, color: info.color, invented: info.invented, owner: info.owner?.name, structure: info.structure });
  }
  /** March along the line of sight until it dips below the ground. */
  private groundUnder(cx: number, cy: number) {
    const { ray } = this.rayAt(cx, cy);
    const p = new THREE.Vector3();
    for (let t = 1; t < 420; t += Math.max(0.3, t * 0.006)) {
      ray.at(t, p);
      const h = groundAt(this.store, p.x, p.z);
      if (h !== null && p.y <= Math.max(h, SURFACE)) return { x: p.x, y: p.z };
    }
    return null;
  }

  // ── Creatures ─────────────────────────────────────────────

  private onCreatures = (list: CreatureView[]) => {
    const now = performance.now();
    for (const v of list) {
      const a = this.actors.get(v.id);
      if (!a) { this.spawn(v); continue; }
      a.view = v;
      a.seen = now;
      if (Math.hypot(v.x - a.x, v.y - a.y) > 12) { a.x = v.x; a.y = v.y; }
    }
  };
  private spawn(v: CreatureView) {
    const label = document.createElement('div');
    label.className = 'tag';
    this.labels.append(label);
    const mesh = new THREE.Group();
    const shadow = new THREE.Mesh(this.card, this.blob);
    shadow.rotation.x = -Math.PI / 2;
    shadow.renderOrder = 1;
    this.scene.add(mesh, shadow);
    const a: Actor = {
      view: v, x: v.x, y: v.y, h: this.floor(v.x, v.y), seen: performance.now(), hop: Math.random() * 6, speed: 0, heading: Math.random() * 6, rest: 0, blinkAt: 1 + Math.random() * 4,
      mesh, figure: null, shadow, hidden: false, checkAt: 0, label, bubble: null, bubbleUntil: 0,
    };
    this.actors.set(v.id, a);
    this.dress(a);
  }
  private dress(a: Actor) {
    a.label.textContent = a.view.name;
    a.label.classList.toggle('mine', a.view.id === this.mineId);
    a.label.style.setProperty('--c', css(a.view.color));
  }
  private drop(a: Actor) {
    this.scene.remove(a.mesh, a.shadow);
    a.label.remove();
    a.bubble?.remove();
    this.actors.delete(a.view.id);
  }
  private onSay = ({ id, text }: { id: string; text: string }) => {
    const a = this.actors.get(id);
    if (!a) return;
    a.bubble?.remove();
    a.bubble = document.createElement('div');
    a.bubble.className = 'bubble';
    a.bubble.textContent = text;
    this.labels.append(a.bubble);
    a.bubbleUntil = performance.now() + 3200 + text.length * 45;
  };
  private onFight = ({ x, y }: { x: number; y: number }) => {
    for (let i = 0; i < 6; i++) setTimeout(() => this.burst(x + 0.5, y, 12, i % 2 ? 0xffd23f : 0xff6b5e), i * 380);
  };
  private burst(x: number, y: number, n: number, color: number) {
    if (reduced() || Math.hypot(x - this.x, y - this.y) > 90) return;
    const h = this.floor(x - 0.5, y - 0.5);
    for (let i = 0; i < n && this.bits.length < 160; i++) {
      this.bits.push({ p: new THREE.Vector3(x, h + 0.3, y), v: new THREE.Vector3((Math.random() - 0.5) * 5, 3 + Math.random() * 4, (Math.random() - 0.5) * 5), life: 0.9 + Math.random() * 0.4, c: new THREE.Color(color) });
    }
  }
  /** Height a creature stands (or swims) at */
  private floor(x: number, y: number) {
    const h = groundAt(this.store, x + 0.5, y + 0.5) ?? 1;
    return h < -0.3 ? SURFACE - 0.7 : h;
  }

  // ── Landscape ─────────────────────────────────────────────

  private touch(c: Chunk, neighbours = false) {
    this.dirty.add(`${c.cx},${c.cy}`);
    if (neighbours) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (this.lands.has(`${c.cx + dx},${c.cy + dy}`)) this.dirty.add(`${c.cx + dx},${c.cy + dy}`);
  }
  private rebuild(key: string) {
    this.dirty.delete(key);
    const c = this.store.chunks.get(key);
    if (!c || !this.near(c.cx, c.cy)) return;
    const old = this.lands.get(key);
    const g = meshChunk(this.store, c);
    const place = (geo: THREE.BufferGeometry | null, mat: THREE.Material, had?: THREE.Mesh) => {
      had?.geometry.dispose();
      if (!geo) { had?.removeFromParent(); return undefined; }
      const m = had ?? new THREE.Mesh(geo, mat);
      m.geometry = geo;
      m.position.set(c.cx * CHUNK, 0, c.cy * CHUNK);
      m.receiveShadow = mat !== this.seaMat;
      m.castShadow = mat !== this.seaMat;
      if (!had) this.scene.add(m);
      return m;
    };
    old?.grass?.geometry.dispose();
    old?.grass?.removeFromParent();
    const grass = sow(c, g.land, this.grassMat);
    if (grass) this.scene.add(grass);
    this.lands.set(key, { land: place(g.land, this.landMat, old?.land), sea: place(g.sea, this.seaMat, old?.sea), grass, of: c });
    this.plant(key, c);
    if (c.plot && !this.plots.has(c.plot.id)) {
      const v = new PlotView(c.plot);
      v.onChange = () => { if (this.site?.id === v.info.id && this.chosen) this.choose(v.parts.has(this.chosen) ? this.chosen : null); };
      this.plots.set(c.plot.id, v);
      this.scene.add(v.group);
      const tag = document.createElement('div');
      tag.className = 'plot-tag';
      this.labels.append(tag);
      this.plotTags.set(c.plot.id, tag);
    }
    if (c.plot) void this.plots.get(c.plot.id)!.sync(c.plot);
  }

  private plant(key: string, c: Chunk) {
    const out: Growth[] = [];
    const built = new Set(c.structures.flatMap((s) => [-2, -1, 0, 1, 2].flatMap((dy) => [-2, -1, 0, 1, 2].map((dx) => `${s.x + dx},${s.y + dy}`))));
    const spin = new THREE.Quaternion();
    const axis = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < CHUNK * CHUNK; i++) {
      const flora = FLORA[TERRAIN[ChunkStore.typeOf(c, i)].id];
      if (!flora) continue;
      const [mx, my] = [i % CHUNK, Math.floor(i / CHUNK)];
      const [x, y] = [c.cx * CHUNK + mx, c.cy * CHUNK + my];
      if (c.plot && mx >= INSET - 2 && my >= INSET - 2 && mx < CHUNK - INSET + 2 && my < CHUNK - INSET + 2) continue;
      let roll = hash(x, y, 1);
      for (const [model, chance, size] of flora) {
        if (roll >= chance) { roll -= chance; continue; }
        if (built.has(`${x},${y}`) || !this.kit!.has(model)) break;
        const [px, py] = [x + 0.15 + hash(x, y, 2) * 0.7, y + 0.15 + hash(x, y, 3) * 0.7];
        const h = groundAt(this.store, px, py)!;
        if (h < 0.1) break;
        const s = size * (0.75 + hash(x, y, 4) * 0.55);
        const m = new THREE.Matrix4().compose(new THREE.Vector3(px, h - 0.06, py), spin.setFromAxisAngle(axis, hash(x, y, 5) * 6.283), new THREE.Vector3(s, s * (0.9 + hash(x, y, 7) * 0.25), s));
        const biome = c.overrides.get(i)?.b;
        const own = biome ? this.store.biomes.get(biome)?.color : undefined;
        const shade = 0.82 + hash(x, y, 6) * 0.3;
        const color = new THREE.Color(shade, shade, shade * 0.96);
        if (own !== undefined) color.lerp(new THREE.Color(own), 0.4);
        out.push({ model, m, c: color });
        break;
      }
    }
    for (const b of c.structures) {
      const [x, y] = [b.x + 0.5, b.y + 0.5];
      const m = new THREE.Matrix4().makeRotationY((hash(b.x, b.y, 9) - 0.5) * 1.2).setPosition(x, Math.max(SURFACE, groundAt(this.store, x, y) ?? 1) - 0.08, y);
      out.push({ model: this.kit!.has(b.type) ? b.type : 'statue', m, c: new THREE.Color(1, 1, 1), team: new THREE.Color(this.store.owners.get(b.ownerId)?.color ?? 0xff6b5e) });
    }
    this.plants.set(key, out);
    this.floraDirty = true;
  }

  /** One draw call per kind of plant, however many there are. */
  private gatherFlora() {
    this.floraDirty = false;
    this.floraX = this.x;
    this.floraY = this.y;
    const per = new Map<string, Growth[]>();
    for (const list of this.plants.values()) for (const p of list) {
      const away = Math.hypot(p.m.elements[12] - this.x, p.m.elements[14] - this.y);
      // Small things are invisible from afar
      if (away > 85 && (p.model === 'flower' || p.model === 'reeds' || p.model === 'mushroom' || p.model === 'bush' || p.model === 'rock')) continue;
      const key = `${p.model}|${away < LUSH ? 'near' : 'far'}`;
      if (!per.has(key)) per.set(key, []);
      per.get(key)!.push(p);
    }
    for (const [key, meshes] of this.flora) if (!per.has(key)) for (const m of meshes) m.count = 0;
    for (const [key, list] of per) {
      const [name, where] = key.split('|');
      const pieces = this.kit!.get(name)!;
      let meshes = this.flora.get(key);
      if (!meshes || meshes[0].instanceMatrix.count < list.length) {
        for (const m of meshes ?? []) { m.removeFromParent(); m.dispose(); }
        meshes = pieces.map((p) => {
          const m = new THREE.InstancedMesh(where === 'near' ? p.geometry : p.plain, p.material, Math.ceil(list.length * 1.4) + 16);
          m.castShadow = name !== 'flower' && name !== 'reeds';
          m.receiveShadow = true;
          this.scene.add(m);
          return m;
        });
        this.flora.set(key, meshes);
      }
      meshes.forEach((mesh, k) => {
        const team = pieces[k].team;
        list.forEach((p, i) => { mesh.setMatrixAt(i, p.m); mesh.setColorAt(i, team && p.team ? p.team : p.c); });
        mesh.count = list.length;
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.needsUpdate = true;
        mesh.computeBoundingSphere();
      });
    }
  }
  private floraX = 0; private floraY = 0;

  private radius = 2;
  private near = (cx: number, cy: number) => Math.max(Math.abs(cx - chunkOf(this.x)), Math.abs(cy - chunkOf(this.y))) <= this.radius;

  private floraNext = 0;
  private landscape(ms: number) {
    this.radius = this.dist > 95 && this.quality > 0.6 ? 3 : 2;
    const [cx, cy] = [chunkOf(this.x), chunkOf(this.y)];
    const box = { x0: cx - this.radius, y0: cy - this.radius, x1: cx + this.radius, y1: cy + this.radius };
    this.store.look(box);
    const key = `${cx},${cy},${this.radius}`;
    if (key !== this.floraAt) {
      this.floraAt = key;
      this.floraDirty = true;
      for (const [k, l] of this.lands) {
        if (this.near(l.of.cx, l.of.cy)) continue;
        for (const m of [l.land, l.sea, l.grass]) { m?.geometry.dispose(); m?.removeFromParent(); }
        this.lands.delete(k);
        this.plants.delete(k);
        const id = l.of.plot?.id;
        if (id) { this.plots.get(id)?.dispose(); this.plots.delete(id); this.plotTags.get(id)?.remove(); this.plotTags.delete(id); }
      }
      for (const [k, c] of this.store.chunks) if (this.near(c.cx, c.cy) && !this.lands.has(k)) this.dirty.add(k);
    }
    // Nearest first, and only a few milliseconds per frame
    if (this.dirty.size && this.kit) {
      const start = performance.now();
      const order = [...this.dirty].map((k) => { const [a, b] = k.split(',').map(Number); return { k, d: Math.hypot(a - cx, b - cy) }; }).sort((a, b) => a.d - b.d);
      for (const { k } of order) { this.rebuild(k); if (performance.now() - start > Math.max(9, Math.min(60, ms * 0.3))) break; }
    }
    if (Math.hypot(this.x - this.floraX, this.y - this.floraY) > 14) this.floraDirty = true;
    // While land is still coming in, plants follow in batches
    if (this.floraDirty && this.kit && (!this.dirty.size || performance.now() > this.floraNext)) { this.floraNext = performance.now() + 900; this.gatherFlora(); }
    if (performance.now() - this.asked > 8000) { this.asked = performance.now(); socket.volatile.emit('view', box); }
  }

  // ── Frame ─────────────────────────────────────────────────

  private resize() {
    this.w = Math.max(1, this.host.clientWidth);
    this.h = Math.max(1, this.host.clientHeight);
    const ratio = Math.min(devicePixelRatio || 1, 2) * Math.max(this.quality, 0.25);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.w, this.h);
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.post.resize(size.x, size.y, this.quality > 0.5, ratio > 1.4 ? 2 : 4);
    this.camera.aspect = this.w / this.h;
    this.camera.updateProjectionMatrix();
  }
  /** Step down in quality on devices that can't keep up: fewer pixels first, then no shadows. */
  private judge(ms: number, now: number) {
    if (ms > 1000) { this.judged = now + 3000; return; }
    this.pace += (ms - this.pace) * 0.04;
    if (now < this.judged || this.quality <= 0.5) return;
    this.judged = now + 3500;
    if (this.pace < 29) return;
    this.quality -= 0.25;
    if (this.quality <= 0.5) this.sky.sun.castShadow = false;
    this.resize();
  }

  private frame = () => {
    this.raf = requestAnimationFrame(this.frame);
    const now = performance.now();
    const ms = now - this.last;
    this.last = now;
    this.judge(ms, now);
    const dt = Math.min(ms, 250) / 1000;
    this.steer(dt);
    this.landscape(ms);
    for (const p of this.plots.values()) p.update(dt);
    const target = new THREE.Vector3(this.x, this.lift, this.y);
    this.camera.position.set(
      this.x + Math.sin(this.yaw) * Math.cos(this.pitch) * this.dist,
      this.lift + Math.sin(this.pitch) * this.dist,
      this.y + Math.cos(this.yaw) * Math.cos(this.pitch) * this.dist,
    );
    const under = groundAt(this.store, this.camera.position.x, this.camera.position.z);
    this.camera.position.y = Math.max(this.camera.position.y, Math.max(under ?? 0, 0) + 1.2);
    this.camera.lookAt(target);
    // On wide screens the landing text covers the left, so look a little past the subject
    if (this.tour && this.w > 860) this.camera.setViewOffset(this.w, this.h, -this.w * 0.2, 0, this.w, this.h);
    // In the studio, centre the creation in the space beside the panel (or above it on a phone)
    else if (this.studio) this.camera.setViewOffset(this.w, this.h, this.w > 860 ? -183 : 0, this.w > 860 ? 24 : this.h * 0.2, this.w, this.h);
    // On a visit the title card sits below, so lift the picture a little
    else if (this.site) this.camera.setViewOffset(this.w, this.h, this.aside && this.w > 860 ? this.w * 0.2 : 0, this.h * 0.13, this.w, this.h);
    else this.camera.clearViewOffset();
    this.camera.updateMatrixWorld();
    this.sky.update(target, this.dist, now / 1000, this.quality);
    this.post.haze(this.sky.near, this.sky.far, this.stage ? 0 : 1);
    tend(target, this.dist, this.quality);
    for (const l of this.lands.values()) if (l.grass) l.grass.visible = !this.stage && this.quality > 0.5 && this.near(l.of.cx, l.of.cy) && Math.max(Math.abs(l.of.cx - chunkOf(this.x)), Math.abs(l.of.cy - chunkOf(this.y))) < 2;
    this.motes.visible = !this.stage && this.quality > 0.5 && !reduced();
    (this.motes.material as THREE.ShaderMaterial).uniforms.uPx.value = this.h * this.renderer.getPixelRatio() * 1.4;
    this.creatures(dt, now);
    this.particles(dt);
    this.post.render(this.scene, this.camera);
  };

  private steer(dt: number) {
    const now = performance.now();
    if (this.tour && now > this.tourUntil && this.lands.size) {
      this.tourUntil = now + 15_000;
      // Alternate between creations and the creatures walking about
      const sites = [...this.plots.values()].filter((p) => p.info.version > 1);
      const list = [...this.actors.values()];
      const p = sites[Math.floor(Math.random() * sites.length)];
      const a = list[Math.floor(Math.random() * list.length)];
      if (p && (!a || Math.random() < 0.7)) {
        this.followId = null;
        this.goalPitch = 0.4;
        this.launch(p.info.cx * CHUNK + 32, p.info.cy * CHUNK + 32, 74, heightOf(p.info.ground) + 9);
      } else if (a) { this.followId = a.view.id; this.goalPitch = 0.55; this.launch(a.x, a.y, 34); } else this.tourUntil = now + 500;
    }
    if (this.tour || this.spin) this.goalYaw += dt * (this.spin ? 0.11 : 0.06);
    const k = 1 - Math.exp(-dt * 7);
    this.yaw += (this.goalYaw - this.yaw) * (this.pointers.size ? 1 - Math.exp(-dt * 22) : this.flight ? 1 - Math.exp(-dt * 2) : k);
    this.pitch += (this.goalPitch - this.pitch) * (this.pointers.size ? 1 - Math.exp(-dt * 22) : this.flight ? 1 - Math.exp(-dt * 2.4) : k);
    const target = this.followId ? this.actors.get(this.followId) : undefined;
    const groundHere = Math.max(0, groundAt(this.store, this.x, this.y) ?? this.lift);
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.dur);
      if (target) { f.x1 = target.x + 0.5; f.y1 = target.y + 0.5; }
      const e = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2;
      this.x = f.x0 + (f.x1 - f.x0) * e;
      this.y = f.y0 + (f.y1 - f.y0) * e;
      this.lift = f.l0 + ((f.l1 ?? groundHere + 1) - f.l0) * e;
      this.dist = (f.d0 + (f.d1 - f.d0) * e) * (1 + Math.min(0.7, Math.hypot(f.x1 - f.x0, f.y1 - f.y0) / 260) * Math.sin(Math.PI * e));
      if (f.t === 1) this.flight = null;
      return;
    }
    if (target) {
      const s = 1 - Math.exp(-dt * (this.tour ? 1.6 : 3));
      this.x += (target.x + 0.5 - this.x) * s;
      this.y += (target.y + 0.5 - this.y) * s;
      this.lift += (target.h + 1 - this.lift) * s;
    }
    const key = (...n: string[]) => +n.some((c) => this.keys.has(c));
    if (key('q') || key('e')) { this.spin = false; this.goalYaw += (key('q') - key('e')) * dt * 1.6; }
    const ax = key('d', 'arrowright') - key('a', 'arrowleft');
    const ay = key('s', 'arrowdown') - key('w', 'arrowup');
    if ((ax || ay) && !this.site) {
      this.release();
      const v = this.dist * 0.8;
      this.vx = (ax * Math.cos(this.yaw) + ay * Math.sin(this.yaw)) * v;
      this.vy = (-ax * Math.sin(this.yaw) + ay * Math.cos(this.yaw)) * v;
    } else if ((ax || ay) && this.site) { this.spin = false; this.goalYaw += ax * dt * 1.6; this.goalPitch = clamp(this.goalPitch - ay * dt, 0.06, 1.5); }
    if (!this.pointers.size && !this.followId && !this.site) {
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      const drag = Math.exp(-dt * 4.5);
      this.vx *= drag;
      this.vy *= drag;
    }
    if (!this.site && !target && !this.tour) this.lift += (groundHere + 1 - this.lift) * (1 - Math.exp(-dt * 3));
    this.dist += (this.goalDist - this.dist) * k;
  }

  private behindBuilding(x: number, h: number, y: number) {
    const to = new THREE.Vector3(x, h, y);
    return [...this.plots.values()].some((p) => p.hides(this.camera.position, to));
  }

  private readonly v = new THREE.Vector3();
  private project(x: number, y: number, z: number) {
    this.v.set(x, y, z).project(this.camera);
    return this.v.z > 1 ? null : { x: (this.v.x * 0.5 + 0.5) * this.w, y: (0.5 - this.v.y * 0.5) * this.h };
  }

  private creatures(dt: number, now: number) {
    const reach = this.radius * CHUNK + 70;
    const { studio } = this;
    for (const a of this.actors.values()) {
      const { view: v } = a;
      const away = Math.hypot(a.x - this.x, a.y - this.y);
      if (now - a.seen > 20_000 || away > reach) { this.drop(a); continue; }
      const k = 1 - Math.exp(-dt * 6);
      const dx = (v.x - a.x) * k;
      const dy = (v.y - a.y) * k;
      a.x += dx;
      a.y += dy;
      a.h += (this.floor(a.x, a.y) - a.h) * (1 - Math.exp(-dt * 11));
      a.speed += (Math.hypot(dx, dy) / dt - a.speed) * Math.min(1, dt * 8);
      const asleep = v.activity === 'sleeping';
      const walking = a.speed > 0.35;
      a.rest = walking ? 0 : a.rest + dt;
      // Look where it is going, and turn to the camera after a while of standing still
      const wish = walking ? Math.atan2(v.x - a.x, v.y - a.y) : a.rest > 1.2 && !asleep ? this.yaw + 0.35 : a.heading;
      a.heading += Math.atan2(Math.sin(wish - a.heading), Math.cos(wish - a.heading)) * (1 - Math.exp(-dt * 7));
      if (!a.figure) { a.figure = Figure.of(v.preset, v.colorVariant); if (a.figure) a.mesh.add(a.figure.root); }
      a.hop += dt * (walking ? 6 + a.speed * 1.7 : asleep ? 1.2 : 2.4);
      const lift = walking ? Math.abs(Math.sin(a.hop)) * 0.45 : 0;
      const squash = walking ? Math.sin(a.hop * 2) * 0.07 : Math.sin(a.hop) * 0.028;
      a.blinkAt -= dt;
      if (a.blinkAt < -0.13) a.blinkAt = 1.5 + Math.random() * 4;
      const size = 2.3 * Math.max(1, this.dist / 75);
      const tall = size * (1 - squash) * (asleep ? 0.86 : 1);
      a.figure?.blink(asleep || a.blinkAt < 0);
      const unit = size * 0.112;
      a.mesh.visible = !this.stage;
      a.mesh.position.set(a.x + 0.5, a.h + lift, a.y + 0.5);
      a.mesh.scale.set(unit * (1 + squash), unit * (tall / size), unit * (1 + squash));
      a.mesh.rotation.y = a.heading;
      if (a.figure) a.figure.pose.rotation.set(walking ? 0.13 : asleep ? 0.1 : 0, 0, walking ? Math.sin(a.hop) * 0.09 : Math.sin(a.hop * 0.5) * 0.02);
      const swims = a.h < -0.4;
      a.shadow.visible = !swims && !this.stage && !this.sky.sun.castShadow;
      a.shadow.position.set(a.x + 0.5, a.h + 0.07, a.y + 0.5);
      a.shadow.scale.setScalar(size * (0.85 - lift * 0.4));

      const s = this.project(a.x + 0.5, a.h, a.y + 0.5);
      const top = this.project(a.x + 0.5, a.h + tall, a.y + 0.5);
      if (now > a.checkAt) { a.checkAt = now + 220 + Math.random() * 120; a.hidden = this.behindBuilding(a.x + 0.5, a.h + 1.6, a.y + 0.5); }
      const off = !!this.stage || a.hidden || !s || !top || s.x < -120 || s.x > this.w + 120 || s.y < -40 || s.y > this.h + 160;
      a.label.style.display = off || (studio && v.id !== this.mineId) || (away > 75 && v.id !== this.mineId) ? 'none' : '';
      if (s) a.label.style.transform = `translate(${s.x.toFixed(1)}px, ${(s.y + 5).toFixed(1)}px) translateX(-50%)`;
      if (a.bubble) {
        if (now > a.bubbleUntil) { a.bubble.remove(); a.bubble = null; } else {
          a.bubble.style.display = off || away > 60 || studio ? 'none' : '';
          if (top) a.bubble.style.transform = `translate(${top.x.toFixed(1)}px, ${(top.y - 6).toFixed(1)}px) translate(-50%, -100%)`;
        }
      }
    }
    for (const p of this.plots.values()) {
      const tag = this.plotTags.get(p.info.id);
      if (!tag) continue;
      const [cx, cy] = [p.info.cx * CHUNK + 32, p.info.cy * CHUNK + 32];
      const s = this.project(cx, heightOf(p.info.ground) + p.height * UNIT + 3.5, cy);
      const show = s && !this.stage && !this.tour && this.site?.id !== p.info.id && !studio && p.info.version > 1 && Math.hypot(cx - this.x, cy - this.y) < 120;
      tag.style.display = show ? '' : 'none';
      if (!show) continue;
      if (tag.textContent !== p.info.title) tag.textContent = p.info.title;
      tag.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  private particles(dt: number) {
    const m = new THREE.Matrix4();
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i];
      b.life -= dt;
      b.v.y -= 13 * dt;
      b.p.addScaledVector(b.v, dt);
      if (b.life <= 0) this.bits.splice(i, 1);
    }
    this.bits.forEach((b, i) => {
      const s = Math.min(1, b.life * 2.5);
      this.bitMesh.setMatrixAt(i, m.makeScale(s, s, s).setPosition(b.p));
      this.bitMesh.setColorAt(i, b.c);
    });
    this.bitMesh.count = this.bits.length;
    this.bitMesh.instanceMatrix.needsUpdate = true;
    if (this.bitMesh.instanceColor) this.bitMesh.instanceColor.needsUpdate = true;
  }
}
