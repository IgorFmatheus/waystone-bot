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
  IntegerOption,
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
import { CharacterService } from '../../application/characters/character.service.js';
import {
  ResourceService,
  type ResourceChange,
} from '../../application/resources/resource.service.js';
import type { Roller } from '../../application/rolls/roll.service.js';
import { UserError } from '../../common/errors.js';
import type { TableRow } from '../../persistence/schema.js';
import { CharacterContext, notInGuild } from '../characters/character-context.js';
import { PANEL_IDS } from '../characters/panel.render.js';
import { replyWithError } from '../interaction-errors.js';
import { ResourceAutocomplete } from './resource.autocomplete.js';
import { RESOURCE_IDS, resourceScreen, VALUE_FIELD, valueModal } from './resource.render.js';

class ResourceOptions {
  @StringOption({
    name: 'resource',
    description: 'Recurso, como pontos de vida; sem ele, abre a tela de recursos',
    required: false,
    autocomplete: true,
  })
  resource?: string;

  @IntegerOption({
    name: 'change',
    description: 'Quanto somar ou tirar, como -3 ou 2',
    required: false,
    min_value: -9999,
    max_value: 9999,
  })
  change?: number;
}

type Screen = ChatInputCommandInteraction<'cached'> | ButtonInteraction<'cached'>;

function describe(change: ResourceChange): string {
  const { resource, applied } = change;
  if (applied === 0) return `${resource.label} continua em ${resource.value}.`;
  const sign = applied > 0 ? '+' : '−';
  return `${resource.label}: ${change.before} → ${resource.value} (${sign}${Math.abs(applied)}).`;
}

@Injectable()
export class ResourceCommands {
  private readonly logger = new Logger(ResourceCommands.name);

  constructor(
    private readonly context: CharacterContext,
    private readonly characters: CharacterService,
    private readonly resources: ResourceService,
  ) {}

  @UseInterceptors(ResourceAutocomplete)
  @SlashCommand({
    name: 'resource',
    description: 'Altera um recurso do seu personagem, como pontos de vida',
    contexts: [InteractionContextType.Guild],
  })
  async resource(
    @Context() [interaction]: SlashCommandContext,
    @Options() options: ResourceOptions,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const { table, actorId } = await this.context.fromChannel(interaction);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const who = this.context.who(interaction, table);
      const list = await this.resources.list(table, actorId, who);
      const index = options.resource ? list.findIndex((r) => r.key === options.resource) : 0;
      if (index < 0) throw new UserError('Este recurso não existe na ficha.');
      const key = list[index]?.key;
      if (key && options.change !== undefined) {
        const change = await this.resources.change(table, actorId, who, key, options.change);
        await this.show(interaction, table, actorId, index, who, change);
      } else {
        await this.show(interaction, table, actorId, index, who);
      }
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @Button(`${PANEL_IDS.resources}/:tableId/:actorId`)
  async fromPanel(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await this.show(interaction, table, actorId, 0, this.context.who(interaction, table));
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @StringSelect(`${RESOURCE_IDS.pick}/:tableId/:actorId`)
  async pick(
    @Context() [interaction]: StringSelectContext,
    @SelectedStrings() [index = '0']: string[],
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
  ) {
    await this.onScreen(interaction, tableId, actorId, Number(index));
  }

  @Button(`${RESOURCE_IDS.step}/:tableId/:actorId/:index/:delta`)
  async step(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('index') index: string,
    @ComponentParam('delta') delta: string,
  ) {
    await this.onScreen(interaction, tableId, actorId, Number(index), Number(delta));
  }

  @Button(`${RESOURCE_IDS.undo}/:tableId/:actorId/:index/:delta`)
  async undo(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('index') index: string,
    @ComponentParam('delta') delta: string,
  ) {
    await this.onScreen(interaction, tableId, actorId, Number(index), Number(delta), true);
  }

  @Button(`${RESOURCE_IDS.type}/:tableId/:actorId/:index`)
  async type(
    @Context() [interaction]: ButtonContext,
    @ComponentParam('tableId') tableId: string,
    @ComponentParam('actorId') actorId: string,
    @ComponentParam('index') index: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      const list = await this.resources.list(table, actorId, this.context.who(interaction, table));
      const resource = list[Number(index)];
      if (!resource) throw new UserError('Este recurso não existe na ficha.');
      await interaction.showModal(
        valueModal({ tableId: table.id, actorId, index: Number(index) }, resource.label),
      );
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @Modal(`${RESOURCE_IDS.value}/:tableId/:actorId/:index`)
  async value(
    @Context() [interaction]: ModalContext,
    @ModalParam('tableId') tableId: string,
    @ModalParam('actorId') actorId: string,
    @ModalParam('index') index: string,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      const typed = interaction.fields.getTextInputValue(VALUE_FIELD).trim();
      if (!/^-?\d+$/.test(typed)) throw new UserError('Digite um número inteiro.');
      await this.deferModal(interaction);
      const who = this.context.who(interaction, table);
      const list = await this.resources.list(table, actorId, who);
      const key = list[Number(index)]?.key;
      if (!key) throw new UserError('Este recurso não existe na ficha.');
      const change = await this.resources.set(table, actorId, who, key, Number(typed));
      await this.show(interaction, table, actorId, Number(index), who, change);
    } catch (error) {
      await replyWithError(interaction, error, this.logger, { keepMessage: true });
    }
  }

  /** Ações dentro da tela: trocar de recurso, somar, tirar e desfazer. */
  private async onScreen(
    interaction: ButtonInteraction | StringSelectMenuInteraction,
    tableId: string,
    actorId: string,
    index: number,
    delta?: number,
    undo = false,
  ) {
    try {
      if (!interaction.inCachedGuild()) throw notInGuild();
      const table = this.context.table(interaction, tableId);
      await interaction.deferUpdate();
      const who = this.context.who(interaction, table);
      if (delta === undefined || !Number.isInteger(delta)) {
        await this.show(interaction, table, actorId, index, who);
        return;
      }
      const list = await this.resources.list(table, actorId, who);
      const key = list[index]?.key;
      if (!key) throw new UserError('Este recurso não existe na ficha.');
      const change = await this.resources.change(table, actorId, who, key, delta);
      await this.show(interaction, table, actorId, index, who, change, undo);
    } catch (error) {
      await replyWithError(interaction, error, this.logger, { keepMessage: true });
    }
  }

  /** Na tela de origem, o modal atualiza a própria mensagem; fora dela, responde à parte. */
  private async deferModal(interaction: ModalSubmitInteraction<'cached'>) {
    if (interaction.isFromMessage()) await interaction.deferUpdate();
    else await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  }

  private async show(
    interaction: Screen | ModalSubmitInteraction<'cached'> | StringSelectMenuInteraction<'cached'>,
    table: TableRow,
    actorId: string,
    index: number,
    who: Roller,
    change?: ResourceChange,
    undo = false,
  ) {
    const actor = await this.characters.assertCanView(table, actorId, who.userId, who.isGm);
    const resources = await this.resources.list(table, actorId, who);
    await interaction.editReply(
      resourceScreen({
        actorName: actor.name,
        tableId: table.id,
        actorId,
        resources,
        index,
        ...(change && !undo ? { lastApplied: change.applied } : {}),
        ...(change ? { notice: undo ? `Desfeito. ${describe(change)}` : describe(change) } : {}),
      }),
    );
  }
}
