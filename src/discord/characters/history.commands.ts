import { Injectable, Logger } from '@nestjs/common';
import { MessageFlags, type ButtonInteraction } from 'discord.js';
import { Button, type ButtonContext, ComponentParam, Context } from 'necord';
import { HistoryService, type HistoryFilter } from '../../application/history/history.service.js';
import { replyWithError } from '../interaction-errors.js';
import { CharacterContext, notInGuild } from './character-context.js';
import { HISTORY_ID, historyMessage } from './history.render.js';
import { PANEL_IDS } from './panel.render.js';

const PAGE = `${HISTORY_ID}/:tableId/:actorId/:filter/:page`;

/** Botão Histórico do painel e a navegação da tela, só para quem tocou. */
@Injectable()
export class HistoryCommands {
  private readonly logger = new Logger(HistoryCommands.name);

  constructor(
    private readonly context: CharacterContext,
    private readonly history: HistoryService,
  ) {}

  @Button(`${PANEL_IDS.history}/:tableId/:actorId`)
  async open(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
  ) {
    await this.show(interaction, tableId, actorId, 'all', 0, false);
  }

  @Button(PAGE)
  async navigate(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('filter') filter: string,
    @ComponentParam('page') page: string,
  ) {
    await this.show(interaction, tableId, actorId, filter, Number(page), true);
  }

  // o botão Mais novos leva um sufixo para não repetir o ID do filtro na primeira página
  @Button(`${PAGE}/novos`)
  async newer(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('filter') filter: string,
    @ComponentParam('page') page: string,
  ) {
    await this.show(interaction, tableId, actorId, filter, Number(page), true);
  }

  private async show(
    interaction: ButtonInteraction,
    tableId: string,
    actorId: string,
    filterParam: string,
    page: number,
    inPlace: boolean,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      if (inPlace) await interaction.deferUpdate();
      else await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const filter: HistoryFilter = filterParam === 'combat' ? 'combat' : 'all';
      const result = await this.history.page(
        table,
        actorId,
        this.context.who(interaction, table),
        filter,
        Number.isInteger(page) ? page : 0,
      );
      await interaction.editReply(historyMessage({ tableId: table.id, actorId }, filter, result));
    } catch (error) {
      await replyWithError(interaction, error, this.logger, { keepMessage: inPlace });
    }
  }
}
