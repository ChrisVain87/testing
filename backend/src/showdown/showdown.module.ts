import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { IsBoolean, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength, MinLength } from 'class-validator';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { sendGlb } from '../build/build.controller';
import { BuildModule } from '../build/build.module';
import { LlmModule } from '../llm/llm.module';
import { SimulationModule } from '../simulation/simulation.module';
import { REACTIONS, ShowdownService } from './showdown.service';

class CodeDto { @IsString() @Length(5, 5) code: string; }
class SettingsDto {
  @IsOptional() @IsIn([3, 5, 8]) minutes?: number;
  @IsOptional() @IsString() @MaxLength(90) theme?: string;
  @IsOptional() @IsBoolean() builds?: boolean;
}
class OrderDto { @IsString() @MinLength(3) @MaxLength(400) text: string; }
class BallotDto {
  @IsOptional() @IsUUID() best: string | null;
  @IsOptional() @IsUUID() funny: string | null;
}
class ReactionDto { @IsIn(REACTIONS) kind: string; }
interface Authed { user: { id: string } }

@Controller('showdown')
@UseGuards(JwtAuthGuard)
export class ShowdownController {
  constructor(private readonly game: ShowdownService) {}

  @Get() mine(@Req() req: Authed) { return { game: this.game.mine(req.user.id) }; }
  @Post() @Throttle({ default: { limit: 10, ttl: 60_000 } }) async open(@Req() req: Authed) { return { game: await this.game.open(req.user.id) }; }
  /** Few attempts, so codes cannot be tried one by one */
  @Post('join') @Throttle({ default: { limit: 15, ttl: 60_000 } }) async join(@Req() req: Authed, @Body() dto: CodeDto) { return { game: await this.game.join(req.user.id, dto.code) }; }
  @Delete() @HttpCode(204) leave(@Req() req: Authed) { this.game.leave(req.user.id); }
  @Patch() settings(@Req() req: Authed, @Body() dto: SettingsDto) { return { game: this.game.settings(req.user.id, dto) }; }
  @Post('start') start(@Req() req: Authed) { return { game: this.game.start(req.user.id) }; }
  @Post('order') order(@Req() req: Authed, @Body() dto: OrderDto) { return { game: this.game.order(req.user.id, dto.text) }; }
  @Post('ready') ready(@Req() req: Authed) { return { game: this.game.ready(req.user.id) }; }
  @Put('vote') vote(@Req() req: Authed, @Body() dto: BallotDto) { return { game: this.game.vote(req.user.id, dto) }; }
  @Post('react') @HttpCode(204) react(@Req() req: Authed, @Body() dto: ReactionDto) { this.game.react(req.user.id, dto.kind); }
  @Post('keep') @HttpCode(204) keep(@Req() req: Authed) { return this.game.keep(req.user.id); }
}

@Controller('showdown/entries')
@SkipThrottle()
export class EntriesController {
  constructor(private readonly game: ShowdownService) {}
  @Get(':id/scene') scene(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) { res.set('Cache-Control', 'no-store'); return this.game.scene(id); }
  @Get(':id/shape.glb') shape(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) { sendGlb(res, this.game.shape(id), 'private, max-age=3600'); }
  @Get(':id/picture.png') async picture(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) { res.type('png').set('Cache-Control', 'private, max-age=3600').send(await this.game.picture(id)); }
}

@Module({ imports: [BuildModule, LlmModule, SimulationModule], controllers: [ShowdownController, EntriesController], providers: [ShowdownService] })
export class ShowdownModule {}
