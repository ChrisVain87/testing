import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { raw } from 'express';
import { gzipSync } from 'zlib';
import { BuildService, MAX_FILE } from './build.service';
import { LANDSCAPE, SHELF } from './models';
import { SPECIES } from './species';

interface Authed { user: { id: string } }

class RequestDto {
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  text: string;

  /** How many times the model looks at its own work */
  @IsInt()
  @Min(0)
  @Max(2)
  reviews: number;

  /** Let a crew of helpers do it, instead of one builder */
  @IsOptional()
  @IsBoolean()
  crew?: boolean;
}
class ArrangeDto {
  /** Moved by, in units */
  @IsOptional() @IsArray() p?: number[];
  /** Turned by, in degrees */
  @IsOptional() @IsArray() r?: number[];
  @IsOptional() @IsArray() s?: number[];
  @IsOptional() @IsString() @MaxLength(20) c?: string;
}
class AddDto {
  @IsOptional() @IsString() @MaxLength(30) shelf?: string;
  @IsOptional() @IsUUID() asset?: string;
}
class RemixDto {
  @IsUUID() plotId: string;
}
class RemixableDto {
  @IsBoolean() on: boolean;
}
class TitleDto {
  @IsString()
  @MaxLength(80)
  title: string;
}

@Controller('build')
@UseGuards(JwtAuthGuard)
export class BuildController {
  constructor(private readonly builds: BuildService) {}

  @Get()
  mine(@Req() req: Authed) { return this.builds.view(req.user.id); }

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  request(@Req() req: Authed, @Body() dto: RequestDto) { return this.builds.request(req.user.id, dto.text, dto.reviews, dto.crew ?? false); }

  @Get('runs')
  runs(@Req() req: Authed) { return this.builds.runs(req.user.id); }

  @Get('runs/:id')
  run(@Req() req: Authed, @Param('id', ParseUUIDPipe) id: string) { return this.builds.run(req.user.id, id); }

  @Post('stop')
  @HttpCode(204)
  stop(@Req() req: Authed) { return this.builds.stop(req.user.id); }

  @Post('parts')
  add(@Req() req: Authed, @Body() dto: AddDto) { return this.builds.add(req.user.id, dto); }

  @Post('parts/:name/copy')
  duplicate(@Req() req: Authed, @Param('name') name: string) { return this.builds.duplicate(req.user.id, name); }

  @Patch('parts/:name')
  arrange(@Req() req: Authed, @Param('name') name: string, @Body() dto: ArrangeDto) { return this.builds.arrange(req.user.id, name, dto); }

  @Delete('parts/:name')
  remove(@Req() req: Authed, @Param('name') name: string) { return this.builds.remove(req.user.id, name); }

  /** The body is the GLB itself; browsers convert other formats before sending. */
  @Post('files')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  upload(@Req() req: Authed & { body: unknown }, @Query('name') name = 'model') {
    if (!Buffer.isBuffer(req.body)) throw new BadRequestException('Send a GLB file');
    return this.builds.upload(req.user.id, req.body, String(name).slice(0, 120));
  }

  @Delete('files/:id')
  dropFile(@Req() req: Authed, @Param('id', ParseUUIDPipe) id: string) { return this.builds.dropAsset(req.user.id, id); }

  @Post('remix')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  remix(@Req() req: Authed, @Body() dto: RemixDto) { return this.builds.remix(req.user.id, dto.plotId); }

  @Patch('remixable')
  remixable(@Req() req: Authed, @Body() dto: RemixableDto) { return this.builds.setRemixable(req.user.id, dto.on); }

  @Get('likes')
  likes(@Req() req: Authed) { return this.builds.likedBy(req.user.id); }

  @Put('likes/:plotId')
  like(@Req() req: Authed, @Param('plotId', ParseUUIDPipe) id: string) { return this.builds.like(req.user.id, id, true); }

