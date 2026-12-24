import { Body, Controller, Get, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { BrainDto, CreateCreatureDto, UpdatePromptDto } from './creatures.dto';
import { CreaturesService } from './creatures.service';

interface Authed { user: { id: string } }

@Controller('creatures')
export class CreaturesController {
  constructor(private readonly creatures: CreaturesService) {}

  @Get('leaderboard')
  leaderboard() {
    return this.creatures.leaderboard();
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  create(@Req() req: Authed, @Body() dto: CreateCreatureDto) {
    return this.creatures.create(req.user.id, dto);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  mine(@Req() req: Authed) {
    return this.creatures.mine(req.user.id);
  }

  @Get('me/memories')
  @UseGuards(JwtAuthGuard)
  memories(@Req() req: Authed) {
    return this.creatures.memories(req.user.id);
  }

  @Patch('me/prompt')
  @UseGuards(JwtAuthGuard)
  prompt(@Req() req: Authed, @Body() dto: UpdatePromptDto) {
    return this.creatures.updatePrompt(req.user.id, dto.systemPrompt);
  }

  @Patch('me/brain')
  @UseGuards(JwtAuthGuard)
  brain(@Req() req: Authed, @Body() dto: BrainDto) {
    return this.creatures.updateBrain(req.user.id, dto);
  }
}
