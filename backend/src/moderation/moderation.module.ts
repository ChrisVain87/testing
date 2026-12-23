import { Body, Controller, HttpCode, Logger, Module, Post, Req, UseGuards } from '@nestjs/common';
import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PrismaService } from '../database/prisma.service';

class ReportDto {
  @IsUUID()
  creatureId: string;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}

@Controller('reports')
@UseGuards(JwtAuthGuard)
class ModerationController {
  private readonly logger = new Logger('Moderation');
  constructor(private readonly prisma: PrismaService) {}

  @Post()
  @HttpCode(204)
  async report(@Req() req: { user: { id: string } }, @Body() dto: ReportDto) {
    const key = { reporterId: req.user.id, creatureId: dto.creatureId };
    await this.prisma.moderationReport.upsert({
      where: { reporterId_creatureId: key }, update: { reason: dto.reason }, create: { ...key, reason: dto.reason },
    });
    const pending = await this.prisma.moderationReport.count({ where: { creatureId: dto.creatureId, status: 'pending' } });
    if (pending >= 5) this.logger.warn(`Creature ${dto.creatureId} has ${pending} open reports`);
  }
}

@Module({ controllers: [ModerationController] })
export class ModerationModule {}
