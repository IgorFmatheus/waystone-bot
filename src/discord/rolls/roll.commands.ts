import { Injectable, Logger, UseInterceptors } from '@nestjs/common';
import {
  InteractionContextType,
  MessageFlags,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js';
import {
  Button,
  type ButtonContext,
  ComponentParam,
  Context,
  Modal,
  type ModalContext,
  ModalParam,
  Options,
  SelectedStrings,
  SlashCommand,
  type SlashCommandContext,
  StringOption,
  StringSelect,
  type StringSelectContext,
} from 'necord';
import { UserError } from '../../common/errors.js';
import { CharacterService } from '../../application/characters/character.service.js';
import {
  parseFavorite,
  RollService,
  type RollOutcome,
  type RollWhat,
} from '../../application/rolls/roll.service.js';
import type { RollMode } from '../../foundry/foundry-client.js';
import { CharacterThreadsRepository } from '../../persistence/character-threads.repository.js';
import type { TableRow } from '../../persistence/schema.js';
import { CharacterContext, notInGuild } from '../characters/character-context.js';
import { PANEL_IDS } from '../characters/panel.render.js';
import { replyWithError } from '../interaction-errors.js';
import { PoolCommands } from './pool.commands.js';
import { RollAutocomplete } from './roll.autocomplete.js';
import { RollPublisher, showPrivate } from './roll-publisher.service.js';
import {
  decodeDice,
  DEFAULT_ROLL,
  FORMULA_FIELD,
  formulaOf,
  formulaModal,
  isRollMode,
  MODES,
  parseState,
  ROLL_IDS,
  rollCard,
  rollScreen,
  type RollState,
} from './roll.render.js';

class RollOptions {
  @StringOption({
    name: 'formula',
    description: 'Fórmula, como 1d20 + 3, ou uma rolagem da lista; sem ela, abre a tela',
    required: false,
    autocomplete: true,
    max_length: 120,
  })
  formula?: string;

  @StringOption({
    name: 'mode',
    description: 'Quem vê o resultado',
    required: false,
    choices: Object.entries(MODES).map(([value, name]) => ({ name, value })),
  })
  mode?: string;
}

const STATE = ':dice/:faces/:bonus';

@Injectable()
export class RollCommands {
  private readonly logger = new Logger(RollCommands.name);

  constructor(
    private readonly context: CharacterContext,
    private readonly characters: CharacterService,
    private readonly rolls: RollService,
    private readonly publisher: RollPublisher,
    private readonly threads: CharacterThreadsRepository,
    private readonly pools: PoolCommands,
  ) {}

  @UseInterceptors(RollAutocomplete)
  @SlashCommand({
    name: 'roll',
    description: 'Faz uma rolagem com o seu personagem',
    contexts: [InteractionContextType.Guild],
  })
  async roll(@Context() [interaction]: SlashCommandContext, @Options() options: RollOptions) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const { table, actorId } = await this.context.fromChannel(interaction);
      const mode =
        options.mode && isRollMode(options.mode) ? options.mode : this.lastMode(table, actorId);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      if (options.formula) {
        const what = parseFavorite(options.formula) ?? options.formula;
        await this.rollAndReply(interaction, table, actorId, what, mode);
      } else if (this.usesPools(table)) {
        await this.pools.open(interaction, table, actorId, mode);
      } else {
        await this.showScreen(interaction, table, actorId, { ...DEFAULT_ROLL, mode });
      }
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @Button(`${PANEL_IDS.roll}/:tableId/:actorId`)
  async fromPanel(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const mode = this.lastMode(table, actorId);
      if (this.usesPools(table)) {
        await this.pools.open(interaction, table, actorId, mode);
      } else {
        await this.showScreen(interaction, table, actorId, { ...DEFAULT_ROLL, mode });
      }
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @Button(`${PANEL_IDS.repeat}/:tableId/:actorId`)
  async repeat(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const outcome = await this.rolls.repeat(table, actorId, this.context.who(interaction, table));
      await this.publishAndReply(interaction, table, actorId, outcome);
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @Button(`${ROLL_IDS.set}/:tableId/:actorId/${STATE}/:mode/:slot`)
  async change(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('dice') dice: string,
    @ComponentParam('faces') faces: string,
    @ComponentParam('bonus') bonus: string,
    @ComponentParam('mode') mode: string,
  ) {
    await this.updateScreen(
      interaction,
      tableId,
      actorId,
      parseState({ dice, faces, bonus, mode }),
    );
  }

  @StringSelect(`${ROLL_IDS.mode}/:tableId/:actorId/${STATE}`)
  async changeMode(
    @Context() [interaction]: StringSelectContext,
    @SelectedStrings() [mode = 'publicroll']: string[],
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('dice') dice: string,
    @ComponentParam('faces') faces: string,
    @ComponentParam('bonus') bonus: string,
  ) {
    await this.updateScreen(
      interaction,
      tableId,
      actorId,
      parseState({ dice, faces, bonus, mode }),
    );
  }

  @Button(`${ROLL_IDS.go}/:tableId/:actorId/${STATE}/:mode`)
  async go(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('dice') dice: string,
    @ComponentParam('faces') faces: string,
    @ComponentParam('bonus') bonus: string,
    @ComponentParam('mode') mode: string,
  ) {
    const state = parseState({ dice, faces, bonus, mode });
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      await interaction.deferUpdate();
      const outcome = await this.rolls.roll(
        table,
        actorId,
        this.context.who(interaction, table),
        formulaOf(state),
        state.mode,
      );
      const published = await this.publisher.publish(
        interaction.guild,
        table,
        actorId,
        this.context.who(interaction, table),
        outcome,
      );
      const screen = rollScreen(
        outcome.actorName,
        { tableId: table.id, actorId },
        state,
        published.summary,
        this.rolls.favorites(table, actorId),
      );
      await interaction.editReply(screen);
      await showPrivate(interaction, published);
    } catch (error) {
      await replyWithError(interaction, error, this.logger, { keepMessage: true });
    }
  }

  /** Favorita escolhida na tela Nova rolagem: rola na hora, no modo da tela. */
  @StringSelect(`${ROLL_IDS.favorite}/:tableId/:actorId/:mode`)
  async favorite(
    @Context() [interaction]: StringSelectContext,
    @SelectedStrings() [value = '']: string[],
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('mode') mode: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      const what = parseFavorite(value);
      if (what === undefined) throw new UserError('Escolha uma rolagem da lista.');
      const state: RollState = { ...DEFAULT_ROLL, mode: isRollMode(mode) ? mode : 'publicroll' };
      await interaction.deferUpdate();
      const outcome = await this.rolls.roll(
        table,
        actorId,
        this.context.who(interaction, table),
        what,
        state.mode,
      );
      const published = await this.publisher.publish(
        interaction.guild,
        table,
        actorId,
        this.context.who(interaction, table),
        outcome,
      );
      const screen = rollScreen(
        outcome.actorName,
        { tableId: table.id, actorId },
        state,
        published.summary,
        this.rolls.favorites(table, actorId),
      );
      await interaction.editReply(screen);
      await showPrivate(interaction, published);
    } catch (error) {
      await replyWithError(interaction, error, this.logger, { keepMessage: true });
    }
  }

  /** Linha da ficha com rolagem: rola no último modo usado pelo personagem. */
  @StringSelect(`${ROLL_IDS.fromSheet}/:tableId/:actorId`)
  async fromSheet(
    @Context() [interaction]: StringSelectContext,
    @SelectedStrings() [rollId = '']: string[],
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await this.rollAndReply(
        interaction,
        table,
        actorId,
        { rollId },
        this.lastMode(table, actorId),
      );
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @Button(`${ROLL_IDS.write}/:tableId/:actorId/:mode`)
  async write(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('mode') mode: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      await interaction.showModal(
        formulaModal({ tableId: table.id, actorId }, isRollMode(mode) ? mode : 'publicroll'),
      );
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @Modal(`${ROLL_IDS.formula}/:tableId/:actorId/:mode`)
  async formula(
    @Context() [interaction]: ModalContext,
    @ModalParam('tableId') tableId: string,
    @ModalParam('actorId') actorId: string,
    @ModalParam('mode') mode: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await this.rollAndReply(
        interaction,
        table,
        actorId,
        interaction.fields.getTextInputValue(FORMULA_FIELD),
        isRollMode(mode) ? mode : 'publicroll',
      );
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  /** Sistemas de parada, como Vampiro, abrem a tela Parada no lugar da de fórmula. */
  private usesPools(table: TableRow): boolean {
    return this.characters.adapter(table).capabilities().includes('dicePool');
  }

  private lastMode(table: TableRow, actorId: string): RollMode {
    return this.threads.findByActor(table.id, actorId)?.lastMode ?? 'publicroll';
  }

  private async showScreen(
    interaction: ChatInputCommandInteraction<'cached'> | ButtonInteraction<'cached'>,
    table: TableRow,
    actorId: string,
    state: RollState,
  ) {
    const who = this.context.who(interaction, table);
    const actor = await this.characters.assertCanView(table, actorId, who.userId, who.isGm);
    await interaction.editReply(
      rollScreen(
        actor.name,
        { tableId: table.id, actorId },
        state,
        undefined,
        this.rolls.favorites(table, actorId),
      ),
    );
  }

  private async updateScreen(
    interaction: ButtonInteraction | StringSelectMenuInteraction,
    tableId: string,
    actorId: string,
    state: RollState,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      const who = this.context.who(interaction, table);
      const actor = await this.characters.assertCanView(table, actorId, who.userId, who.isGm);
      await interaction.update(
        rollScreen(
          actor.name,
          { tableId: table.id, actorId },
          state,
          undefined,
          this.rolls.favorites(table, actorId),
        ),
      );
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  private async rollAndReply(
    interaction:
      | ChatInputCommandInteraction<'cached'>
      | ModalSubmitInteraction<'cached'>
      | StringSelectMenuInteraction<'cached'>,
    table: TableRow,
    actorId: string,
    what: RollWhat,
    mode: RollMode,
  ) {
    const outcome = await this.rolls.roll(
      table,
      actorId,
      this.context.who(interaction, table),
      what,
      mode,
    );
    await this.publishAndReply(interaction, table, actorId, outcome);
  }

  /**
   * Rerrolagem com Força de Vontade, pelo menu do cartão: os dados e a dificuldade vêm no ID,
   * e o cartão é trocado pelo novo resultado, sem o menu, já que só se rerrola uma vez.
   */
  @StringSelect(`${ROLL_IDS.willpower}/:tableId/:actorId/:mode/:difficulty/:basic/:hunger`)
  async willpower(
    @Context() [interaction]: StringSelectContext,
    @SelectedStrings() picks: string[],
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('mode') mode: string,
    @ComponentParam('difficulty') difficulty: string,
    @ComponentParam('basic') basic: string,
    @ComponentParam('hunger') hunger: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      await interaction.deferUpdate();
      const diff = Number(difficulty);
      const outcome = await this.rolls.reroll(
        table,
        actorId,
        this.context.who(interaction, table),
        {
          title: interaction.message.embeds[0]?.title ?? 'Rolagem',
          dice: {
            basic: decodeDice(basic),
            hunger: decodeDice(hunger),
            difficulty: Number.isInteger(diff) && diff >= 0 ? diff : 0,
            kind: 'pool',
            rerollable: true,
          },
          indices: picks.map(Number),
          mode: isRollMode(mode) ? mode : 'publicroll',
        },
      );
      await interaction.editReply({ ...rollCard(outcome), attachments: [], components: [] });
    } catch (error) {
      await replyWithError(interaction, error, this.logger, { keepMessage: true });
    }
  }

  private async publishAndReply(
    interaction:
      | ChatInputCommandInteraction<'cached'>
      | ModalSubmitInteraction<'cached'>
      | ButtonInteraction<'cached'>
      | StringSelectMenuInteraction<'cached'>,
    table: TableRow,
    actorId: string,
    outcome: RollOutcome,
  ) {
    const published = await this.publisher.publish(
      interaction.guild,
      table,
      actorId,
      this.context.who(interaction, table),
      outcome,
    );
    await interaction.editReply({
      content: published.summary,
      embeds: [],
      ...published.privateResult,
    });
  }
}
