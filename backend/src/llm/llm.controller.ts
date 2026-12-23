import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { LlmService, Provider, PROVIDERS } from './llm.service';

class ModelsDto {
  @IsIn(PROVIDERS)
  provider: Provider;

  @IsString()
  @MinLength(10)
  @MaxLength(500)
  apiKey: string;
}

@Controller('llm')
@UseGuards(JwtAuthGuard)
export class LlmController {
  constructor(private readonly llm: LlmService) {}

  @Post('models')
  @HttpCode(200)
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  models(@Body() dto: ModelsDto) {
    return this.llm.listModels(dto.provider, dto.apiKey);
  }
}
