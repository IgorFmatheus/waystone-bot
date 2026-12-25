import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IntentsBitField } from 'discord.js';
import { NecordModule } from 'necord';
import { ApplicationModule } from '../application/application.module.js';
import type { Env } from '../config/env.js';
import { ReadyListener } from './ready.listener.js';
import { InstanceAutocomplete } from './worlds/instance.autocomplete.js';
import { WorldChannelsService } from './worlds/world-channels.service.js';
import { WorldCommands } from './worlds/world.commands.js';

@Module({
  imports: [
    ApplicationModule,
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
  providers: [ReadyListener, WorldCommands, WorldChannelsService, InstanceAutocomplete],
})
export class DiscordModule {}
