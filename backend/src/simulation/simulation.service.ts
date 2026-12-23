import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import type { Creature } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { instinctPlan } from '../llm/instinct';
import { Action, Plan, STRUCTURES } from '../llm/plan';
import { COST, Terrain } from '../world/terrain';
import { WorldService } from '../world/world.service';
import { findPath, Point } from './pathfinder';
import { WILD } from './wild';

/** A script yields either seconds to wait or a path to walk, and resumes when that is over. */
type Script = AsyncGenerator<number | Point[], void, void>;

export interface Body {
  id: string; name: string; preset: string; colorVariant: number; color: number; level: number;
  isWild: boolean; ownerId: string | null; provider: string; prompt: string;
  x: number; y: number; homeX: number; homeY: number;
  health: number; energy: number; food: number; materials: number;
  maxHealth: number; maxEnergy: number; maxFood: number; maxMaterials: number;
  speed: number; experience: number;
  tilesOwned: number; structuresBuilt: number; biomesInvented: number;
  allies: Set<string>;
  plan: Plan | null; cursor: number; improvising: boolean;
  activity: string; recent: string[];
  script: Script | null; path: Point[]; wait: number; stepping: boolean; asleep: boolean;
  moved: boolean; dirty: boolean; planDirty: boolean;
}

const MOVE = 3.2; // tiles per second at speed 1 on grass
const BROADCAST_EVERY = 0.2;
const FLUSH_EVERY = 10;

/** Territory grows with level; the locals stay modest so players have room */
const tileCap = (b: Body) => (b.isWild ? 160 + Math.min(b.level, 6) * 40 : 250 + b.level * 150);
/** A structure needs land around it, otherwise the map silts up */
const structureCap = (b: Body) => 3 + Math.floor(b.tilesOwned / 45);
const WILD_BIOMES = 2;
const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];
const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));

function disc(cx: number, cy: number, radius: number, inner = -1): Point[] {
  const out: Point[] = [];
  for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) {
      const d = Math.hypot(dx, dy);
      if (d <= radius + 0.3 && d > inner + 0.3) out.push({ x: cx + dx, y: cy + dy });
    }
  return out;
}

