import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { IsInt, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OptionalAuthGuard } from '../auth/guards/optional-auth.guard';
import { sendGlb } from '../build/build.controller';
import { BuildModule } from '../build/build.module';
import { SimulationModule } from '../simulation/simulation.module';
import { WorldModule } from '../world/world.module';
import { ContestService } from './contest.service';

class RatingDto {
  @IsInt()
  @Min(1)
  @Max(5)
  stars: number;
}
class ReasonDto {
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason: string;
}
interface Authed { user: { id: string } }
interface Maybe { user: { id: string } | null }

@Controller('contests')
export class ContestController {
  constructor(private readonly contests: ContestService) {}

  @Get('current')
  @UseGuards(OptionalAuthGuard)
  async current(@Req() req: Maybe) { return { contest: await this.contests.current(req.user?.id ?? null) }; }

  @Get('past')
  past() { return this.contests.past(); }

  @Post('current/entry')
  @UseGuards(JwtAuthGuard)
  async enter(@Req() req: Authed) { return { contest: await this.contests.enter(req.user.id) }; }

  @Delete('current/entry')
  @UseGuards(JwtAuthGuard)
  async withdraw(@Req() req: Authed) { return { contest: await this.contests.withdraw(req.user.id) }; }

  @Put('entries/:id/rating')
  @UseGuards(JwtAuthGuard)
  rate(@Req() req: Authed, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RatingDto) { return this.contests.rate(req.user.id, id, dto.stars); }

  @Post('entries/:id/report')
  @HttpCode(204)
  @UseGuards(JwtAuthGuard)
  report(@Req() req: Authed, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) { return this.contests.report(req.user.id, id, dto.reason); }

  @Get('entries/:id/scene')
  @SkipThrottle()
  scene(@Param('id', ParseUUIDPipe) id: string) { return this.contests.scene(id); }

  @Get('entries/:id/shape.glb')
  @SkipThrottle()
  async shape(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) { sendGlb(res, Buffer.from(await this.contests.shape(id)), 'public, max-age=86400'); }

  @Get('entries/:id/picture.png')
  async picture(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) { res.type('png').set('Cache-Control', 'public, max-age=86400').send(await this.contests.picture(id)); }

  @Get(':id')
  @UseGuards(OptionalAuthGuard)
  async one(@Req() req: Maybe, @Param('id', ParseUUIDPipe) id: string) { return { contest: await this.contests.one(id, req.user?.id ?? null) }; }
}

@Module({ imports: [BuildModule, SimulationModule, WorldModule], controllers: [ContestController], providers: [ContestService] })
export class ContestModule {}
