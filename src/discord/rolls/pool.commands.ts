import { Injectable, Logger } from '@nestjs/common';
import type {
  ButtonInteraction,
  ChatInputCommandInteraction,
  StringSelectMenuInteraction,
} from 'discord.js';
import {
  Button,
  type ButtonContext,
  ComponentParam,
  Context,
  SelectedStrings,
  StringSelect,
  type StringSelectContext,
} from 'necord';
import { CharacterService } from '../../application/characters/character.service.js';
import { RollService } from '../../application/rolls/roll.service.js';
import type { RollMode } from '../../foundry/foundry-client.js';
import { CharacterThreadsRepository } from '../../persistence/character-threads.repository.js';
import type { TableRow } from '../../persistence/schema.js';
import { decodePool, encodePool } from '../../systems/core/dice-pool.js';
import { CharacterContext, notInGuild } from '../characters/character-context.js';
import { replyWithError } from '../interaction-errors.js';
import { RollPublisher, showPrivate } from './roll-publisher.service.js';
import {
  defaultPool,
  parsePoolState,
  POOL_IDS,
  poolScreen,
  type PoolState,
} from './pool.render.js';

const TARGET = ':tableId/:actorId';

/** Tela Parada, para sistemas que rolam atributo + habilidade, como Vampiro. */
@Injectable()
export class PoolCommands {
  private readonly logger = new Logger(PoolCommands.name);

  constructor(
    private readonly context: CharacterContext,
    private readonly characters: CharacterService,
    private readonly rolls: RollService,
    private readonly publisher: RollPublisher,
    private readonly threads: CharacterThreadsRepository,
  ) {}

  /** Abre a tela já respondida com `deferReply`, partindo da última parada do personagem. */
  async open(
    interaction: ChatInputCommandInteraction<'cached'> | ButtonInteraction<'cached'>,
    table: TableRow,
    actorId: string,
    mode: RollMode,
  ) {
    const who = this.context.who(interaction, table);
    const actor = await this.characters.assertCanView(table, actorId, who.userId, who.isGm);
    const options = await this.characters.adapter(table).dicePool(actorId);
    const last = this.threads.findByActor(table.id, actorId)?.lastRollId;
    const previous = last ? decodePool(last) : undefined;
    // o Blood Surge gasta sangue: a tela abre com ele desligado, mesmo que a última o usasse
    const state: PoolState = previous
      ? { ...previous, surge: false, mode }
      : defaultPool(options, mode);
    await interaction.editReply(
      poolScreen(actor.name, { tableId: table.id, actorId }, options, state),
    );
  }

  @StringSelect(`${POOL_IDS.first}/${TARGET}/:second/:difficulty/:modifier/:surge/:mode`)
  async first(
    @Context() [interaction]: StringSelectContext,
    @SelectedStrings() [first = '']: string[],
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('second') second: string,
    @ComponentParam('difficulty') difficulty: string,
    @ComponentParam('modifier') modifier: string,
    @ComponentParam('surge') surge: string,
    @ComponentParam('mode') mode: string,
  ) {
    await this.update(interaction, tableId, actorId, {
      first,
      second,
      difficulty,
      modifier,
      surge,
      mode,
    });
  }

  @StringSelect(`${POOL_IDS.second}/${TARGET}/:first/:difficulty/:modifier/:surge/:mode`)
  async second(
    @Context() [interaction]: StringSelectContext,
    @SelectedStrings() [second = '-']: string[],
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('first') first: string,
    @ComponentParam('difficulty') difficulty: string,
    @ComponentParam('modifier') modifier: string,
    @ComponentParam('surge') surge: string,
    @ComponentParam('mode') mode: string,
  ) {
    await this.update(interaction, tableId, actorId, {
      first,
      second,
      difficulty,
      modifier,
      surge,
      mode,
    });
  }

  @Button(`${POOL_IDS.set}/${TARGET}/:first/:second/:difficulty/:modifier/:surge/:mode/:slot`)
  async set(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('first') first: string,
    @ComponentParam('second') second: string,
    @ComponentParam('difficulty') difficulty: string,
    @ComponentParam('modifier') modifier: string,
    @ComponentParam('surge') surge: string,
    @ComponentParam('mode') mode: string,
  ) {
    await this.update(interaction, tableId, actorId, {
      first,
      second,
      difficulty,
      modifier,
      surge,
      mode,
    });
  }

  @StringSelect(`${POOL_IDS.mode}/${TARGET}/:first/:second/:difficulty/:modifier/:surge`)
  async mode(
    @Context() [interaction]: StringSelectContext,
    @SelectedStrings() [mode = 'publicroll']: string[],
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('first') first: string,
    @ComponentParam('second') second: string,
    @ComponentParam('difficulty') difficulty: string,
    @ComponentParam('modifier') modifier: string,
    @ComponentParam('surge') surge: string,
  ) {
    await this.update(interaction, tableId, actorId, {
      first,
      second,
      difficulty,
      modifier,
      surge,
      mode,
    });
  }

  @Button(`${POOL_IDS.go}/${TARGET}/:first/:second/:difficulty/:modifier/:surge/:mode`)
  async go(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('first') first: string,
    @ComponentParam('second') second: string,
    @ComponentParam('difficulty') difficulty: string,
    @ComponentParam('modifier') modifier: string,
    @ComponentParam('surge') surge: string,
    @ComponentParam('mode') mode: string,
  ) {
    const state = parsePoolState({ first, second, difficulty, modifier, surge, mode });
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      await interaction.deferUpdate();
      const who = this.context.who(interaction, table);
      const outcome = await this.rolls.roll(
        table,
        actorId,
        who,
        { rollId: encodePool(state) },
        state.mode,
      );
      const published = await this.publisher.publish(
        interaction.guild,
        table,
        actorId,
        who,
        outcome,
      );
      const options = await this.characters.adapter(table).dicePool(actorId);
      const screen = poolScreen(
        outcome.actorName,
        { tableId: table.id, actorId },
        options,
        state,
        published.summary,
      );
      await interaction.editReply(screen);
      await showPrivate(interaction, published);
    } catch (error) {
      await replyWithError(interaction, error, this.logger, { keepMessage: true });
    }
  }

  private async update(
    interaction: ButtonInteraction | StringSelectMenuInteraction,
    tableId: string,
    actorId: string,
    params: Parameters<typeof parsePoolState>[0],
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      const who = this.context.who(interaction, table);
      const actor = await this.characters.assertCanView(table, actorId, who.userId, who.isGm);
      const options = await this.characters.adapter(table).dicePool(actorId);
      await interaction.update(
        poolScreen(actor.name, { tableId: table.id, actorId }, options, parsePoolState(params)),
      );
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }
}
