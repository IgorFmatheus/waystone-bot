import { Injectable, Logger, UseInterceptors } from '@nestjs/common';
import {
  InteractionContextType,
  MessageFlags,
  type AutocompleteInteraction,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js';
import {
  AutocompleteInterceptor,
  Button,
  type ButtonContext,
  ComponentParam,
  Context,
  Options,
  SelectedStrings,
  SlashCommand,
  type SlashCommandContext,
  StringOption,
  StringSelect,
  type StringSelectContext,
} from 'necord';
import { ActionService } from '../../application/actions/action.service.js';
import { CharacterService } from '../../application/characters/character.service.js';
import { RollService } from '../../application/rolls/roll.service.js';
import { CharacterThreadsRepository } from '../../persistence/character-threads.repository.js';
import type { TableRow } from '../../persistence/schema.js';
import { CharacterContext, notInGuild } from '../characters/character-context.js';
import { PANEL_IDS } from '../characters/panel.render.js';
import { replyWithError } from '../interaction-errors.js';
import { RollPublisher } from '../rolls/roll-publisher.service.js';
import { ACTION_ID, actionsScreen } from './action.render.js';

/** Sugestões de `/action`: as ações do personagem do canal. */
@Injectable()
export class ActionAutocomplete extends AutocompleteInterceptor {
  private readonly logger = new Logger(ActionAutocomplete.name);

  constructor(
    private readonly context: CharacterContext,
    private readonly actions: ActionService,
  ) {
    super();
  }

  async transformOptions(interaction: AutocompleteInteraction) {
    let choices: { name: string; value: string }[] = [];
    try {
      if (interaction.inCachedGuild()) {
        const { table, actorId } = await this.context.fromChannel(interaction);
        const list = await this.actions.list(table, actorId, this.context.who(interaction, table));
        choices = list.map((a) => ({ name: a.label, value: a.id }));
      }
    } catch (error) {
      this.logger.debug(`Autocomplete sem sugestões: ${String(error)}`);
    }
    const typed = interaction.options.getFocused().toLowerCase();
    await interaction.respond(
      choices
        .filter((c) => c.name.toLowerCase().includes(typed))
        .map((c) => ({ name: c.name.slice(0, 100), value: c.value.slice(0, 100) }))
        .slice(0, 25),
    );
  }
}

class ActionOptions {
  @StringOption({
    name: 'action',
    description: 'Ação do sistema, como Teste de sangue; sem ela, abre a tela de ações',
    required: false,
    autocomplete: true,
  })
  action?: string;
}

type Reply =
  | ChatInputCommandInteraction<'cached'>
  | ButtonInteraction<'cached'>
  | StringSelectMenuInteraction<'cached'>;

/** Botão Ações do painel, `/action` e a tela de ações. */
@Injectable()
export class ActionCommands {
  private readonly logger = new Logger(ActionCommands.name);

  constructor(
    private readonly context: CharacterContext,
    private readonly characters: CharacterService,
    private readonly actions: ActionService,
    private readonly rolls: RollService,
    private readonly publisher: RollPublisher,
    private readonly threads: CharacterThreadsRepository,
  ) {}

  @UseInterceptors(ActionAutocomplete)
  @SlashCommand({
    name: 'action',
    description: 'Executa uma ação do sistema com o seu personagem',
    contexts: [InteractionContextType.Guild],
  })
  async command(@Context() [interaction]: SlashCommandContext, @Options() options: ActionOptions) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const { table, actorId } = await this.context.fromChannel(interaction);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await this.respond(interaction, table, actorId, options.action);
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @Button(`${PANEL_IDS.actions}/:tableId/:actorId`)
  async fromPanel(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await this.respond(interaction, table, actorId);
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @StringSelect(`${ACTION_ID}/:tableId/:actorId`)
  async choose(
    @Context() [interaction]: StringSelectContext,
    @SelectedStrings() [actionId = '']: string[],
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      await interaction.deferUpdate();
      await this.respond(interaction, table, actorId, actionId);
    } catch (error) {
      await replyWithError(interaction, error, this.logger, { keepMessage: true });
    }
  }

  /** Executa a ação, se houver, e mostra a tela com o resultado. */
  private async respond(interaction: Reply, table: TableRow, actorId: string, actionId?: string) {
    const who = this.context.who(interaction, table);
    const list = await this.actions.list(table, actorId, who);
    const actor = await this.characters.assertCanView(table, actorId, who.userId, who.isGm);
    const target = { tableId: table.id, actorId };
    if (!actionId) {
      await interaction.editReply(actionsScreen(actor.name, target, list));
      return;
    }
    const result = await this.actions.run(table, actorId, who, actionId);
    if (result.kind === 'done') {
      await interaction.editReply(actionsScreen(actor.name, target, list, result.text));
      return;
    }
    const mode = this.threads.findByActor(table.id, actorId)?.lastMode ?? 'publicroll';
    const outcome = await this.rolls.roll(table, actorId, who, { rollId: result.rollId }, mode);
    const published = await this.publisher.publish(interaction.guild, table, actorId, who, outcome);
    await interaction.editReply(
      actionsScreen(
        actor.name,
        target,
        list,
        published.summary,
        published.privateResult ? [published.privateResult] : [],
      ),
    );
  }
}
