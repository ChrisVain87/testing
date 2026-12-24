import { Module } from '@nestjs/common';
import { WorldModule } from '../world/world.module';
import { SimulationService } from './simulation.service';

@Module({ imports: [WorldModule], providers: [SimulationService], exports: [SimulationService] })
export class SimulationModule {}
