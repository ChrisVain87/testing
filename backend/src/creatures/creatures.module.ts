import { Module } from '@nestjs/common';
import { LlmModule } from '../llm/llm.module';
import { SimulationModule } from '../simulation/simulation.module';
import { WorldModule } from '../world/world.module';
import { CreaturesController } from './creatures.controller';
import { CreaturesService } from './creatures.service';

@Module({
  imports: [LlmModule, SimulationModule, WorldModule],
  controllers: [CreaturesController],
  providers: [CreaturesService],
  exports: [CreaturesService],
})
export class CreaturesModule {}
