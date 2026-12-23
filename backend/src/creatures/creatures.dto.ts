import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { PROVIDERS } from '../llm/llm.service';
import { PRESETS } from './presets';

const BRAINS = [...PROVIDERS, 'instinct'];

export class BrainDto {
  @IsIn(BRAINS)
  provider: string;

  @IsOptional()
  @Matches(/^[\w.:\-/]{1,100}$/)
  model?: string;

  @IsOptional()
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  apiKey?: string;
}

export class CreateCreatureDto extends BrainDto {
  @IsString()
  @MaxLength(20)
  name: string;

  @IsIn(Object.keys(PRESETS))
  preset: string;

  @IsInt()
  @Min(0)
  @Max(4)
  colorVariant: number;

  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  systemPrompt: string;
}

export class UpdatePromptDto {
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  systemPrompt: string;
}
