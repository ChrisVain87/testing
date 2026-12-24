import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Interval } from '@nestjs/schedule';
import { randomInt, randomUUID } from 'crypto';
import { gzipSync } from 'zlib';
import { BuildService } from '../build/build.service';
import { applyChange, askFor, BUILD_SYSTEM, parseDesign } from '../build/design';
import { writeGlb } from '../build/glb';
import { build, Parts } from '../build/shapes';
import { instinctBuild } from '../build/templates';
import { isClean, label } from '../common/text';
import { PrismaService } from '../database/prisma.service';
import { LlmService, Provider } from '../llm/llm.service';
import { SimulationService } from '../simulation/simulation.service';
import { deal, THEMES, TWISTS } from './deck';
import { Ballot, tally } from './tally';

export const ORDERS = 3;
const SEATS = 8, AUDIENCE = 24;
export const REACTIONS = ['laugh', 'wow', 'fire', 'heart', 'skull'] as const;
type Phase = 'lobby' | 'build' | 'finish' | 'reveal' | 'vote' | 'result';

interface Entry { id: string; owner: string; title: string; orders: string[]; parts: Parts; shape: Buffer | null; version: number; picture?: Promise<Buffer> }
interface Member { creatureId: string; userId: string; name: string; preset: string; colorVariant: number; brain: string; builds: boolean; waiting: boolean; points: number; busy: boolean; note: string | null; entry: Entry | null; ballot: Ballot | null }
interface Room {
  code: string; host: string; members: Map<string, Member>; phase: Phase; deadline: number; round: number; minutes: number; wish: string | null;
  theme: string; twist: string; used: string[]; order: string[]; at: number; result: ReturnType<typeof tally> | null; touched: number; timer?: NodeJS.Timeout;
}

/** Rooms live in memory: a game of a few minutes is not worth a table, and a restart simply ends it. */
@Injectable()
export class ShowdownService implements OnApplicationShutdown {
  private readonly logger = new Logger(ShowdownService.name);
  private readonly rooms = new Map<string, Room>();
  private readonly seats = new Map<string, string>();
  private readonly entries = new Map<string, Entry>();
  private readonly pace: { reveal: number; vote: number; finish: number };

  constructor(
    private readonly prisma: PrismaService,
    private readonly llm: LlmService,
    private readonly builds: BuildService,
    private readonly sim: SimulationService,
    private readonly events: EventEmitter2,
    config: ConfigService,
  ) { this.pace = config.getOrThrow('showdown'); }

  onApplicationShutdown() { for (const r of this.rooms.values()) clearTimeout(r.timer); }

  // ── Coming and going ──────────────────────────────────────

  private async member(userId: string): Promise<Member> {
    const c = await this.prisma.creature.findUnique({ where: { ownerId: userId } });
    if (!c) throw new BadRequestException('Hatch a creature first');
    return { creatureId: c.id, userId, name: c.name, preset: c.preset, colorVariant: c.colorVariant, brain: c.llmProvider, builds: true, waiting: false, points: 0, busy: false, note: null, entry: null, ballot: null };
  }
  private seat(userId: string) {
    const room = this.rooms.get(this.seats.get(userId) ?? '');
    const me = room?.members.get(userId);
    if (!room || !me) throw new NotFoundException('You are not in a showdown');
    room.touched = Date.now();
    return { room, me };
  }

  mine(userId: string) {
    const room = this.rooms.get(this.seats.get(userId) ?? '');
    return room ? this.view(room, userId) : null;
  }

