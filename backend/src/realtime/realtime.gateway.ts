import { OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import { Interval } from '@nestjs/schedule';
import { ConnectedSocket, MessageBody, OnGatewayConnection, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { CreaturesService, publicView } from '../creatures/creatures.service';
import { PrismaService } from '../database/prisma.service';
import { Body, SimulationService } from '../simulation/simulation.service';
import { chunkOf } from '../world/terrain';

const MAX_VIEW = 11; // chunks per side
const room = (cx: number, cy: number) => `c:${cx},${cy}`;
const isInt = (v: unknown): v is number => Number.isInteger(v) && Math.abs(v as number) < 40_000_000;

/** Anonymous sockets are welcome as spectators; a token only adds your own creature's private feed. */
@WebSocketGateway({ cors: { origin: process.env.FRONTEND_URL ?? 'http://localhost:3001' }, maxHttpBufferSize: 10_000 })
export class RealtimeGateway implements OnGatewayConnection, OnApplicationShutdown {
  @WebSocketServer()
  private readonly server!: Server;
  /** Last chunk each creature was seen in, so rooms also hear about departures. */
  private readonly lastRoom = new Map<string, string>();

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly sim: SimulationService,
    private readonly creatures: CreaturesService,
  ) {}

  onApplicationShutdown() {
    this.server?.disconnectSockets(true);
  }

  async handleConnection(client: Socket) {
    const token = client.handshake.auth?.token;
    if (typeof token !== 'string') return;
    try {
      const { sub } = await this.jwt.verifyAsync(token, { secret: this.config.get('jwt.secret') });
      const creature = await this.prisma.creature.findFirst({
        where: { ownerId: sub, owner: { isBanned: false } }, select: { id: true },
      });
      if (creature) await client.join(`me:${creature.id}`);
    } catch {
      client.emit('auth:expired');
    }
  }

  @SubscribeMessage('view')
  view(@ConnectedSocket() client: Socket, @MessageBody() box: { x0: number; y0: number; x1: number; y1: number }) {
    if (!box || ![box.x0, box.y0, box.x1, box.y1].every(isInt)) return;
    const x1 = Math.min(box.x1, box.x0 + MAX_VIEW - 1);
    const y1 = Math.min(box.y1, box.y0 + MAX_VIEW - 1);
    const want = new Set<string>();
    for (let y = box.y0; y <= y1; y++) for (let x = box.x0; x <= x1; x++) want.add(room(x, y));
    for (const r of client.rooms) if (r.startsWith('c:') && !want.has(r)) client.leave(r);
    client.join([...want]);
    const present = [...this.sim.bodies.values()].filter((b) => want.has(room(chunkOf(b.x), chunkOf(b.y))));
    client.emit('creatures', present.map(publicView));
  }

  @OnEvent('sim.moves')
  moves(bodies: Body[]) {
    const byRoom = new Map<string, ReturnType<typeof publicView>[]>();
    for (const b of bodies) {
      const now = room(chunkOf(b.x), chunkOf(b.y));
      const view = publicView(b);
      for (const r of new Set([now, this.lastRoom.get(b.id) ?? now])) {
        if (!byRoom.has(r)) byRoom.set(r, []);
        byRoom.get(r)!.push(view);
      }
      this.lastRoom.set(b.id, now);
    }
    for (const [r, list] of byRoom) this.server.to(r).volatile.emit('creatures', list);
  }

  @Interval(1000)
  vitals() {
    if (!this.server) return;
    for (const name of this.server.sockets.adapter.rooms.keys()) {
      const body = name.startsWith('me:') && this.sim.bodies.get(name.slice(3));
      if (body) this.server.to(name).volatile.emit('me', this.creatures.vitals(body));
    }
  }

  @OnEvent('world.tiles')
  tiles(e: { cx: number; cy: number }) {
    this.server.to(room(e.cx, e.cy)).emit('tiles', e);
  }

  @OnEvent('world.structure')
  structure(e: { cx: number; cy: number }) {
    this.server.to(room(e.cx, e.cy)).emit('structure', e);
  }

  @OnEvent('world.plot')
  plot(e: { plot: { cx: number; cy: number } }) {
    this.server.to(room(e.plot.cx, e.plot.cy)).emit('plot', e);
  }

  @OnEvent('contest.changed')
  contest() {
    this.server.emit('contest');
  }

  @OnEvent('build.progress')
  progress({ creatureId, ...e }: { creatureId: string }) {
    this.server.to(`me:${creatureId}`).emit('build', e);
  }

  @OnEvent('showdown.state')
  showdown({ creatureId, state }: { creatureId: string; state: object }) {
    this.server.to(`me:${creatureId}`).emit('showdown', state);
  }

  @OnEvent('showdown.react')
  react({ creatureId, ...e }: { creatureId: string }) {
    this.server.to(`me:${creatureId}`).emit('react', e);
  }

  @OnEvent('sim.say')
  say(e: { id: string; x: number; y: number; text: string }) {
    this.server.to(room(chunkOf(e.x), chunkOf(e.y))).emit('say', { id: e.id, text: e.text });
  }

  @OnEvent('sim.fight')
  fight(e: { x: number; y: number }) {
    this.server.to(room(chunkOf(e.x), chunkOf(e.y))).emit('fight', e);
  }

  @OnEvent('sim.event')
  event(e: object) {
    this.server.emit('event', e);
  }

  @OnEvent('plan.ready')
  ready({ creatureId }: { creatureId: string }) {
    this.server.to(`me:${creatureId}`).emit('plan', { ok: true });
  }

  @OnEvent('plan.failed')
  failed({ creatureId, reason }: { creatureId: string; reason: string }) {
    this.server.to(`me:${creatureId}`).emit('plan', { ok: false, reason });
  }
}
