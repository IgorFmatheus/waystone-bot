import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  LabelBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type BaseMessageOptions,
} from 'discord.js';
import type { SheetResource } from '../../systems/core/system-adapter.js';
import { bar } from '../characters/panel.render.js';

export const RESOURCE_IDS = {
  pick: 'res/pick',
  step: 'res/step',
  undo: 'res/undo',
  type: 'res/type',
  value: 'res/value',
} as const;

export const VALUE_FIELD = 'value';

const ACCENT = 0xd9682b;
const STEPS = [-5, -1, 1, 5] as const;

export interface ResourceScreen {
  actorName: string;
  tableId: number;
  actorId: string;
  resources: SheetResource[];
  /** Índice do recurso escolhido em `resources`. */
  index: number;
  /** Quanto a última alteração desta tela mudou; o Desfazer aplica o contrário. */
  lastApplied?: number;
  notice?: string;
}

/** Tela Recursos, só para quem tocou: −5, −1, +1, +5, digitar valor e desfazer. */
export function resourceScreen(screen: ResourceScreen): BaseMessageOptions {
  const index = Math.min(Math.max(screen.index, 0), screen.resources.length - 1);
  const resource = screen.resources[index];
  const base = `${screen.tableId}/${screen.actorId}/${index}`;
  const lines = [screen.actorName, ''];
  if (resource) {
    lines.push(
      resource.max === undefined
        ? `**${resource.label}** ${resource.value}`
        : `**${resource.label}** ${resource.value} / ${resource.max}\n${bar(resource.value, resource.max)}`,
    );
  }
  if (screen.notice) lines.push('', screen.notice);

  const embed = new EmbedBuilder()
    .setColor(ACCENT)
    .setTitle('Recursos')
    .setDescription(lines.join('\n'))
    .setFooter({ text: 'Cada toque já atualiza a ficha no Foundry.' });
  const pick = new StringSelectMenuBuilder()
    .setCustomId(`${RESOURCE_IDS.pick}/${screen.tableId}/${screen.actorId}`)
    .setPlaceholder('Recurso')
    .addOptions(
      screen.resources.slice(0, 25).map((r, i) => ({
        label: r.label.slice(0, 100),
        value: String(i),
        default: i === index,
      })),
    );
  const steps = STEPS.map((delta) =>
    new ButtonBuilder()
      .setCustomId(`${RESOURCE_IDS.step}/${base}/${delta}`)
      .setLabel(delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`)
      .setStyle(delta > 0 ? ButtonStyle.Success : ButtonStyle.Danger),
  );
  const undoDelta = -(screen.lastApplied ?? 0);
  const more = [
    new ButtonBuilder()
      .setCustomId(`${RESOURCE_IDS.type}/${base}`)
      .setLabel('Digitar valor')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${RESOURCE_IDS.undo}/${base}/${undoDelta}`)
      .setLabel('Desfazer')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(undoDelta === 0),
  ];
  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(pick),
      new ActionRowBuilder<ButtonBuilder>().addComponents(steps),
      new ActionRowBuilder<ButtonBuilder>().addComponents(more),
    ],
  };
}

export function valueModal(
  screen: { tableId: number; actorId: string; index: number },
  label: string,
) {
  return new ModalBuilder()
    .setCustomId(`${RESOURCE_IDS.value}/${screen.tableId}/${screen.actorId}/${screen.index}`)
    .setTitle(label.slice(0, 45))
    .addLabelComponents(
      new LabelBuilder()
        .setLabel('Novo valor')
        .setTextInputComponent(
          new TextInputBuilder()
            .setCustomId(VALUE_FIELD)
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(7),
        ),
    );
}
