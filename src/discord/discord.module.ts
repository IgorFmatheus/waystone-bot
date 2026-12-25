import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IntentsBitField } from 'discord.js';
import { NecordModule } from 'necord';
import type { Env } from '../config/env.js';
import { ReadyListener } from './ready.listener.js';

@Module({
  imports: [
    NecordModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const devGuildId = config.get('DISCORD_DEV_GUILD_ID', { infer: true });
        return {
          token: config.get('DISCORD_TOKEN', { infer: true }),
          intents: [IntentsBitField.Flags.Guilds],
          // registra os comandos na hora no servidor de teste
          development: devGuildId ? [devGuildId] : false,
        };
      },
    }),
  ],
  providers: [ReadyListener],
})
export class DiscordModule {}
