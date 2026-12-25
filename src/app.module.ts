import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnv } from './config/env.js';
import { DiscordModule } from './discord/discord.module.js';
import { FoundryModule } from './foundry/foundry.module.js';
import { SystemsModule } from './systems/systems.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }),
    DiscordModule,
    FoundryModule,
    SystemsModule,
  ],
})
export class AppModule {}