  async open(userId: string) {
    const me = await this.member(userId);
    this.leave(userId);
    let code: string;
    // Letters and digits that cannot be mistaken for one another
    do code = Array.from({ length: 5 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[randomInt(31)]).join(''); while (this.rooms.has(code));
    const room: Room = { code, host: userId, members: new Map([[userId, me]]), phase: 'lobby', deadline: 0, round: 0, minutes: 5, wish: null, theme: '', twist: '', used: [], order: [], at: 0, result: null, touched: Date.now() };
    this.rooms.set(code, room);
    this.seats.set(userId, code);
    return this.view(room, userId);
  }

  async join(userId: string, code: string) {
    const me = await this.member(userId);
    const room = this.rooms.get(code.toUpperCase());
    if (!room) throw new NotFoundException('This showdown is over, or the code is wrong');
    if (!room.members.has(userId)) {
      const builders = [...room.members.values()].filter((m) => m.builds).length;
      // Whoever comes in halfway watches and votes until the next round
      me.builds = room.phase === 'lobby' && builders < SEATS;
      me.waiting = !me.builds;
      if (room.members.size >= SEATS + AUDIENCE) throw new ConflictException('This showdown is full');
      if (this.seats.has(userId)) this.leave(userId);
      room.members.set(userId, me);
      this.seats.set(userId, room.code);
    }
    room.touched = Date.now();
    this.tell(room);
    return this.view(room, userId);
  }

  leave(userId: string) {
    const room = this.rooms.get(this.seats.get(userId) ?? '');
    this.seats.delete(userId);
    if (!room) return;
    const gone = room.members.get(userId)?.entry;
    if (gone && !room.order.includes(gone.id)) this.entries.delete(gone.id);
    room.members.delete(userId);
    if (!room.members.size) return this.close(room);
    if (room.host === userId) room.host = [...room.members.keys()][0];
    this.tell(room);
    this.maybeMoveOn(room);
  }
  private close(room: Room) {
    clearTimeout(room.timer);
    this.rooms.delete(room.code);
    for (const id of room.members.keys()) if (this.seats.get(id) === room.code) this.seats.delete(id);
    this.forget(room);
  }
  private forget(room: Room) { for (const [id, e] of this.entries) if (room.order.includes(id) || [...room.members.values()].some((m) => m.entry === e)) this.entries.delete(id); }

  @Interval(60_000)
  sweep() { for (const r of [...this.rooms.values()]) if (Date.now() - r.touched > 45 * 60_000) this.close(r); }

  settings(userId: string, s: { minutes?: number; theme?: string; builds?: boolean }) {
    const { room, me } = this.seat(userId);
    if (room.phase !== 'lobby' && room.phase !== 'result') throw new ConflictException('That can wait until this round is over');
    if (s.builds !== undefined) {
      if (s.builds && !me.builds && [...room.members.values()].filter((m) => m.builds).length >= SEATS) throw new ConflictException(`All ${SEATS} places are taken`);
      me.builds = s.builds;
      me.waiting = false;
    }
    if (s.minutes !== undefined || s.theme !== undefined) {
      if (room.host !== userId) throw new ForbiddenException('Only the host can change the rules');
      if (s.minutes) room.minutes = s.minutes;
      if (s.theme !== undefined) {
        const wish = label(s.theme, 90, '');
        if (!isClean(s.theme)) throw new BadRequestException('Please choose another theme');
        room.wish = wish || null;
      }
    }
    this.tell(room);
    return this.view(room, userId);
  }

  // ── A round ───────────────────────────────────────────────

  private to(room: Room, phase: Phase, ms = 0, next?: () => void) {
    clearTimeout(room.timer);
    room.phase = phase;
    room.deadline = ms ? Date.now() + ms : 0;
    room.touched = Date.now();
    if (next) room.timer = setTimeout(next, ms);
    this.tell(room);
  }

  start(userId: string) {
    const { room } = this.seat(userId);
    if (room.phase !== 'lobby' && room.phase !== 'result') throw new ConflictException('A round is already going');
    for (const m of room.members.values()) if (m.waiting && [...room.members.values()].filter((o) => o.builds).length < SEATS) Object.assign(m, { builds: true, waiting: false });
    const players = [...room.members.values()].filter((m) => m.builds);
    if (players.length < 2) throw new BadRequestException('You need at least two builders');
    if (players.some((m) => m.busy)) throw new ConflictException('A builder is still busy with the last round');
    this.forget(room);
    room.round++;
    room.theme = room.wish ?? deal(THEMES, room.used);
    room.twist = room.wish ? '' : deal(TWISTS, room.used);
    room.used.push(room.theme, room.twist);
    room.wish = null;
    room.order = [];
    room.at = 0;
    room.result = null;
    for (const m of room.members.values()) {
      Object.assign(m, { busy: false, note: null, ballot: null, entry: null });
      if (!m.builds) continue;
      m.entry = { id: randomUUID(), owner: m.userId, title: '', orders: [], parts: {}, shape: null, version: 0 };
      this.entries.set(m.entry.id, m.entry);
    }
    this.to(room, 'build', room.minutes * 60_000, () => this.timeUp(room));
    return this.view(room, userId);
  }

  order(userId: string, raw: string) {
    const { room, me } = this.seat(userId);
    if (room.phase !== 'build') throw new ConflictException('The building time is over');
    const entry = me.entry;
    if (!entry) throw new ForbiddenException('You are watching this round');
    if (me.busy) throw new ConflictException('Your creature is still working on the last one');
    if (entry.orders.length >= ORDERS) throw new ConflictException('You have used all your orders');
    if (!isClean(raw)) throw new BadRequestException('Please put that differently');
    const text = label(raw, 400, '');
    if (text.length < 3) throw new BadRequestException('Tell your creature a little more');
    entry.orders.push(text);
    me.busy = true;
    me.note = null;
    this.tell(room);
    void this.work(room, me, entry, text);
    return this.view(room, userId);
  }

  private async work(room: Room, me: Member, entry: Entry, text: string) {
    const theme = `${room.theme}${room.twist ? `, ${room.twist}` : ''}`;
    try {
      let title: string | null, say: string, parts: Parts;
      const c = await this.prisma.creature.findUniqueOrThrow({ where: { id: me.creatureId } });
      if (c.llmProvider === 'instinct') ({ title, say, parts } = instinctBuild(`${text} ${theme}`));
      else {
        const request = `This is a fast party game: friends build on the same theme against the clock and then vote for the best and the funniest. Theme: ${theme}.
Answer quickly and compactly: at most about 8 parts and 45 operations, one clear idea that is recognised at a glance, a bold silhouette, and one joke worth zooming in on.
What the player told you, order ${entry.orders.length} of ${ORDERS}: ${text}`;
        const looks = entry.shape ? await this.builds.pictures({ parts: entry.parts, place: {} }, ['front', 'back']) : [];
        const r = await this.llm.design(c.llmProvider as Provider, c.llmModel!, c.encryptedApiKey!, BUILD_SYSTEM,
          askFor({ request, title: entry.title, parts: entry.parts, place: {}, assets: [], earlier: entry.orders.slice(0, -1) }), looks);
        const d = parseDesign(r.reply);
        ({ title, say } = d);
        parts = applyChange(entry.parts, d.change);
      }
      // Too late: the others are already looking at what was there
      if (room.phase !== 'build' && room.phase !== 'finish') return;
      const made = build(parts);
      if (!made.triangles) throw new Error('Nothing recognisable came out');
      Object.assign(entry, { parts, title: title ?? entry.title, shape: gzipSync(writeGlb(made.parts)), version: entry.version + 1, picture: undefined });
      me.note = say;
    } catch (e) {
      // A failed attempt does not cost an order
      entry.orders.splice(entry.orders.lastIndexOf(text), 1);
      me.note = `That did not work. ${this.llm.explain(e)}.`;
      this.logger.warn(`Showdown build failed: ${this.llm.explain(e)}`);
    } finally {
      me.busy = false;
      if (this.rooms.has(room.code)) { this.tell(room); this.maybeMoveOn(room); }
    }
  }

  ready(userId: string) {
    const { room, me } = this.seat(userId);
    if (room.phase === 'build' && me.entry?.shape && !me.busy) { this.done.add(me.entry.id); this.tell(room); this.maybeMoveOn(room); }
    return this.view(room, userId);
  }
  private readonly done = new Set<string>();
  private isDone = (m: Member) => !m.entry || (!m.busy && (this.done.has(m.entry.id) || m.entry.orders.length >= ORDERS));

  /** Skip the waiting when nobody has anything left to do. */
  private maybeMoveOn(room: Room) {
    const all = [...room.members.values()];
    if (room.phase === 'build' && all.every(this.isDone)) this.reveal(room);
    else if (room.phase === 'finish' && all.every((m) => !m.busy)) this.reveal(room);
    else if (room.phase === 'vote' && all.every((m) => m.ballot || !this.choices(room, m).length)) this.count(room);
  }

  private timeUp(room: Room) {
    if (![...room.members.values()].some((m) => m.busy)) return this.reveal(room);
    this.to(room, 'finish', this.pace.finish * 1000, () => this.reveal(room));
  }

  private reveal(room: Room) {
    const shown = [...room.members.values()].flatMap((m) => (m.entry?.shape ? [m.entry] : []));
    for (const m of room.members.values()) if (m.entry) this.done.delete(m.entry.id);
    if (!shown.length) {
      room.result = tally([], []);
      return this.to(room, 'result');
    }
    room.order = shown.map((e) => ({ e, k: Math.random() })).sort((a, b) => a.k - b.k).map(({ e }) => e.id);
    const next = (at: number) => {
      if (at >= room.order.length) return this.poll(room);
      room.at = at;
      this.to(room, 'reveal', this.pace.reveal * 1000, () => next(at + 1));
    };
    next(0);
  }

  private choices = (room: Room, m: Member) => room.order.filter((id) => this.entries.get(id)?.owner !== m.userId);
  private poll(room: Room) {
    this.to(room, 'vote', this.pace.vote * 1000, () => this.count(room));
    this.maybeMoveOn(room);
  }

  vote(userId: string, ballot: Ballot) {
    const { room, me } = this.seat(userId);
    if (room.phase !== 'vote') throw new ConflictException('The voting is not open');
    const may = this.choices(room, me);
    for (const id of [ballot.best, ballot.funny]) if (id && !may.includes(id)) throw new ForbiddenException('You cannot vote for that one');
    me.ballot = { best: ballot.best ?? null, funny: ballot.funny ?? null };
    this.tell(room);
    this.maybeMoveOn(room);
    return this.view(room, userId);
  }

  private count(room: Room) {
    const r = tally(room.order, [...room.members.values()].flatMap((m) => (m.ballot ? [m.ballot] : [])));
    room.result = r;
    const by = (id: string) => [...room.members.values()].find((m) => m.entry?.id === id);
    for (const row of r.rows) { const m = by(row.id); if (m) m.points += row.points; }
    // Experience only when there is something to win, or two accounts could farm it
    if (room.order.length >= 3) {
      for (const id of r.best) { const m = by(id); if (m) this.sim.celebrate(m.creatureId, 'showdown', 'won a showdown', 60); }
      for (const id of r.funny) { const m = by(id); if (m) this.sim.celebrate(m.creatureId, 'showdown', 'made everyone laugh in a showdown', 40); }
    }
    this.to(room, 'result');
  }

  react(userId: string, kind: string) {
    const { room, me } = this.seat(userId);
    if (!['reveal', 'result'].includes(room.phase)) return;
    for (const m of room.members.values()) this.events.emit('showdown.react', { creatureId: m.creatureId, kind, name: me.name });
  }

  /** Give what you made a place in the world. */
  async keep(userId: string) {
    const { me } = this.seat(userId);
    if (!me.entry?.shape) throw new BadRequestException('You did not finish anything this round');
    await this.builds.adopt(userId, me.entry.parts, me.entry.title);
  }

  // ── What each member sees ─────────────────────────────────

  private tell(room: Room) { for (const m of room.members.values()) this.events.emit('showdown.state', { creatureId: m.creatureId, state: this.view(room, m.userId) }); }

  private view(room: Room, userId: string) {
    const me = room.members.get(userId)!;
    const open = ['reveal', 'vote', 'result'].includes(room.phase);
    const over = room.phase === 'result';
    const show = (id: string) => {
      const e = this.entries.get(id)!;
      const row = over ? room.result?.rows.find((r) => r.id === id) : undefined;
      // Makers stay a guess until the votes are in
      return { id, title: e.title || 'Untitled', orders: e.orders, mine: e.owner === userId, ...(over && { maker: room.members.get(e.owner)?.name ?? 'Someone who left', best: row?.best ?? 0, funny: row?.funny ?? 0, points: row?.points ?? 0 }) };
    };
    const known = open ? room.order.filter((id) => this.entries.has(id)) : [];
    return {
      code: room.code, phase: room.phase, left: room.deadline ? Math.max(0, room.deadline - Date.now()) : null, round: room.round, minutes: room.minutes, wish: room.wish,
      theme: room.theme, twist: room.twist, host: room.host === userId, seats: SEATS, ordersPerRound: ORDERS,
      members: [...room.members.values()].map((m) => ({
        id: m.creatureId, name: m.name, preset: m.preset, colorVariant: m.colorVariant, builds: m.builds, host: m.userId === room.host, me: m.userId === userId, points: m.points, instinct: m.brain === 'instinct',
        state: room.phase === 'build' || room.phase === 'finish' ? (!m.entry ? 'watching' : m.busy ? 'working' : this.isDone(m) ? 'done' : 'thinking') : room.phase === 'vote' ? (m.ballot ? 'done' : 'thinking') : '',
      })),
      mine: me.entry && { id: me.entry.id, title: me.entry.title, version: me.entry.version, orders: me.entry.orders, busy: me.busy, note: me.note, done: this.isDone(me) },
      // During the reveal only what has already been on stage
      entries: (room.phase === 'reveal' ? known.slice(0, room.at + 1) : known).map(show), at: room.at, total: room.order.length,
      ballot: me.ballot, result: over && room.result ? { best: room.result.best, funny: room.result.funny } : null,
    };
  }

  // ── The entries. Their ids cannot be guessed and are not told to others before the reveal ──

  private entry(id: string) {
    const e = this.entries.get(id);
    if (!e?.shape) throw new NotFoundException('This is no longer on show');
    return e;
  }
  scene = (id: string) => { const e = this.entry(id); return { version: e.version, shape: e.version, place: {} }; };
  shape = (id: string) => this.entry(id).shape!;
  picture(id: string) { const e = this.entry(id); return (e.picture ??= this.builds.pictures({ parts: e.parts, place: {} }, ['front']).then(([p]) => p)); }
}