@Injectable()
export class SimulationService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(SimulationService.name);
  readonly bodies = new Map<string, Body>();
  private timer?: NodeJS.Timeout;
  private last = Date.now();
  private sinceBroadcast = 0;
  private sinceFlush = 0;
  private flushing: Promise<void> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly world: WorldService,
    private readonly events: EventEmitter2,
    private readonly config: ConfigService,
  ) {}

  async onApplicationBootstrap() {
    const rows = await this.prisma.creature.findMany({ include: { allies: true } });
    for (const row of rows) this.add(row, row.allies.map((a) => a.toId));
    await this.populate();
    const hz = this.config.getOrThrow<number>('tickHz');
    this.last = Date.now();
    this.timer = setInterval(() => this.tick(), 1000 / hz);
    this.logger.log(`${this.bodies.size} creatures awake at ${hz} Hz`);
  }

  async onApplicationShutdown() {
    clearInterval(this.timer);
    await this.flushing;
    await this.flush();
  }

  /** Wild creatures keep the world lively before (and after) players arrive. */
  private async populate() {
    const missing = this.config.getOrThrow<number>('wildCreatures') - [...this.bodies.values()].filter((b) => b.isWild).length;
    const taken = new Set([...this.bodies.values()].filter((b) => b.isWild).map((b) => b.name));
    for (const w of WILD.filter((w) => !taken.has(w.name)).slice(0, Math.max(0, missing))) {
      const a = Math.random() * Math.PI * 2;
      const r = 12 + Math.random() * 70;
      const at = await this.world.findLand(Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r));
      this.add(await this.prisma.creature.create({
        data: {
          ...w, isWild: true, llmProvider: 'instinct', posX: at.x, posY: at.y, homeX: at.x, homeY: at.y,
          materials: 60,
        },
      }));
    }
  }

  add(c: Creature, allies: string[] = []): Body {
    const body: Body = {
      id: c.id, name: c.name, preset: c.preset, colorVariant: c.colorVariant, color: c.color, level: c.level,
      isWild: c.isWild, ownerId: c.ownerId, provider: c.llmProvider, prompt: c.systemPrompt,
      x: c.posX, y: c.posY, homeX: c.homeX, homeY: c.homeY,
      health: c.health, energy: c.energy, food: c.food, materials: c.materials,
      maxHealth: c.maxHealth, maxEnergy: c.maxEnergy, maxFood: c.maxFood, maxMaterials: c.maxMaterials,
      speed: c.speed, experience: c.experience,
      tilesOwned: c.tilesOwned, structuresBuilt: c.structuresBuilt, biomesInvented: c.biomesInvented,
      allies: new Set(allies), plan: c.plan as unknown as Plan | null, cursor: 0, improvising: false,
      activity: 'waking up', recent: (c.recentActions as string[]) ?? [],
      script: null, path: [], wait: Math.random() * 2, stepping: false, asleep: false,
      moved: true, dirty: false, planDirty: false,
    };
    body.cursor = body.plan?.actions.findIndex((a) => !a.done) ?? 0;
    if (body.cursor < 0) body.cursor = body.plan!.actions.length;
    this.bodies.set(c.id, body);
    this.world.owners.set(c.id, { id: c.id, name: c.name, color: c.color });
    return body;
  }

  @OnEvent('plan.ready')
  onPlan({ creatureId, plan }: { creatureId: string; plan: Plan }) {
    const b = this.bodies.get(creatureId);
    if (!b) return;
    b.plan = structuredClone(plan);
    b.cursor = 0;
    b.improvising = false;
    this.interrupt(b);
  }

  /** Good news about a creature, for everyone to read. */
  celebrate(id: string, type: string, text: string, xp = 0) {
    const b = this.bodies.get(id);
    if (!b) return;
    if (xp) this.gain(b, xp);
    this.announce(b, type, text);
    this.remember(b, text[0].toUpperCase() + text.slice(1), 'social', 8);
  }

  /** Send a creature to a building site and keep it busy there, then let it pick up its plan again. */
  work(id: string, site: { cx: number; cy: number }, title: string) {
    const b = this.bodies.get(id);
    if (!b) return;
    this.interrupt(b);
    b.asleep = false;
    b.script = this.labour(b, site, title);
  }
  release(id: string) {
    const b = this.bodies.get(id);
    if (b) this.interrupt(b);
  }

  private async *labour(b: Body, site: { cx: number; cy: number }, title: string): Script {
    const rim = () => {
      const [ox, oy, t] = [site.cx * 64, site.cy * 64, 6 + Math.random() * 52];
      return pick([{ x: ox + t, y: oy + 6 }, { x: ox + 6, y: oy + t }, { x: ox + t, y: oy + 58 }, { x: ox + 58, y: oy + t }]);
    };
    const start = rim();
    if (Math.hypot(start.x - b.x, start.y - b.y) > 300) { b.x = Math.round(start.x); b.y = Math.round(start.y); b.moved = true; }
    this.act(b, `building ${title}`);
    // Ends by itself after ten minutes in case nobody calls it back
    for (const until = Date.now() + 600_000; Date.now() < until; ) {
      const to = rim();
      yield* this.travel(b, { x: Math.round(to.x), y: Math.round(to.y) }, 80);
      yield 1.5;
    }
  }

  setPrompt(id: string, prompt: string, provider: string) {
    const b = this.bodies.get(id);
    if (!b) return;
    b.prompt = prompt;
    b.provider = provider;
    this.say(b, 'Hmm… let me think about that.');
  }

  private interrupt(b: Body) {
    b.script = null;
    b.path = [];
    b.wait = 0;
  }

  // ── Loop ──────────────────────────────────────────────────

  private tick() {
    const now = Date.now();
    const dt = Math.min(0.5, (now - this.last) / 1000);
    this.last = now;
    for (const b of this.bodies.values()) {
      try {
        this.live(b, dt);
      } catch (e) {
        this.logger.error(`Tick failed for ${b.id}`, e as Error);
        this.interrupt(b);
      }
    }
    if ((this.sinceBroadcast += dt) >= BROADCAST_EVERY) {
      this.sinceBroadcast = 0;
      const moved = [...this.bodies.values()].filter((b) => b.moved);
      if (moved.length) this.events.emit('sim.moves', moved);
      for (const b of moved) b.moved = false;
    }
    if ((this.sinceFlush += dt) >= FLUSH_EVERY && !this.flushing) {
      this.sinceFlush = 0;
      this.flushing = this.flush()
        .catch((e) => this.logger.error('Saving creatures failed', e))
        .finally(() => (this.flushing = null));
    }
  }

  private live(b: Body, dt: number) {
    b.dirty = true;
    b.food = clamp(b.food - 0.008 * dt, b.maxFood);
    b.energy = clamp(b.energy + (b.asleep ? 1.4 : b.food > 0 ? 0.06 : 0.02) * dt, b.maxEnergy);
    b.health = clamp(b.health + (b.food > 0 ? 0.15 : 0) * dt, b.maxHealth);

    if (b.asleep) {
      if (b.energy < b.maxEnergy * 0.5) return;
      b.asleep = false;
      this.act(b, 'waking up');
    } else if (b.energy < 3 && !b.activity.startsWith('building ')) {
      b.asleep = true;
      this.act(b, 'sleeping');
      return;
    }

    if (b.path.length) return this.walk(b, dt);
    if (b.wait > 0) {
      b.wait -= dt;
      return;
    }
    if (!b.stepping) void this.advance(b);
  }

  private walk(b: Body, dt: number) {
    const terrain = this.world.peek(Math.round(b.x), Math.round(b.y));
    const drag = terrain ? 1 + (COST[terrain] - 1) * 0.22 : 1;
    let left = (MOVE * b.speed * (b.food > 0 ? 1 : 0.5) * dt) / drag;
    b.energy = clamp(b.energy - left * 0.045, b.maxEnergy);
    while (left > 0 && b.path.length) {
      const next = b.path[0];
      const d = Math.hypot(next.x - b.x, next.y - b.y);
      if (d <= left) {
        b.x = next.x;
        b.y = next.y;
        b.path.shift();
        left -= d;
      } else {
        b.x += ((next.x - b.x) / d) * left;
        b.y += ((next.y - b.y) / d) * left;
        left = 0;
      }
    }
    b.moved = true;
  }

  private async advance(b: Body) {
    b.stepping = true;
    const script = (b.script ??= this.routine(b));
    try {
      const { value, done } = await script.next();
      // A new plan may have replaced this script while it was waiting on the database
      if (b.script !== script) return;
      if (done) b.script = null;
      else if (typeof value === 'number') b.wait = value;
      else if (value) b.path = value;
    } catch (e) {
      this.logger.warn(`${b.name} gave up on an action: ${(e as Error).message}`);
      if (b.script === script) {
        this.finish(b);
        this.interrupt(b);
        b.wait = 2;
      }
    } finally {
      b.stepping = false;
    }
  }

  // ── Behaviour ─────────────────────────────────────────────

  private async *routine(b: Body): Script {
    if (!b.plan) {
      if (b.provider !== 'instinct') {
        this.act(b, 'thinking');
        yield 3;
        return;
      }
      b.plan = instinctPlan(b.prompt, this.near(b, 70).map((n) => n.id));
      b.planDirty = true;
    }
    const action = b.plan.actions[b.cursor];
    if (!action) {
      this.improvise(b);
      yield 1.5;
      return;
    }
    if (b.food < 8 && action.type !== 'gather') yield* this.gather(b, 'food');
    if (action.say) this.say(b, action.say);
    yield* this.perform(b, action);
    this.finish(b);
    yield 0.6 + Math.random();
  }

  private finish(b: Body) {
    const action = b.plan?.actions[b.cursor];
    if (!action) return;
    action.done = true;
    b.recent = [...b.recent, describe(action)].slice(-20);
    b.cursor++;
    b.planDirty = true;
  }

  /** The plan is finished but the next prompt is hours away: keep going in the same spirit. */
  private improvise(b: Body) {
    const plan = b.plan!;
    b.improvising = true;
    b.cursor = 0;
    b.planDirty = true;
    if (b.provider === 'instinct') {
      b.plan = instinctPlan(b.prompt, this.near(b, 70).map((n) => n.id));
      return;
    }
    const again = plan.actions
      .filter((a) => a.type !== 'invent_biome' && a.type !== 'move_to')
      .map((a) => {
        const copy = { ...a, done: false } as Action & { x?: number; y?: number };
        delete copy.x;
        delete copy.y;
        if (Math.random() < 0.6) delete copy.say;
        return copy as Action;
      })
      .sort(() => Math.random() - 0.5);
    b.plan = {
      ...plan,
      actions: [{ type: 'explore', direction: 'random', distance: 40 }, ...again, { type: 'gather', resource: 'materials' }],
    };
  }

  private async *perform(b: Body, a: Action): Script {
    switch (a.type) {
      case 'move_to':
        this.act(b, 'travelling');
        return yield* this.travel(b, this.world.beside(a.x, a.y), 400);
      case 'explore': {
        this.act(b, `exploring${a.direction === 'random' ? '' : ' ' + a.direction}`);
        yield* this.travel(b, this.heading(b, a.direction, a.distance), a.distance * 1.5);
        return this.gain(b, 5);
      }
      case 'claim_land': {
        this.act(b, 'claiming land');
        const cx = Math.round(b.x);
        const cy = Math.round(b.y);
        let total = 0;
        for (let r = 0; r <= a.radius; r++) {
          const room = tileCap(b) - b.tilesOwned;
          if (room <= 0 || b.energy < 4) break;
          const { claimed } = await this.world.paint(b.id, disc(cx, cy, r, r - 1).slice(0, room));
          b.tilesOwned += claimed;
          b.energy = clamp(b.energy - claimed * 0.08, b.maxEnergy);
          total += claimed;
          yield 0.35;
        }
        if (total > 0) {
          this.gain(b, total * 0.3);
          this.remember(b, `Claimed ${total} tiles around (${cx}, ${cy})`, 'territory', 4);
        }
        return;
      }
      case 'build_structure': {
        if (b.structuresBuilt >= structureCap(b)) return;
        const cost = STRUCTURES[a.structure];
        for (let tries = 0; b.materials < cost && tries < 4; tries++) yield* this.gather(b, 'materials');
        if (b.materials < cost) return;
        yield* this.approach(b, a);
        const spot = await this.freeSpot(b, a.structure === 'bridge');
        if (!spot) return;
        this.act(b, `building a ${a.structure}`);
        yield 4;
        // Someone may have claimed or built here while we were hammering
        const owner = await this.world.ownerAt(spot.x, spot.y);
        if ((owner && owner !== b.id) || (await this.world.structureAt(spot.x, spot.y))) return;
        await this.world.build(b.id, a.structure, a.name ?? null, spot.x, spot.y);
        b.materials -= cost;
        b.structuresBuilt++;
        const { claimed } = await this.world.paint(b.id, disc(spot.x, spot.y, 2));
        b.tilesOwned += claimed;
        const what = a.name ? `“${a.name}”, a ${a.structure}` : `a ${a.structure}`;
        this.gain(b, 20);
        this.remember(b, `Built ${what} at (${spot.x}, ${spot.y})`, 'building', 6);
        return this.announce(b, 'built', `built ${what}`);
      }
      case 'terraform': {
        yield* this.approach(b, a);
        this.act(b, 'reshaping the land');
        const cx = Math.round(b.x);
        const cy = Math.round(b.y);
        let total = 0;
        for (let r = 0; r <= a.radius && b.energy > 8; r++) {
          if (b.isWild && b.tilesOwned >= tileCap(b)) break;
          const { claimed, painted } = await this.world.paint(b.id, disc(cx, cy, r, r - 1), { type: a.terrain });
          b.tilesOwned += claimed;
          b.energy = clamp(b.energy - painted * 0.2, b.maxEnergy);
          total += painted;
          yield 0.45;
        }
        if (total) {
          this.gain(b, total * 0.4);
          this.remember(b, `Turned ${total} tiles near (${cx}, ${cy}) into ${a.terrain}`, 'discovery', 5);
        }
        return;
      }
      case 'invent_biome': {
        if (b.isWild && b.biomesInvented >= WILD_BIOMES) return;
        this.act(b, 'dreaming up a biome');
        while (b.energy < 45) yield* this.rest(b, 10);
        const cx = Math.round(b.x);
        const cy = Math.round(b.y);
        const biome = await this.world.inventBiome(b.id, { name: a.name, base: a.base, color: a.color, description: a.description });
        b.energy -= 40;
        b.biomesInvented++;
        this.act(b, `growing ${biome.name}`);
        this.announce(b, 'biome', `invented ${biome.name}: ${a.description}`);
        let total = 0;
        for (let r = 0; r <= a.radius; r++) {
          // Ragged edge, so it looks grown rather than stamped
          const ring = disc(cx, cy, r, r - 1).filter(() => r < a.radius || Math.random() < 0.65);
          const { claimed, painted } = await this.world.paint(b.id, ring, { type: a.base, biomeId: biome.id });
          b.tilesOwned += claimed;
          total += painted;
          yield 0.4;
        }
        await this.prisma.biome.update({ where: { id: biome.id }, data: { tileCount: total } });
        this.gain(b, 60);
        return this.remember(b, `Invented ${biome.name} at (${cx}, ${cy}): ${a.description}`, 'discovery', 9);
      }
      case 'interact':
        return yield* this.interact(b, a.creatureId, a.intent);
      case 'gather':
        return yield* this.gather(b, a.resource);
      case 'rest':
        this.act(b, 'resting');
        return yield* this.rest(b, a.minutes * 60);
    }
  }

  private async *rest(b: Body, seconds: number): Script {
    for (let t = 0; t < seconds && b.energy < b.maxEnergy; t++) {
      b.energy = clamp(b.energy + 1, b.maxEnergy);
      b.health = clamp(b.health + 0.5, b.maxHealth);
      yield 1;
    }
  }

  private async *gather(b: Body, resource: 'food' | 'materials' | 'energy'): Script {
    this.act(b, resource === 'food' ? 'foraging' : resource === 'materials' ? 'collecting materials' : 'soaking up energy');
    yield* this.travel(b, this.heading(b, 'random', 6), 12);
    const here = await this.world.terrainAt(Math.round(b.x), Math.round(b.y));
    const rich: Record<typeof resource, Terrain[]> = {
      food: ['forest', 'grass', 'swamp', 'candy', 'blossom', 'beach'],
      materials: ['forest', 'mountain', 'crystal', 'desert'],
      energy: ['neon', 'lava', 'crystal', 'blossom', 'void'],
    };
    const gain = rich[resource].includes(here) ? 9 : 4;
    for (let i = 0; i < 3; i++) {
      yield 2;
      if (resource === 'food') b.food = clamp(b.food + gain, b.maxFood);
      if (resource === 'materials') b.materials = clamp(b.materials + gain, b.maxMaterials);
      if (resource === 'energy') b.energy = clamp(b.energy + gain, b.maxEnergy);
    }
    this.gain(b, 2);
  }

  private async *interact(b: Body, targetId: string, intent: 'ally' | 'trade' | 'fight'): Script {
    const other = this.bodies.get(targetId);
    if (!other || other === b) return;
    this.act(b, intent === 'fight' ? `chasing ${other.name}` : `visiting ${other.name}`);
    for (let tries = 0; Math.hypot(other.x - b.x, other.y - b.y) > 2.2; tries++) {
      if (tries > 14 || Math.hypot(other.x - b.x, other.y - b.y) > 250) return;
      const cost = await this.world.costField(b.x - 45, b.y - 45, b.x + 45, b.y + 45);
      yield this.leg(b, other, cost).slice(0, 12);
    }
    if (intent === 'ally') {
      if (b.allies.has(other.id)) return;
      await this.prisma.alliance.createMany({
        data: [{ fromId: b.id, toId: other.id }, { fromId: other.id, toId: b.id }], skipDuplicates: true,
      });
      b.allies.add(other.id);
      other.allies.add(b.id);
      this.say(other, pick(['Friends!', 'Yes! Obviously yes.', 'I have never had an ally before.']));
      for (const [me, you] of [[b, other], [other, b]]) {
        this.gain(me, 15);
        this.remember(me, `Became allies with ${you.name}`, 'social', 8);
      }
      this.announce(b, 'alliance', `became allies with ${other.name}`);
    } else if (intent === 'trade') {
      const give = Math.min(8, b.materials);
      const get = Math.min(8, other.food);
      b.materials -= give;
      other.materials = clamp(other.materials + give, other.maxMaterials);
      other.food -= get;
      b.food = clamp(b.food + get, b.maxFood);
      this.say(other, pick(['A fair deal.', 'Pleasure doing business.', 'Come back soon!']));
      for (const [me, you] of [[b, other], [other, b]]) {
        this.gain(me, 8);
        this.remember(me, `Traded with ${you.name}`, 'social', 5);
      }
    } else {
      if (b.allies.has(other.id)) {
        this.say(b, 'Never mind. We are friends.');
        return;
      }
      this.act(b, `scuffling with ${other.name}`);
      this.events.emit('sim.fight', { x: (b.x + other.x) / 2, y: (b.y + other.y) / 2 });
      const power = (c: Body) => (6 + c.level * 2) * (0.6 + Math.random() * 0.8);
      for (let round = 0; round < 8 && b.health > 0 && other.health > 0; round++) {
        if (Math.hypot(other.x - b.x, other.y - b.y) > 7) break;
        other.health = clamp(other.health - power(b), other.maxHealth);
        b.health = clamp(b.health - power(other) * 0.85, b.maxHealth);
        yield 0.7;
      }
      const loser = b.health <= other.health ? b : other;
      const winner = loser === b ? other : b;
      const loot = Math.min(12, loser.materials);
      loser.materials -= loot;
      winner.materials = clamp(winner.materials + loot, winner.maxMaterials);
      this.gain(winner, 25);
      this.remember(winner, `Won a scuffle with ${loser.name}`, 'combat', 7);
      this.remember(loser, `Lost a scuffle with ${winner.name}`, 'combat', 7);
      this.announce(winner, 'fight', `won a scuffle with ${loser.name}`);
      loser.health = Math.max(loser.health, 25);
      this.say(loser, pick(['Ow ow ow.', 'I let you win.', 'Regrouping!']));
      if (loser !== b) {
        this.interrupt(loser);
        loser.script = this.retreat(loser);
      } else yield* this.retreat(loser);
    }
  }

  private async *retreat(b: Body): Script {
    this.act(b, 'running home');
    yield* this.travel(b, { x: b.homeX, y: b.homeY }, 60);
    this.act(b, 'licking wounds');
    yield* this.rest(b, 15);
  }

  // ── Movement ──────────────────────────────────────────────

  private heading(b: Body, direction: string, distance: number): Point {
    const angle = { east: 0, south: Math.PI / 2, west: Math.PI, north: -Math.PI / 2 }[direction] ?? Math.random() * Math.PI * 2;
    const a = angle + (Math.random() - 0.5) * 0.5;
    let x = Math.round(b.x + Math.cos(a) * distance);
    let y = Math.round(b.y + Math.sin(a) * distance);
    // Wild creatures have a neighbourhood they stay in
    if (b.isWild && Math.hypot(x - b.homeX, y - b.homeY) > 80) {
      x = Math.round(b.homeX + (Math.random() - 0.5) * 40);
      y = Math.round(b.homeY + (Math.random() - 0.5) * 40);
    }
    return this.world.beside(x, y);
  }

  private async *approach(b: Body, a: { x?: number; y?: number }): Script {
    if (a.x === undefined || a.y === undefined) return;
    if (Math.hypot(a.x - b.x, a.y - b.y) < 120) yield* this.travel(b, this.world.beside(a.x, a.y), 150);
  }

  /** Walk in legs of up to 36 tiles, so long journeys stay cheap to plan. */
  private async *travel(b: Body, to: Point, reach: number): Script {
    for (let gone = 0; gone < reach; ) {
      const d = Math.hypot(to.x - b.x, to.y - b.y);
      if (d < 1) return;
      const cost = await this.world.costField(b.x - 45, b.y - 45, b.x + 45, b.y + 45);
      const path = this.leg(b, to, cost);
      if (!path.length) return;
      gone += path.length;
      yield path;
    }
  }

  private leg(b: Body, to: Point, cost: (x: number, y: number) => number): Point[] {
    const d = Math.hypot(to.x - b.x, to.y - b.y);
    const f = Math.min(1, 36 / Math.max(d, 1));
    return findPath(
      { x: Math.round(b.x), y: Math.round(b.y) },
      { x: Math.round(b.x + (to.x - b.x) * f), y: Math.round(b.y + (to.y - b.y) * f) },
      cost,
    );
  }

  /** Dry, unbuilt and not somebody else's. Bridges are the exception: they want water. */
  private async freeSpot(b: Body, wet: boolean): Promise<Point | null> {
    for (const p of disc(Math.round(b.x), Math.round(b.y), 5).sort(() => Math.random() - 0.5)) {
      if (disc(p.x, p.y, 1).some((q) => this.world.onPlot(q.x, q.y))) continue;
      const owner = await this.world.ownerAt(p.x, p.y);
      if (owner && owner !== b.id) continue;
      const ground = await Promise.all(disc(p.x, p.y, 1).map((q) => this.world.terrainAt(q.x, q.y)));
      if (wet ? ground[2] !== 'water' : ground.includes('water')) continue;
      const around = await Promise.all(disc(p.x, p.y, 1).map((q) => this.world.structureAt(q.x, q.y)));
      if (around.every((s) => !s)) return p;
    }
    return null;
  }

  // ── Bookkeeping ───────────────────────────────────────────

  near(b: Body, reach: number) {
    return [...this.bodies.values()].filter((o) => o !== b && Math.hypot(o.x - b.x, o.y - b.y) < reach);
  }

  private act(b: Body, activity: string) {
    b.activity = activity;
    b.moved = true;
  }

  private say(b: Body, text: string) {
    this.events.emit('sim.say', { id: b.id, x: b.x, y: b.y, text });
  }

  private gain(b: Body, xp: number) {
    b.experience += xp;
    while (b.experience >= b.level * 100) {
      b.experience -= b.level * 100;
      b.level++;
      b.maxHealth += 10;
      b.maxEnergy += 8;
      b.maxFood += 5;
      b.maxMaterials += 10;
      b.speed = Math.min(2.5, b.speed + 0.03);
      b.moved = true;
      this.announce(b, 'level', `reached level ${b.level}`);
    }
  }

  private announce(b: Body, type: string, text: string) {
    const event = { type, creatureId: b.id, text: `${b.name} ${text}`, x: Math.round(b.x), y: Math.round(b.y) };
    this.events.emit('sim.event', { ...event, createdAt: new Date().toISOString() });
    this.prisma.worldEvent.create({ data: event }).catch((e) => this.logger.warn(`Event not saved: ${e.message}`));
  }

  private remember(b: Body, content: string, category: string, importance: number) {
    if (b.isWild) return;
    this.prisma.memory
      .create({ data: { creatureId: b.id, content, category, importance } })
      .catch((e) => this.logger.warn(`Memory not saved: ${e.message}`));
  }

  /** One statement for everybody, however many there are. */
  private async flush() {
    await this.harvest();
    const all = [...this.bodies.values()].filter((b) => b.dirty);
    for (const b of all) b.dirty = false;
    // Speeds travel as text: a whole number like 1 would otherwise be sent as an int and rejected
    const ints = (f: (b: Body) => number) => all.map((b) => Math.round(f(b)));
    if (all.length) {
      await this.prisma.$executeRaw`
        UPDATE "Creature" c SET
          "posX" = u.x, "posY" = u.y, "health" = u.hp, "energy" = u.en, "food" = u.fo, "materials" = u.ma,
          "maxHealth" = u.mhp, "maxEnergy" = u.men, "maxFood" = u.mfo, "maxMaterials" = u.mma,
          "level" = u.lv, "experience" = u.xp, "speed" = u.sp,
          "tilesOwned" = u.ti, "structuresBuilt" = u.st, "biomesInvented" = u.bi
        FROM unnest(
          ${all.map((b) => b.id)}::text[], ${ints((b) => b.x)}::int[], ${ints((b) => b.y)}::int[],
          ${ints((b) => b.health)}::int[], ${ints((b) => b.energy)}::int[], ${ints((b) => b.food)}::int[], ${ints((b) => b.materials)}::int[],
          ${ints((b) => b.maxHealth)}::int[], ${ints((b) => b.maxEnergy)}::int[], ${ints((b) => b.maxFood)}::int[], ${ints((b) => b.maxMaterials)}::int[],
          ${ints((b) => b.level)}::int[], ${ints((b) => b.experience)}::int[], ${all.map((b) => String(b.speed))}::text[]::float8[],
          ${ints((b) => b.tilesOwned)}::int[], ${ints((b) => b.structuresBuilt)}::int[], ${ints((b) => b.biomesInvented)}::int[]
        ) AS u(id, x, y, hp, en, fo, ma, mhp, men, mfo, mma, lv, xp, sp, ti, st, bi)
        WHERE c."id" = u.id`;
    }
    for (const b of all.filter((b) => b.planDirty)) {
      b.planDirty = false;
      await this.prisma.creature.update({ where: { id: b.id }, data: { plan: b.plan as object, recentActions: b.recent } });
    }
  }

  private lastHarvest = Date.now();
  /** Farms, mines and beacons pay out about once a minute. */
  private async harvest() {
    if (Date.now() - this.lastHarvest < 60_000) return;
    this.lastHarvest = Date.now();
    const rows = await this.prisma.structure.groupBy({
      by: ['ownerId', 'type'], where: { type: { in: ['farm', 'mine', 'beacon'] } }, _count: true,
    });
    for (const r of rows) {
      const b = this.bodies.get(r.ownerId);
      if (!b) continue;
      const n = Math.min(5, r._count) * 2;
      if (r.type === 'farm') b.food = clamp(b.food + n, b.maxFood);
      if (r.type === 'mine') b.materials = clamp(b.materials + n, b.maxMaterials);
      if (r.type === 'beacon') b.energy = clamp(b.energy + n, b.maxEnergy);
    }
    await this.prisma.worldEvent.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 3 * 86_400_000) } } });
  }
}

function describe(a: Action): string {
  switch (a.type) {
    case 'explore': return `explored ${a.direction}, ${a.distance} tiles`;
    case 'claim_land': return `claimed land, radius ${a.radius}`;
    case 'build_structure': return `set out to build a ${a.structure}${a.name ? ` called ${a.name}` : ''}`;
    case 'terraform': return `turned land into ${a.terrain}`;
    case 'invent_biome': return `invented the biome ${a.name}`;
    case 'interact': return `went to ${a.intent} with creature ${a.creatureId}`;
    case 'gather': return `gathered ${a.resource}`;
    case 'move_to': return `travelled to (${a.x}, ${a.y})`;
    case 'rest': return 'rested';
  }
}
