import { Injectable, Logger } from '@nestjs/common';
import {
  InteractionContextType,
  MessageFlags,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js';
import {
  Button,
  type ButtonContext,
  ComponentParam,
  Context,
  SelectedStrings,
  SlashCommand,
  type SlashCommandContext,
  StringSelect,
  type StringSelectContext,
} from 'necord';
import { CharacterService } from '../../application/characters/character.service.js';
import { UserError } from '../../common/errors.js';
import type { TableRow } from '../../persistence/schema.js';
import { replyWithError } from '../interaction-errors.js';
import { CharacterContext } from './character-context.js';
import { CharacterThreadsService } from './character-threads.service.js';
import {
  descriptionMessage,
  ITEMS_TAB,
  itemsTab,
  PANEL_IDS,
  sheetMessage,
} from './panel.render.js';

const GUILD_ONLY = [InteractionContextType.Guild];

type GuildInteraction =
  | ChatInputCommandInteraction<'cached'>
  | ButtonInteraction<'cached'>
  | StringSelectMenuInteraction<'cached'>;

@Injectable()
export class CharacterCommands {
  private readonly logger = new Logger(CharacterCommands.name);

  constructor(
    private readonly characters: CharacterService,
    private readonly context: CharacterContext,
    private readonly threads: CharacterThreadsService,
  ) {}

  @SlashCommand({
    name: 'panel',
    description: 'Abre ou recria o painel do personagem',
    contexts: GUILD_ONLY,
  })
  async panel(@Context() [interaction]: SlashCommandContext) {
    try {
      if (!interaction.inCachedGuild()) throw new UserError('Use este comando em um servidor.');
      const { table, actorId } = await this.context.fromChannel(interaction);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const actor = await this.characters.assertCanView(
        table,
        actorId,
        interaction.user.id,
        this.context.who(interaction, table).isGm,
        { offline: true },
      );
      const thread = await this.threads.ensureThread(interaction.guild, table, actor);
      await interaction.editReply(`Painel de ${actor.name} em ${thread.toString()}.`);
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @SlashCommand({
    name: 'sheet',
    description: 'Mostra a ficha do personagem',
    contexts: GUILD_ONLY,
  })
  async sheet(@Context() [interaction]: SlashCommandContext) {
    try {
      if (!interaction.inCachedGuild()) throw new UserError('Use este comando em um servidor.');
      const { table, actorId } = await this.context.fromChannel(interaction);
      await this.replySheet(interaction, table, actorId, 0);
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @Button(`${PANEL_IDS.sheet}/:tableId/:actorId`)
  async sheetButton(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
  ) {
    await this.fromPanel(interaction, tableId, actorId, 0);
  }

  @Button(`${PANEL_IDS.items}/:tableId/:actorId`)
  async itemsButton(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
  ) {
    await this.fromPanel(interaction, tableId, actorId, ITEMS_TAB);
  }

  @StringSelect(`${PANEL_IDS.section}/:tableId/:actorId`)
  async section(
    @Context() [interaction]: StringSelectContext,
    @SelectedStrings() [tab]: string[],
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw new UserError('Use este menu no servidor.');
      const table = this.context.table(interaction, tableId);
      await this.characters.assertCanView(
        table,
        actorId,
        interaction.user.id,
        this.context.who(interaction, table).isGm,
        { offline: true },
      );
      const sheet = await this.characters.sheet(table, actorId);
      await interaction.update(sheetMessage(sheet, table.id, Number(tab)));
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @StringSelect(`${PANEL_IDS.describe}/:tableId/:actorId`)
  async describe(
    @Context() [interaction]: StringSelectContext,
    @SelectedStrings() [choice]: string[],
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw new UserError('Use este menu no servidor.');
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const table = this.context.table(interaction, tableId);
      await this.characters.assertCanView(
        table,
        actorId,
        interaction.user.id,
        this.context.who(interaction, table).isGm,
        { offline: true },
      );
      const sheet = await this.characters.sheet(table, actorId);
      await interaction.editReply(descriptionMessage(sheet, choice ?? ''));
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  private async fromPanel(
    interaction: ButtonInteraction,
    tableId: string,
    actorId: string,
    tab: number,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw new UserError('Use este botão no servidor.');
      const table = this.context.table(interaction, tableId);
      await this.replySheet(interaction, table, actorId, tab);
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  private async replySheet(
    interaction: GuildInteraction,
    table: TableRow,
    actorId: string,
    tab: number,
  ) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await this.characters.assertCanView(
      table,
      actorId,
      interaction.user.id,
      this.context.who(interaction, table).isGm,
      { offline: true },
    );
    const sheet = await this.characters.sheet(table, actorId);
    const index = tab === ITEMS_TAB ? itemsTab(sheet) : tab;
    await interaction.editReply(sheetMessage(sheet, table.id, index));
  }
}
