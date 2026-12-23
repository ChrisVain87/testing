import Phaser from 'phaser';
import { drawCreature } from '../creatures/art';
import { socket } from '../net/socket';
import type { CreatureView } from '../types';
import { ChunkStore, type Chunk } from './chunks';
import { Ground, MAX_VIEW_TILES } from './ground';
import { CELL, FLORA, FOOT, GLOW, STRUCTURE_NAMES, paintAtlas } from './scenery';
import { CHUNK, TERRAIN, chunkOf, css, daylight, mod } from './terrain';

const U = 64; // Phaser units per tile
type Img = Phaser.GameObjects.Image;

interface Prop { x: number; y: number; frame: string; size: number; flip: boolean; tint: number; owner?: number }
interface Actor {
  view: CreatureView; x: number; y: number; seen: number; hop: number; speed: number; facing: number; blinkAt: number;
  shadow: Img; body: Img; label: HTMLDivElement; bubble: HTMLDivElement | null; bubbleUntil: number;
}
export interface TileInfo { x: number; y: number; name: string; color: number; invented: boolean; owner?: string; structure?: { type: string; name: string | null } }

const hash = (x: number, y: number, k: number) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(k, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const multiply = (color: number, rgb: number[]) => {
  const f = (shift: number, i: number) => Math.min(255, ((color >> shift) & 255) * rgb[i]) << shift;
  return f(16, 0) | f(8, 1) | f(0, 2);
};
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The living map: a WebGL ground layer, a transparent Phaser layer for everything that stands
 * on it, and DOM labels on top. It is mounted once and outlives page changes.
 */
export class WorldView {
  readonly store = new ChunkStore();
  readonly actors = new Map<string, Actor>();
  /** Camera centre in tiles and zoom in CSS pixels per tile */
  x = 0; y = 0; zoom = 26;
  onSelect: (c: CreatureView | null) => void = () => {};
  onTile: (t: TileInfo | null) => void = () => {};
  onFollow: (id: string | null) => void = () => {};

  private goalZoom = 26;
  private vx = 0; private vy = 0;
  private flight: { x0: number; y0: number; x1: number; y1: number; z0: number; z1: number; t: number; dur: number } | null = null;
  private followId: string | null = null;
  /** Spectators drift from creature to creature */
  private tour = false; private tourUntil = 0;
  private mineId: string | null = null;

  private readonly ground: Ground;
  private readonly game: Phaser.Game;
  private scene: Phaser.Scene | null = null;
  private readonly labels = document.createElement('div');
  private readonly props = new Map<string, Prop[]>();
  private readonly dirtyProps = new Set<string>();
  private readonly pool: Img[] = [];
  private readonly glows: Img[] = [];
  private windowKey = '';
  private sprouts = new Map<string, number>();
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;
  private flies!: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private moved = 0;
  private lastMoveAt = 0;
  private readonly keys = new Set<string>();
  private readonly abort = new AbortController();
  private dpr = 1; private w = 1; private h = 1;
  private lastBox = '';
  private asked = 0;
  /** Share of full resolution for the ground; drops on devices that can't keep up */
  private quality = 1; private pace = 16; private judged = 0;

  constructor(private readonly host: HTMLElement) {
    this.ground = new Ground(this.store);
    const mount = document.createElement('div');
    mount.className = 'world-sprites';
    this.labels.className = 'world-labels';
    host.append(this.ground.canvas, mount, this.labels);

    this.store.onChunk = (c) => { this.uploadIfVisible(c); this.dirtyProps.add(`${c.cx},${c.cy}`); };
    this.store.onTiles = (c, changed) => {
      this.uploadIfVisible(c);
      this.dirtyProps.add(`${c.cx},${c.cy}`);
      for (const t of changed) {
        const x = c.cx * CHUNK + (t.i % CHUNK);
        const y = c.cy * CHUNK + Math.floor(t.i / CHUNK);
        if (t.t !== null) this.sprouts.set(`${x},${y}`, performance.now());
        if (Math.random() < 0.5) this.burst(x + 0.5, y + 0.5, 2, this.store.owners.get(t.o ?? '')?.color ?? 0xffffff);
      }
    };
    this.store.onStructure = (c, s) => {
      this.dirtyProps.add(`${c.cx},${c.cy}`);
      this.sprouts.set(`${s.x},${s.y}`, performance.now());
      this.burst(s.x + 0.5, s.y + 0.4, 26, 0xfff2c4);
    };

    const setScene = (s: Phaser.Scene) => { this.scene = s; };
    this.game = new Phaser.Game({
      type: Phaser.WEBGL, parent: mount, transparent: true, width: 16, height: 16, audio: { noAudio: true }, banner: false,
      input: { mouse: false, touch: false, keyboard: false }, scale: { mode: Phaser.Scale.NONE },
      render: { antialias: true, premultipliedAlpha: true },
      scene: {
        create: function (this: Phaser.Scene) { setScene(this); },
        update: (_t: number, ms: number) => {
          this.judge();
          this.frame(Math.min(ms, 250) / 1000);
        },
      },
    });
    this.game.events.once('ready', () => this.setup());
    new ResizeObserver(() => this.resize()).observe(host);
    this.listen();
    socket.on('creatures', this.onCreatures);
    socket.on('say', this.onSay);
    socket.on('fight', this.onFight);
  }

  destroy() {
    socket.off('creatures', this.onCreatures);
    socket.off('say', this.onSay);
    socket.off('fight', this.onFight);
    this.abort.abort();
    this.store.destroy();
    this.game.destroy(true);
    this.ground.destroy();
    this.host.replaceChildren();
  }

  // ── Camera API ────────────────────────────────────────────

  flyTo(x: number, y: number, zoom = Math.max(this.goalZoom, 30)) {
    this.release();
    this.launch(x, y, zoom);
  }
  private launch(x: number, y: number, zoom: number) {
    const d = Math.hypot(x - this.x, y - this.y);
    if (d > 700 || reduced()) { this.x = x; this.y = y; this.zoom = this.goalZoom = zoom; this.flight = null; return; }
    this.flight = { x0: this.x, y0: this.y, x1: x, y1: y, z0: this.zoom, z1: zoom, t: 0, dur: Math.min(2.6, 0.7 + d / 130) };
    this.goalZoom = zoom;
  }
  follow(id: string, at: { x: number; y: number }, zoom = Math.max(this.goalZoom, 38)) {
    this.tour = false;
    this.launch(at.x, at.y, zoom);
    this.followId = id;
    this.onFollow(id);
  }
  spectate() {
    this.followId = null;
    this.tour = true;
    this.tourUntil = 0;
    this.goalZoom = 34;
  }
  get following() { return this.followId; }
  setMine(id: string | null) { this.mineId = id; for (const a of this.actors.values()) this.dress(a); }
  zoomBy(f: number) { this.goalZoom = this.limit(this.goalZoom * f); }
  private release() { this.tour = false; this.flight = null; if (this.followId) { this.followId = null; this.onFollow(null); } }
  private limit = (z: number) => Math.min(110, Math.max(this.w / MAX_VIEW_TILES, this.h / MAX_VIEW_TILES, 4, z));

  // ── Input ─────────────────────────────────────────────────

  private listen() {
    const { host } = this;
    const on = { signal: this.abort.signal };
    host.addEventListener('pointerdown', (e) => {
      host.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) this.moved = 0;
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
        this.release();
        this.x -= dx / this.zoom;
        this.y -= dy / this.zoom;
        const dt = Math.max(8, e.timeStamp - this.lastMoveAt) / 1000;
        this.vx = -dx / this.zoom / dt;
        this.vy = -dy / this.zoom / dt;
        this.lastMoveAt = e.timeStamp;
      } else if (this.pointers.size === 2) {
        const after = [...this.pointers.values()];
        const span = (q: { x: number; y: number }[]) => Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y);
        this.zoomAt((after[0].x + after[1].x) / 2, (after[0].y + after[1].y) / 2, this.limit(this.zoom * (span(after) / Math.max(1, span(before)))));
        this.x -= dx / 2 / this.zoom;
        this.y -= dy / 2 / this.zoom;
        if (!this.followId) this.release();
      }
    }, on);
    const up = (e: PointerEvent) => {
      if (!this.pointers.delete(e.pointerId)) return;
      if (e.type === 'pointerup' && this.moved < 6 && !this.pointers.size) this.tap(e.clientX, e.clientY);
      if (e.timeStamp - this.lastMoveAt > 70) this.vx = this.vy = 0;
    };
    host.addEventListener('pointerup', up, on);
    host.addEventListener('pointercancel', up, on);
    host.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.tour = false;
      this.flight = null;
      const z = this.limit(this.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)));
      if (this.followId) this.goalZoom = z;
      else this.zoomAt(e.clientX, e.clientY, z);
    }, { ...on, passive: false });
    const typing = (e: KeyboardEvent) => (e.target as HTMLElement).closest?.('input, textarea, select, button, [role=dialog]');
    addEventListener('keydown', (e) => {
      if (typing(e) || e.metaKey || e.ctrlKey) return;
      if (e.key === '+' || e.key === '=') this.zoomBy(1.25);
      if (e.key === '-') this.zoomBy(0.8);
      this.keys.add(e.key.toLowerCase());
    }, on);
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()), on);
    addEventListener('blur', () => this.keys.clear(), on);
  }

  private zoomAt(cx: number, cy: number, z: number) {
    const r = this.host.getBoundingClientRect();
    const ox = cx - r.left - this.w / 2;
    const oy = cy - r.top - this.h / 2;
    this.x += ox / this.zoom - ox / z;
    this.y += oy / this.zoom - oy / z;
    this.zoom = this.goalZoom = z;
  }

  private tap(cx: number, cy: number) {
    const r = this.host.getBoundingClientRect();
    const x = this.x + (cx - r.left - this.w / 2) / this.zoom;
    const y = this.y + (cy - r.top - this.h / 2) / this.zoom;
    const reach = Math.max(1.3, 24 / this.zoom);
    let hit: Actor | null = null;
    let best = reach;
    for (const a of this.actors.values()) {
      const d = Math.hypot(a.x + 0.5 - x, a.y - 0.4 - y);
      if (d < best) { best = d; hit = a; }
    }
    this.onSelect(hit?.view ?? null);
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    const t = hit ? null : this.store.describe(tx, ty);
    this.onTile(t && { x: tx, y: ty, name: t.name, color: t.color, invented: t.invented, owner: t.owner?.name, structure: t.structure });
  }

  // ── Live creatures ────────────────────────────────────────

  private onCreatures = (list: CreatureView[]) => {
    const now = performance.now();
    for (const v of list) {
      const a = this.actors.get(v.id);
      if (a) {
        a.view = v;
        a.seen = now;
        if (Math.hypot(v.x - a.x, v.y - a.y) > 12) { a.x = v.x; a.y = v.y; }
      } else if (this.scene) this.spawn(v);
    }
  };

  private spawn(v: CreatureView) {
    const s = this.scene!;
    const label = document.createElement('div');
    label.className = 'tag';
    this.labels.append(label);
    const a: Actor = {
      view: v, x: v.x, y: v.y, seen: performance.now(), hop: Math.random() * 6, speed: 0, facing: 1, blinkAt: 1 + Math.random() * 4,
      shadow: s.add.image(0, 0, 'soft').setTint(0x1a1440).setAlpha(0.38),
      body: s.add.image(0, 0, this.skin(v, false)).setOrigin(0.5, 0.93),
      label, bubble: null, bubbleUntil: 0,
    };
    this.actors.set(v.id, a);
    this.dress(a);
  }
  private dress(a: Actor) {
    a.label.textContent = a.view.name;
    a.label.classList.toggle('mine', a.view.id === this.mineId);
    a.label.classList.toggle('wild', a.view.isWild);
    a.label.style.setProperty('--c', css(a.view.color));
  }
  private drop(a: Actor) {
    a.shadow.destroy();
    a.body.destroy();
    a.label.remove();
    a.bubble?.remove();
    this.actors.delete(a.view.id);
  }

  private skin(v: CreatureView, closed: boolean) {
    const key = `c-${v.preset}-${v.colorVariant}-${closed ? 1 : 0}`;
    const { textures } = this.scene!;
    if (!textures.exists(key)) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 256;
      drawCreature(canvas, v.preset, v.colorVariant, closed);
      textures.addCanvas(key, canvas);
    }
    return key;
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
    for (let i = 0; i < 6; i++) setTimeout(() => this.burst(x + 0.5, y, 14, i % 2 ? 0xffd23f : 0xff6b5e), i * 380);
  };
  private burst(x: number, y: number, count: number, tint: number) {
    if (!this.sparks || this.zoom < 9 || reduced()) return;
    this.sparks.setParticleTint(tint);
    this.sparks.emitParticleAt(x * U, y * U, count);
  }

  // ── Setup and layout ──────────────────────────────────────

  private setup() {
    const s = this.scene!;
    // Phaser's additive blend scales by destination alpha, which draws boxes on a transparent canvas
    const { gl, blendModes } = this.game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
    blendModes[Phaser.BlendModes.ADD].func = [gl.ONE, gl.ONE];
    const { canvas, frames } = paintAtlas();
    const atlas = s.textures.addCanvas('atlas', canvas)!;
    for (const [name, [x, y]] of Object.entries(frames)) atlas.add(name, 0, x, y, CELL, CELL);
    const soft = document.createElement('canvas');
    soft.width = soft.height = 64;
    const c = soft.getContext('2d')!;
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, '#fff'); g.addColorStop(0.45, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    s.textures.addCanvas('soft', soft);
    this.sparks = s.add.particles(0, 0, 'soft', {
      emitting: false, lifespan: 750, speed: { min: 20, max: 130 }, angle: { min: 200, max: 340 }, gravityY: 170,
      scale: { start: 0.34, end: 0 }, alpha: { start: 1, end: 0.2 },
    }).setDepth(1e9);
    this.flies = s.add.particles(0, 0, 'soft', {
      emitting: false, lifespan: 5200, speed: { min: 6, max: 22 }, angle: { min: 0, max: 360 }, blendMode: 'ADD', tint: 0xd8ff7a,
      scale: { start: 0.22, end: 0.1 }, alpha: { onEmit: () => 0, onUpdate: (_p: unknown, _k: string, t: number) => Math.sin(t * Math.PI) * (0.55 + 0.45 * Math.sin(t * 26)) },
    }).setDepth(1e9);
    this.resize();
  }

  private resize() {
    this.w = Math.max(1, this.host.clientWidth);
    this.h = Math.max(1, this.host.clientHeight);
    this.dpr = Math.min(devicePixelRatio || 1, 2);
    this.ground.canvas.width = Math.round(this.w * this.dpr * this.quality);
    this.ground.canvas.height = Math.round(this.h * this.dpr * this.quality);
    if (this.scene) {
      this.game.scale.resize(Math.round(this.w * this.dpr), Math.round(this.h * this.dpr));
      this.game.canvas.style.width = this.game.canvas.style.height = '100%';
    }
    this.goalZoom = this.limit(this.goalZoom);
    this.zoom = this.limit(this.zoom);
    this.windowKey = '';
  }

  private lastTick = 0;
  private judge() {
    const now = performance.now();
    const ms = now - this.lastTick;
    this.lastTick = now;
    if (ms > 1000) { this.judged = now + 3000; return; } // tab was in the background
    this.pace += (ms - this.pace) * 0.04;
    if (now < this.judged || this.quality <= 0.5) return;
    this.judged = now + 3000;
    if (this.pace > 27) { this.quality -= 0.25; this.resize(); }
  }

  // ── Frame ─────────────────────────────────────────────────

  private frame(dt: number) {
    if (!this.sparks) return;
    this.steer(dt);
    const halfW = this.w / 2 / this.zoom;
    const halfH = this.h / 2 / this.zoom;
    // Never less than the minimap shows
    const bw = Math.max(halfW + 4, 122);
    const bh = Math.max(halfH + 6, 122);
    const box = { x0: chunkOf(this.x - bw), y0: chunkOf(this.y - bh), x1: chunkOf(this.x + bw), y1: chunkOf(this.y + bh) };
    this.store.look(box);
    const key = `${box.x0},${box.y0},${box.x1},${box.y1}`;
    if (key !== this.lastBox) { this.lastBox = key; this.ground.sync(box.x0, box.y0, box.x1, box.y1); }

    const light = daylight();
    this.ground.draw(this.x, this.y, this.zoom * this.dpr * this.quality, light);
    const cam = this.scene!.cameras.main;
    cam.setZoom((this.zoom * this.dpr) / U);
    cam.centerOn(this.x * U, this.y * U);
    this.scenery(halfW, halfH, light);
    this.animate(dt, halfW, halfH, light);
    if (light.night > 0.4 && this.zoom > 14 && Math.random() < dt * 9 && !reduced()) {
      this.flies.emitParticleAt((this.x + (Math.random() * 2 - 1) * halfW) * U, (this.y + (Math.random() * 2 - 1) * halfH) * U, 1);
    }
    // Rejoin rooms now and then, which also drops creatures that quietly left
    if (performance.now() - this.asked > 8000) {
      this.asked = performance.now();
      socket.volatile.emit('view', box);
    }
  }

  private uploadIfVisible(c: Chunk) {
    const [x0, y0, x1, y1] = this.lastBox.split(',').map(Number);
    if (c.cx >= x0 && c.cx <= x1 && c.cy >= y0 && c.cy <= y1) this.ground.upload(c);
  }

  private steer(dt: number) {
    if (this.tour && performance.now() > this.tourUntil && this.actors.size) {
      const list = [...this.actors.values()];
      const next = list[Math.floor(Math.random() * list.length)];
      this.followId = next.view.id;
      this.launch(next.x, next.y, this.goalZoom);
      this.tourUntil = performance.now() + 16_000;
    }
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.dur);
      const target = this.followId && this.actors.get(this.followId);
      if (target) { f.x1 = target.x + 0.5 - this.shift(); f.y1 = target.y; }
      const e = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2;
      this.x = f.x0 + (f.x1 - f.x0) * e;
      this.y = f.y0 + (f.y1 - f.y0) * e;
      const dip = Math.min(0.55, Math.hypot(f.x1 - f.x0, f.y1 - f.y0) / 260);
      this.zoom = this.limit((f.z0 + (f.z1 - f.z0) * e) * (1 - dip * Math.sin(Math.PI * e)));
      if (f.t === 1) this.flight = null;
      return;
    }
    const target = this.followId && this.actors.get(this.followId);
    if (target) {
      const k = 1 - Math.exp(-dt * (this.tour ? 1.6 : 3));
      this.x += (target.x + 0.5 - this.shift() - this.x) * k;
      this.y += (target.y - this.y) * k;
    }
    const ax = +(this.keys.has('d') || this.keys.has('arrowright')) - +(this.keys.has('a') || this.keys.has('arrowleft'));
    const ay = +(this.keys.has('s') || this.keys.has('arrowdown')) - +(this.keys.has('w') || this.keys.has('arrowup'));
    if (ax || ay) { this.release(); this.vx = (ax * 620) / this.zoom; this.vy = (ay * 620) / this.zoom; }
    if (!this.pointers.size && !this.followId) {
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      const drag = Math.exp(-dt * 4.5);
      this.vx *= drag;
      this.vy *= drag;
    }
    this.zoom += (this.goalZoom - this.zoom) * (1 - Math.exp(-dt * 7));
  }

  /** On the landing page the text sits on the left (or below), so frame the action beside it. */
  private shift = () => (this.tour && this.w > 860 ? (this.w * 0.22) / this.zoom : 0);

  private plant(c: Chunk): Prop[] {
    const out: Prop[] = [];
    const built = new Set<string>();
    for (const s of c.structures) {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) built.add(`${s.x + dx},${s.y + dy}`);
      out.push({
        x: s.x + 0.5, y: s.y + 0.95, frame: STRUCTURE_NAMES.has(s.type) ? s.type : 'statue', size: s.type === 'tower' || s.type === 'portal' ? 3.6 : 3,
        flip: false, tint: 0xffffff, owner: this.store.owners.get(s.ownerId)?.color ?? 0xffffff,
      });
    }
    for (let i = 0; i < CHUNK * CHUNK; i++) {
      const flora = FLORA[TERRAIN[ChunkStore.typeOf(c, i)].id];
      if (!flora) continue;
      const x = c.cx * CHUNK + (i % CHUNK);
      const y = c.cy * CHUNK + Math.floor(i / CHUNK);
      let roll = hash(x, y, 1);
      for (const [frame, chance, size] of flora) {
        if (roll >= chance) { roll -= chance; continue; }
        if (built.has(`${x},${y}`)) break;
        const biome = c.overrides.get(i)?.b;
        const own = biome && this.store.biomes.get(biome)?.color;
        out.push({
          x: x + 0.2 + hash(x, y, 2) * 0.6, y: y + 0.4 + hash(x, y, 3) * 0.5, frame, size: size * (0.8 + hash(x, y, 4) * 0.45),
          flip: hash(x, y, 5) > 0.5,
          // Plants in an invented biome pick up a hint of its colour
          tint: own ? multiply(0xffffff, [16, 8, 0].map((k) => 0.62 + (0.38 * ((own >> k) & 255)) / 255)) : 0xffffff,
        });
        break;
      }
    }
    return out;
  }

  private shown: { img: Img; prop: Prop; lit?: Img }[] = [];
  private lastLight = '';
  private scenery(halfW: number, halfH: number, light: { rgb: number[]; night: number }) {
    for (const k of this.dirtyProps) {
      this.dirtyProps.delete(k);
      this.props.delete(k);
      this.windowKey = '';
    }
    const visible = this.zoom > 8;
    const step = 6;
    const key = visible ? `${Math.floor(this.x / step)},${Math.floor(this.y / step)},${Math.ceil(halfW / step)},${Math.ceil(halfH / step)}` : 'none';
    const lightKey = light.rgb.map((v) => v.toFixed(2)).join();
    const s = this.scene!;
    if (key !== this.windowKey) {
      this.windowKey = key;
      this.lastLight = '';
      const x0 = this.x - halfW - step - 2;
      const x1 = this.x + halfW + step + 2;
      const y0 = this.y - halfH - step;
      const y1 = this.y + halfH + step + 4;
      let n = 0;
      let g = 0;
      this.shown = [];
      const take = (frame: string) => {
        const img = this.pool[n] ?? (this.pool[n] = s.add.image(0, 0, 'atlas').setOrigin(0.5, FOOT / CELL));
        n++;
        return img.setTexture('atlas', frame).setVisible(true);
      };
      if (visible) {
        for (let cy = chunkOf(y0); cy <= chunkOf(y1); cy++) for (let cx = chunkOf(x0); cx <= chunkOf(x1); cx++) {
          const ck = `${cx},${cy}`;
          const c = this.store.chunks.get(ck);
          if (!c) continue;
          let list = this.props.get(ck);
          if (!list) { list = this.plant(c); this.props.set(ck, list); }
          for (const p of list) {
            if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
            // Small stuff is invisible from high up, so don't pay for it
            if (this.zoom < 16 && p.size < 1.4 && p.owner === undefined) continue;
            const scale = (p.size * U) / CELL * 1.15;
            const place = (img: Img, lift: number) => img.setPosition(p.x * U, p.y * U).setScale(scale).setFlipX(p.flip).setDepth(p.y + lift);
            const img = place(take(p.frame), 0);
            const glow = GLOW[p.frame];
            let lit: Img | undefined;
            if (glow) {
              lit = this.glows[g] ?? (this.glows[g] = s.add.image(0, 0, 'soft').setBlendMode('ADD'));
              g++;
              lit.setVisible(true).setTint(glow).setPosition(p.x * U, (p.y - p.size * 0.35) * U).setScale(p.size * 2.1).setDepth(p.y + 0.02);
            }
            this.shown.push({ img, prop: p, lit });
            if (p.owner !== undefined) this.shown.push({ img: place(take(`${p.frame}+`), 0.01), prop: { ...p, tint: p.owner } });
          }
        }
      }
      for (let i = n; i < this.pool.length; i++) this.pool[i].setVisible(false);
      for (let i = g; i < this.glows.length; i++) this.glows[i].setVisible(false);
      // Drop plant lists of places far away
      if (this.props.size > 120) for (const k of this.props.keys()) {
        const [cx, cy] = k.split(',').map(Number);
        if (Math.hypot(cx - chunkOf(this.x), cy - chunkOf(this.y)) > 9) this.props.delete(k);
      }
    }
    if (lightKey !== this.lastLight) {
      this.lastLight = lightKey;
      for (const { img, prop, lit } of this.shown) {
        img.setTint(multiply(prop.tint, light.rgb));
        lit?.setAlpha(0.08 + light.night * 0.6);
      }
    }
    // Things that just appeared pop out of the ground
    if (this.sprouts.size) {
      const now = performance.now();
      for (const { img, prop } of this.shown) {
        const born = this.sprouts.get(`${Math.floor(prop.x)},${Math.floor(prop.y)}`);
        if (born === undefined) continue;
        const t = Math.min(1, (now - born) / 600);
        const pop = t === 1 ? 1 : 1 - Math.cos(t * 9) * Math.exp(-t * 5);
        img.setScale((prop.size * U * 1.15 / CELL) * pop);
      }
      for (const [k, born] of this.sprouts) if (now - born > 1200) this.sprouts.delete(k);
    }
  }

  private animate(dt: number, halfW: number, halfH: number, light: { rgb: number[]; night: number }) {
    const now = performance.now();
    const tint = multiply(0xffffff, light.rgb.map((v) => Math.min(1, v * 0.85 + 0.15)));
    const scale = Math.max(1, 13 / this.zoom); // creatures stay findable when zoomed out
    for (const a of this.actors.values()) {
      const { view: v } = a;
      const far = Math.abs(a.x - this.x) > halfW + 150 || Math.abs(a.y - this.y) > halfH + 150;
      if (now - a.seen > 20_000 || far) { this.drop(a); continue; }
      const k = 1 - Math.exp(-dt * 6);
      const dx = (v.x - a.x) * k;
      const dy = (v.y - a.y) * k;
      a.x += dx;
      a.y += dy;
      a.speed += (Math.hypot(dx, dy) / dt - a.speed) * Math.min(1, dt * 8);
      if (Math.abs(dx) > 0.004) a.facing = dx < 0 ? -1 : 1;
      const asleep = v.activity === 'sleeping';
      const walking = a.speed > 0.35;
      a.hop += dt * (walking ? 6 + a.speed * 1.7 : asleep ? 1.2 : 2.4);
      const lift = walking ? Math.abs(Math.sin(a.hop)) : 0;
      const squash = walking ? Math.sin(a.hop * 2) * 0.07 : Math.sin(a.hop) * 0.028;
      a.blinkAt -= dt;
      if (a.blinkAt < -0.13) a.blinkAt = 1.5 + Math.random() * 4;
      const size = (2.15 * U * scale) / 256;
      const wet = this.wetAt(a.x, a.y);
      const px = (a.x + 0.5) * U;
      const py = (a.y + 0.62) * U;
      a.body.setTexture(this.skin(v, asleep || a.blinkAt < 0))
        .setPosition(px, py - lift * 0.42 * U * scale + (wet ? 0.35 * U * scale : 0))
        .setScale(size * (1 + squash), size * (1 - squash) * (asleep ? 0.86 : 1))
        .setFlipX(a.facing < 0).setRotation(walking ? Math.sin(a.hop) * 0.07 : 0)
        .setTint(tint).setDepth(a.y + 0.65);
      // Swimmers are cut off at the waterline
      if (wet) a.body.setCrop(0, 0, 256, 192); else a.body.setCrop();
      a.shadow.setPosition(px, py).setScale(((1.5 - lift * 0.35) * U * scale) / 64, (0.55 * U * scale) / 64).setDepth(a.y + 0.6)
        .setTint(wet ? 0xffffff : 0x1a1440).setAlpha(wet ? 0.6 : 0.38);

      const sx = (a.x + 0.5 - this.x) * this.zoom + this.w / 2;
      const sy = (a.y + 0.62 - this.y) * this.zoom + this.h / 2;
      const top = sy - 2.15 * this.zoom * scale;
      const off = sx < -120 || sx > this.w + 120 || sy < -40 || sy > this.h + 160;
      a.label.style.display = off || (this.zoom < 11 && v.id !== this.mineId) ? 'none' : '';
      a.label.style.transform = `translate(${sx.toFixed(1)}px, ${(sy + 3).toFixed(1)}px) translateX(-50%)`;
      if (a.bubble) {
        if (now > a.bubbleUntil) { a.bubble.remove(); a.bubble = null; } else {
          a.bubble.style.display = off || this.zoom < 14 ? 'none' : '';
          a.bubble.style.transform = `translate(${sx.toFixed(1)}px, ${(top - 4).toFixed(1)}px) translate(-50%, -100%)`;
        }
      }
    }
  }

  private wetAt(x: number, y: number) {
    const tx = Math.round(x);
    const ty = Math.round(y);
    const c = this.store.chunks.get(`${chunkOf(tx)},${chunkOf(ty)}`);
    if (!c) return false;
    const i = mod(ty, CHUNK) * CHUNK + mod(tx, CHUNK);
    return ChunkStore.typeOf(c, i) === 0 && !c.structures.some((s) => s.type === 'bridge' && Math.hypot(s.x - tx, s.y - ty) < 1.5);
  }
}
