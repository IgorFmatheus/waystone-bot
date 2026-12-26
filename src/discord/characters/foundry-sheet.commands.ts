import { Injectable, Logger } from '@nestjs/common';
import { MessageFlags, type ButtonInteraction } from 'discord.js';
import { Button, type ButtonContext, ComponentParam, Context } from 'necord';
import { SheetImageService } from '../../application/characters/sheet-image.service.js';
import { replyWithError } from '../interaction-errors.js';
import { CharacterContext, notInGuild } from './character-context.js';
import { FOUNDRY_SHEET_IDS, foundrySheetMessage, NO_TAB } from './foundry-sheet.render.js';
import { PANEL_IDS } from './panel.render.js';

const TARGET = ':tableId/:actorId';

/** Botão Ver no Foundry do painel e as abas do print. */
@Injectable()
export class FoundrySheetCommands {
  private readonly logger = new Logger(FoundrySheetCommands.name);

  constructor(
    private readonly context: CharacterContext,
    private readonly images: SheetImageService,
  ) {}

  @Button(`${PANEL_IDS.foundry}/${TARGET}`)
  async fromPanel(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      // confere a mesa antes de responder, para o erro vir como aviso
      this.context.table(interaction, tableId);
      // o print leva alguns segundos
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await this.show(interaction, tableId, actorId);
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @Button(`${FOUNDRY_SHEET_IDS.tab}/${TARGET}/:tab`)
  async tab(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('tab') tab: string,
  ) {
    await this.switchTo(interaction, tableId, actorId, tab);
  }

  @Button(`${FOUNDRY_SHEET_IDS.refresh}/${TARGET}/:tab`)
  async refresh(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('tab') tab: string,
  ) {
    await this.switchTo(interaction, tableId, actorId, tab);
  }

  private async switchTo(
    interaction: ButtonInteraction,
    tableId: string,
    actorId: string,
    tab: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      await interaction.deferUpdate();
      await this.show(interaction, tableId, actorId, tab === NO_TAB ? undefined : tab);
    } catch (error) {
      await replyWithError(interaction, error, this.logger, { keepMessage: true });
    }
  }

  private async show(
    interaction: ButtonInteraction<'cached'>,
    tableId: string,
    actorId: string,
    tab?: string,
  ) {
    const table = this.context.table(interaction, tableId);
    const who = this.context.who(interaction, table);
    const image = await this.images.capture(table, actorId, who, tab);
    await interaction.editReply(foundrySheetMessage(image, { tableId: table.id, actorId }));
  }
}
