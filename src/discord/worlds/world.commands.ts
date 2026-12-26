import { Injectable, Logger, UseInterceptors } from '@nestjs/common';
import { InteractionContextType, MessageFlags, PermissionFlagsBits } from 'discord.js';
import {
  Button,
  type ButtonContext,
  ComponentParam,
  Context,
  createCommandGroupDecorator,
  Options,
  type SlashCommandContext,
  StringOption,
  Subcommand,
} from 'necord';
import { UserError } from '../../common/errors.js';
import { TableAdminService, type Requester } from '../../application/worlds/table-admin.service.js';
import { WorldRegistrationService } from '../../application/worlds/world-registration.service.js';
import { replyWithError } from '../interaction-errors.js';
import { InstanceAutocomplete } from './instance.autocomplete.js';
import { TableAutocomplete } from './table.autocomplete.js';
import {
  CANCEL_ID,
  CONFIRM_PREFIX,
  createdMessage,
  creatingMessage,
  previewMessage,
} from './world-add.messages.js';
import { WorldChannelsService } from './world-channels.service.js';
import { instancesMessage } from './world-instances.messages.js';
import {
  REMOVE_CANCEL_ID,
  REMOVE_CONFIRM_PREFIX,
  removalPrompt,
  removedMessage,
} from './world-remove.messages.js';

const WorldCommand = createCommandGroupDecorator({
  name: 'world',
  description: 'Mesas do Foundry neste servidor',
  contexts: [InteractionContextType.Guild],
});

class WorldAddOptions {
  @StringOption({
    name: 'instance',
    description: 'Instância do Foundry com o mundo ativo',
    required: true,
    autocomplete: true,
  })
  instance!: string;
}

class WorldRemoveOptions {
  @StringOption({
    name: 'table',
    description: 'Mesa a remover deste servidor',
    required: true,
    autocomplete: true,
  })
  table!: string;
}

@Injectable()
@WorldCommand()
export class WorldCommands {
  private readonly logger = new Logger(WorldCommands.name);

  constructor(
    private readonly worlds: WorldRegistrationService,
    private readonly channels: WorldChannelsService,
    private readonly tables: TableAdminService,
  ) {}

  @UseInterceptors(InstanceAutocomplete)
  @Subcommand({
    name: 'add',
    description: 'Cadastra o mundo ativo de uma instância neste servidor',
  })
  async add(
    @Context() [interaction]: SlashCommandContext,
    @Options() { instance }: WorldAddOptions,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw new UserError('Use este comando em um servidor.');
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const preview = await this.worlds.preview(interaction.guildId, interaction.user.id, instance);
      await interaction.editReply(previewMessage(preview));
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @Button(`${CONFIRM_PREFIX}/:instanceId/:worldId`)
  async confirm(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('instanceId') instanceId: string,
    @ComponentParam('worldId') worldId: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw new UserError('Use este comando em um servidor.');
      await interaction.deferUpdate();
      const { guild, user } = interaction;
      const preview = await this.worlds.confirm(guild.id, user.id, instanceId, worldId);
      this.channels.assertBotPermissions(guild);
      await interaction.editReply(creatingMessage(preview));

      const resources = await this.channels.create(guild, preview, user.id);
      try {
        const table = this.worlds.save(guild.id, user.id, preview, resources);
        this.logger.log(`Mesa ${table.worldTitle} (${instanceId}) criada no servidor ${guild.id}`);
        await interaction.editReply(createdMessage(table));
      } catch (error) {
        // outro cadastro do mesmo mundo terminou antes deste
        await this.channels.remove(guild, resources);
        throw error;
      }
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @Button(CANCEL_ID)
  async cancel(@Context() [interaction]: ButtonContext) {
    await interaction.update({ content: 'Cadastro cancelado.', embeds: [], components: [] });
  }

  @Subcommand({
    name: 'instances',
    description: 'Lista as instâncias em que você é mestre e o servidor de cada uma',
  })
  async instances(@Context() [interaction]: SlashCommandContext) {
    try {
      if (!interaction.inCachedGuild()) throw new UserError('Use este comando em um servidor.');
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const guilds = interaction.client.guilds.cache;
      await interaction.editReply(
        instancesMessage(
          this.worlds.overview(interaction.user.id),
          (id) => guilds.get(id)?.name,
          interaction.guildId,
        ),
      );
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @UseInterceptors(TableAutocomplete)
  @Subcommand({
    name: 'remove',
    description: 'Remove uma mesa deste servidor, sem alterar o Foundry',
  })
  async remove(
    @Context() [interaction]: SlashCommandContext,
    @Options() { table }: WorldRemoveOptions,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw new UserError('Use este comando em um servidor.');
      const found = this.tables.findForRemoval(requester(interaction), Number(table));
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await interaction.editReply(removalPrompt(found));
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @Button(`${REMOVE_CONFIRM_PREFIX}/:tableId`)
  async confirmRemove(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw new UserError('Use este comando em um servidor.');
      await interaction.deferUpdate();
      const table = this.tables.findForRemoval(requester(interaction), Number(tableId));
      await this.channels.archive(interaction.guild, table);
      this.tables.remove(table);
      this.logger.log(
        `Mesa ${table.worldTitle} (${table.instanceId}) removida do servidor ${table.guildId}`,
      );
      await interaction.editReply(removedMessage(table));
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @Button(REMOVE_CANCEL_ID)
  async cancelRemove(@Context() [interaction]: ButtonContext) {
    await interaction.update({ content: 'Remoção cancelada.', embeds: [], components: [] });
  }
}

function requester(interaction: {
  guildId: string;
  user: { id: string };
  memberPermissions: { has: (p: bigint) => boolean } | null;
}): Requester {
  return {
    guildId: interaction.guildId,
    userId: interaction.user.id,
    isServerAdmin: interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ?? false,
  };
}
