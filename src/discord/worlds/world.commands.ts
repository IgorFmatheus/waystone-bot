import { Injectable, Logger, UseInterceptors } from '@nestjs/common';
import { InteractionContextType, MessageFlags } from 'discord.js';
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
import { WorldRegistrationService } from '../../application/worlds/world-registration.service.js';
import { replyWithError } from '../interaction-errors.js';
import { InstanceAutocomplete } from './instance.autocomplete.js';
import {
  CANCEL_ID,
  CONFIRM_PREFIX,
  createdMessage,
  creatingMessage,
  previewMessage,
} from './world-add.messages.js';
import { WorldChannelsService } from './world-channels.service.js';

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

@Injectable()
@WorldCommand()
export class WorldCommands {
  private readonly logger = new Logger(WorldCommands.name);

  constructor(
    private readonly worlds: WorldRegistrationService,
    private readonly channels: WorldChannelsService,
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
}
