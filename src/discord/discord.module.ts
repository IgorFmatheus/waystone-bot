import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IntentsBitField, Partials } from 'discord.js';
import { NecordModule } from 'necord';
import { ApplicationModule } from '../application/application.module.js';
import { FoundryModule } from '../foundry/foundry.module.js';
import type { Env } from '../config/env.js';
import { PersistenceModule } from '../persistence/persistence.module.js';
import { ChatMirrorService } from './chat/chat-mirror.service.js';
import { HistoryCommands } from './characters/history.commands.js';
import { CharacterContext } from './characters/character-context.js';
import { CharacterThreadsService } from './characters/character-threads.service.js';
import { CharacterCommands } from './characters/character.commands.js';
import { PanelUpdater } from './characters/panel.updater.js';
import { ResourceAutocomplete } from './resources/resource.autocomplete.js';
import { ResourceCommands } from './resources/resource.commands.js';
import { WorldWatchService } from './worlds/world-watch.service.js';
import { ActionAutocomplete, ActionCommands } from './actions/action.commands.js';
import { FoundrySheetCommands } from './characters/foundry-sheet.commands.js';
import { PoolCommands } from './rolls/pool.commands.js';
import { RollAutocomplete } from './rolls/roll.autocomplete.js';
import { RollPublisher } from './rolls/roll-publisher.service.js';
import { RollCommands } from './rolls/roll.commands.js';
import { LinkDiscordService } from './links/link-discord.service.js';
import { LinkAutocomplete } from './links/link.autocomplete.js';
import { LinkCommands, PlayerCommands } from './links/link.commands.js';
import { ReadyListener } from './ready.listener.js';
import { GuildMembershipListener } from './worlds/guild-membership.listener.js';
import { InstanceAutocomplete } from './worlds/instance.autocomplete.js';
import { TableAutocomplete } from './worlds/table.autocomplete.js';
import { WorldChannelsService } from './worlds/world-channels.service.js';
import { WorldCommands } from './worlds/world.commands.js';

@Module({
  imports: [
    ApplicationModule,
    FoundryModule,
    PersistenceModule,
    NecordModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const devGuildId = config.get('DISCORD_DEV_GUILD_ID', { infer: true });
        return {
          token: config.get('DISCORD_TOKEN', { infer: true }),
          intents: [IntentsBitField.Flags.Guilds],
          // os convites respondidos por mensagem direta chegam por canais de DM fora do cache
          partials: [Partials.Channel],
          // registra os comandos na hora no servidor de teste
          development: devGuildId ? [devGuildId] : false,
        };
      },
    }),
  ],
  providers: [
    ReadyListener,
    GuildMembershipListener,
    WorldCommands,
    WorldChannelsService,
    InstanceAutocomplete,
    TableAutocomplete,
    LinkCommands,
    PlayerCommands,
    LinkDiscordService,
    LinkAutocomplete,
    CharacterCommands,
    CharacterThreadsService,
    PanelUpdater,
    CharacterContext,
    RollCommands,
    RollPublisher,
    ResourceCommands,
    ResourceAutocomplete,
    ChatMirrorService,
    RollAutocomplete,
    PoolCommands,
    FoundrySheetCommands,
    ActionCommands,
    ActionAutocomplete,
    WorldWatchService,
    HistoryCommands,
  ],
})
export class DiscordModule {}
