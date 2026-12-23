import { BullModule } from '@nestjs/bullmq';
import { MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common';
import { LlmModule } from '../llm/llm.module';
import { SimulationModule } from '../simulation/simulation.module';
import { WorldModule } from '../world/world.module';
import { BuildController, PlotsController, readModel } from './build.controller';
import { BuildProcessor } from './build.processor';
import { BuildService } from './build.service';

@Module({
  imports: [BullModule.registerQueue({ name: 'builds' }), LlmModule, SimulationModule, WorldModule],
  controllers: [BuildController, PlotsController],
  providers: [BuildService, BuildProcessor],
  exports: [BuildService],
})
export class BuildModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(readModel).forRoutes({ path: 'build/files', method: RequestMethod.POST });
  }
}
