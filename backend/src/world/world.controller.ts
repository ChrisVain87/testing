import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, Max, Min } from 'class-validator';
import { PrismaService } from '../database/prisma.service';
import { WorldService } from './world.service';

const EDGE = 30_000_000; // tiles stay inside a 32-bit int

class ChunksDto {
  /** Flat list: x0, y0, x1, y1, ... */
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(64)
  @IsInt({ each: true })
  @Min(-EDGE, { each: true })
  @Max(EDGE, { each: true })
  at: number[];
}

/** Public on purpose: the landing page is a live window on the world. */
@Controller('world')
export class WorldController {
  constructor(private readonly world: WorldService, private readonly prisma: PrismaService) {}

  @Post('chunks')
  @HttpCode(200)
  async chunks(@Body() { at }: ChunksDto) {
    const jobs: ReturnType<WorldService['getChunk']>[] = [];
    for (let i = 0; i + 1 < at.length; i += 2) jobs.push(this.world.getChunk(at[i], at[i + 1]));
    return Promise.all(jobs);
  }

  @Get('biomes')
  biomes() {
    return this.world.topBiomes(30);
  }

  @Get('events')
  events() {
    return this.prisma.worldEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 40 });
  }

  @Get('stats')
  async stats() {
    const [creatures, tiles, biomes, structures] = await Promise.all([
      this.prisma.creature.count(),
      this.prisma.tile.count(),
      this.prisma.biome.count(),
      this.prisma.structure.count(),
    ]);
    return { creatures, tiles, biomes, structures };
  }
}
