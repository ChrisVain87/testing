import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { WorldModule } from '../world/world.module';
import { LlmController } from './llm.controller';
import { LlmProcessor } from './llm.processor';
import { LlmService } from './llm.service';

@Module({
  imports: [BullModule.registerQueue({ name: 'plans' }), WorldModule],
  controllers: [LlmController],
  providers: [LlmService, LlmProcessor],
  exports: [LlmService, BullModule],
})
export class LlmModule {}
