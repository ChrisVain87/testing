import { BullModule } from '@nestjs/bullmq';
import { Controller, Get, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { SkipThrottle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { BuildModule } from './build/build.module';
import { AuthModule } from './auth/auth.module';
import configuration from './config/configuration';
import { ContestModule } from './contest/contest.module';
import { CreaturesModule } from './creatures/creatures.module';
import { DatabaseModule } from './database/database.module';
import { LlmModule } from './llm/llm.module';
import { ModerationModule } from './moderation/moderation.module';
import { ShowdownModule } from './showdown/showdown.module';
import { RealtimeModule } from './realtime/realtime.module';

@Controller('health')
@SkipThrottle()
class HealthController {
  @Get()
  health() {
    return { ok: true };
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [configuration] }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    ScheduleModule.forRoot(),
    EventEmitterModule.forRoot(),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({ connection: config.getOrThrow('redis') }),
    }),
    DatabaseModule,
    AuthModule,
    LlmModule,
    CreaturesModule,
    BuildModule,
    ContestModule,
    ShowdownModule,
    RealtimeModule,
    ModerationModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