  @Delete('likes/:plotId')
  unlike(@Req() req: Authed, @Param('plotId', ParseUUIDPipe) id: string) { return this.builds.like(req.user.id, id, false); }

  @Post('undo')
  @HttpCode(200)
  undo(@Req() req: Authed) { return this.builds.undo(req.user.id); }

  @Patch()
  rename(@Req() req: Authed, @Body() dto: TitleDto) { return this.builds.rename(req.user.id, dto.title); }

  @Delete()
  clear(@Req() req: Authed) { return this.builds.clear(req.user.id); }
}

const SCENERY = gzipSync(LANDSCAPE);
const FOLK = gzipSync(SPECIES);
/** Stored gzipped, so pass it on as it is. */
export const sendGlb = (res: Response, zipped: Buffer, cache: string) =>
  void res.set({ 'Content-Type': 'model/gltf-binary', 'Content-Encoding': 'gzip', 'Cache-Control': cache }).send(zipped);
/** Reads an uploaded model into memory; everything else keeps the small default limit. */
export const readModel = raw({ type: 'model/gltf-binary', limit: MAX_FILE });

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

@Controller('plots')
export class PlotsController {
  constructor(private readonly builds: BuildService) {}

  @Get()
  gallery(@Query('sort') sort?: string) { return this.builds.gallery(sort === 'new' ? 'new' : 'loved'); }

  @Get('shelf')
  shelf() { return Object.keys(SHELF); }

  /** Trees, rocks and small buildings for the landscape, one node each. */
  @Get('landscape.glb')
  landscape(@Res() res: Response) { sendGlb(res, SCENERY, 'public, max-age=300'); }

  /** What the judge of a crew saw. The id cannot be guessed. */
  @Get('steps/:id/picture.png')
  async stepPicture(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) { res.type('png').set('Cache-Control', 'private, max-age=86400').send(await this.builds.stepPicture(id)); }

  /** The twelve species: a body and a pair of eyes each. */
  @Get('species.glb')
  species(@Res() res: Response) { sendGlb(res, FOLK, 'public, max-age=300'); }

  @Get('s/:slug')
  bySlug(@Param('slug') slug: string) { return this.builds.bySlug(slug); }

  @Get('s/:slug/picture.png')
  async picture(@Param('slug') slug: string, @Res() res: Response) {
    res.type('png').set('Cache-Control', 'public, max-age=60').send(await this.builds.picture(slug));
  }

  /** What a shared link opens: a card for chat apps and social media, then straight on to the plot. */
  @Get('s/:slug/share')
  async share(@Param('slug') slug: string, @Req() req: { protocol: string; headers: { host?: string } }, @Res() res: Response) {
    const p = await this.builds.bySlug(slug);
    const site = `${req.protocol}://${req.headers.host}`;
    const title = escape(p.title);
    const line = escape(`Made by ${p.owner} in Creature World.`);
    const image = escape(`${site}/api/plots/s/${p.slug}/picture.png`);
    res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<meta property="og:title" content="${title}"><meta property="og:description" content="${line}"><meta property="og:image" content="${image}">
<meta name="twitter:card" content="summary_large_image"><meta http-equiv="refresh" content="0;url=/?plot=${encodeURIComponent(p.slug)}"></head>
<body><a href="/?plot=${encodeURIComponent(p.slug)}">Visit ${title}</a></body></html>`);
  }

  @Get('files/:id')
  @SkipThrottle()
  async file(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    res.set({ 'Content-Type': 'model/gltf-binary', 'Cache-Control': 'public, max-age=31536000, immutable' }).send(Buffer.from(await this.builds.asset(id)));
  }

  @Get(':id/scene')
  @SkipThrottle()
  scene(@Param('id', ParseUUIDPipe) id: string) { return this.builds.scene(id); }

  @Get(':id/shape.glb')
  @SkipThrottle()
  async shape(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    sendGlb(res, Buffer.from(await this.builds.shape(id)), 'public, max-age=86400');
  }
}
