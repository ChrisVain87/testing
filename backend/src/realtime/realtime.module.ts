import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CreaturesModule } from '../creatures/creatures.module';
import { SimulationModule } from '../simulation/simulation.module';
import { RealtimeGateway } from './realtime.gateway';

@Module({ imports: [AuthModule, CreaturesModule, SimulationModule], providers: [RealtimeGateway] })
export class RealtimeModule {}
