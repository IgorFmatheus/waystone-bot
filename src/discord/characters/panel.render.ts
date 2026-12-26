import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
  time,
  TimestampStyles,
  type BaseMessageOptions,
} from 'discord.js';
import type { CharacterSheet, PanelData } from '../../application/characters/character.service.js';
import type { SheetResource } from '../../systems/core/system-adapter.js';
import { RESOURCES_FILE, resourcesImage, trackBoxes } from './resources.image.js';

export const PANEL_IDS = {
  roll: 'panel/roll',
  repeat: 'panel/repeat',
  resources: 'panel/resources',
  history: 'panel/history',
  actions: 'panel/actions',
  foundry: 'panel/foundry',
  sheet: 'panel/sheet',
  items: 'panel/items',
  section: 'sheet/section',
  describe: 'sheet/describe',
} as const;

const ACCENT = 0xd9682b;
const BAR_SIZE = 10;
const MAX_DESCRIPTION = 4000;
const MAX_FIELDS = 25;

/** Barra em texto, como no protótipo: ▰▰▰▰▰▰▰▱▱▱. */
export function bar(value: number, max: number): string {
  if (max <= 0) return '▱'.repeat(BAR_SIZE);
  const filled = Math.round((Math.min(Math.max(value, 0), max) / max) * BAR_SIZE);
  return '▰'.repeat(filled) + '▱'.repeat(BAR_SIZE - filled);
}

/**
 * Caixinhas em texto das fichas de World of Darkness, para as telas sem imagem: ■ marcada,
 * ◪ meio marcada (dano superficial, Mancha) e □ vazia, como ■■□□□ para Fome 2.
 */
export function boxes(max: number, track: NonNullable<SheetResource['track']>): string {
  return trackBoxes(max, track)
    .map((kind) => (kind === 'half' ? '◪' : kind === 'empty' ? '□' : '■'))
    .join('');
}

function gauge(r: SheetResource): string {
  if (r.max === undefined) return '';
  return r.track ? boxes(r.max, r.track) : bar(r.value, r.max);
}

/** "Vitalidade 4/5" no painel, "4 / 5" nas outras telas, ou "Humanidade 7" sem o máximo. */
function amount(r: SheetResource, separator = ' / '): string {
  return r.max === undefined || r.showMax === false
    ? String(r.value)
    : `${String(r.value)}${separator}${String(r.max)}`;
}

export function resourceLines(resources: SheetResource[]): string[] {
  return resources.map((r) => {
    const line =
      r.max === undefined
        ? `**${r.label}** ${amount(r)}`
        : `**${r.label}** ${amount(r)}\n${gauge(r)}`;
    return r.detail ? `${line} ${r.detail}` : line;
  });
}

/** Campo sem nome, para as colunas que seguem a primeira de uma seção. */
const BLANK = '\u200b';

/** Aviso de mundo fechado, com a hora relativa da cópia, como "há 2 horas". */
export function offlineNotice(savedAt: Date): string {
  return `Mundo offline: dados da ficha salva ${time(savedAt, TimestampStyles.RelativeTime)}`;
}

/** Só URLs públicas aparecem no Discord; caminhos do Foundry ficam de fora. */
function publicImage(img: string | undefined): string | undefined {
  return img?.startsWith('https://') ? img : undefined;
}

/**
 * Painel fixado no tópico: recursos e os botões de acesso. Sistemas com resumo próprio, como
 * Vampiro, seguem o desenho da ficha em dois cartões: o primeiro com o nome e os recursos
 * desenhados numa imagem, já que texto no Discord não tem cor; o segundo com as colunas.
 */
export function panelMessage(panel: PanelData): BaseMessageOptions & { attachments?: [] } {
  const { sheet, table } = panel;
  const layout = sheet.overview !== undefined;
  const status = panel.online || !sheet.savedAt ? 'Mundo online' : offlineNotice(sheet.savedAt);
  const lines = [
    ...(sheet.subtitle ? [sheet.subtitle] : []),
    [status, ...(sheet.facts ?? [])].join(' · '),
  ];
  const drawn = layout && sheet.resources.length > 0;
  if (!drawn && sheet.resources.length > 0) lines.push('', ...resourceLines(sheet.resources));

  const color = sheet.color ?? ACCENT;
  const header = new EmbedBuilder()
    .setColor(color)
    .setTitle(sheet.name)
    .setDescription(lines.join('\n').slice(0, MAX_DESCRIPTION));
  const image = panel.portrait ?? publicImage(sheet.img);
  if (image) header.setThumbnail(image);
  if (drawn) header.setImage(`attachment://${RESOURCES_FILE}`);
  const fields = (sheet.overview ?? []).map((block) => ({
    name: block.label.slice(0, 256) || BLANK,
    value: block.text.slice(0, 1024) || BLANK,
    inline: block.inline ?? false,
  }));
  const body = layout && fields.length > 0 ? new EmbedBuilder().setColor(color) : header;
  if (fields.length > 0) body.addFields(fields.slice(0, MAX_FIELDS));
  if (panel.lastRoll) body.setFooter({ text: lastRollText(panel) });

  const target = `${table.id}/${sheet.actorId}`;
  const button = (id: string, label: string, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(`${id}/${target}`).setLabel(label).setStyle(style);
  // rolar e alterar recursos precisam do mundo aberto
  const action = (id: string, label: string, style = ButtonStyle.Secondary) =>
    button(id, label, style).setDisabled(!panel.online);

  const play: ButtonBuilder[] = [];
  if (panel.capabilities.includes('formulaRoll') || panel.capabilities.includes('dicePool')) {
    play.push(action(PANEL_IDS.roll, 'Rolar', ButtonStyle.Primary));
    if (panel.lastRoll) {
      play.push(action(PANEL_IDS.repeat, `Repetir ${panel.lastRoll.formula}`.slice(0, 80)));
    }
  }
  if (panel.capabilities.includes('actions')) play.push(action(PANEL_IDS.actions, 'Ações'));
  const view: ButtonBuilder[] = [];
  if (panel.capabilities.includes('resources') && sheet.resources.length > 0) {
    view.push(action(PANEL_IDS.resources, 'Recursos'));
  }
  // o resumo já mostra a ficha; a Ficha separada fica para os outros sistemas
  if (!layout) view.push(button(PANEL_IDS.sheet, 'Ficha'));
  if (panel.capabilities.includes('items') && sheet.sections.length > 0) {
    view.push(button(PANEL_IDS.items, 'Itens'));
  }
  view.push(button(PANEL_IDS.history, 'Histórico'));
  // o Foundry desenha a ficha na hora, então precisa do mundo aberto
  if (panel.capabilities.includes('sheetImage')) {
    view.push(action(PANEL_IDS.foundry, 'Ver como no Foundry'));
  }
  return {
    embeds: body === header ? [header] : [header, body],
    // a imagem é refeita a cada atualização e substitui a anterior
    ...(drawn
      ? {
          files: [new AttachmentBuilder(resourcesImage(sheet.resources), { name: RESOURCES_FILE })],
          attachments: [],
        }
      : {}),
    components: [play, view]
      .filter((row) => row.length > 0)
      .map((row) => new ActionRowBuilder<ButtonBuilder>().addComponents(row)),
  };
}

/** "Última rolagem: Carisma + Persuasão, dificuldade 3 · 4 sucessos", ou o total da fórmula. */
function lastRollText(panel: PanelData): string {
  const roll = panel.lastRoll;
  if (!roll) return '';
  if (panel.capabilities.includes('dicePool')) {
    const word = roll.total === 1 ? 'sucesso' : 'sucessos';
    return `Última rolagem: ${roll.formula} · ${String(roll.total)} ${word}`;
  }
  return `Última rolagem: ${String(roll.total)} em ${roll.formula}`;
}

/**
 * Ficha só para quem tocou, com uma aba por vez. A aba 0 são os recursos; as outras, as
 * seções do adaptador, como os itens por tipo no genérico.
 */
export function sheetMessage(
  sheet: CharacterSheet,
  tableId: number,
  tab: number,
): BaseMessageOptions {
  const tabs = ['Recursos', ...sheet.sections.map((s) => s.label)];
  const current = Math.min(Math.max(tab, 0), tabs.length - 1);
  const section = current === 0 ? undefined : sheet.sections[current - 1];
  const lines = section
    ? section.rows.map((r) => (r.value ? `**${r.label}** ${r.value}` : `**${r.label}**`))
    : resourceLines(sheet.resources);

  const embed = new EmbedBuilder()
    .setColor(ACCENT)
    .setTitle(`Ficha de ${sheet.name}`)
    .setDescription(
      [
        ...(sheet.savedAt ? [offlineNotice(sheet.savedAt), ''] : []),
        lines.length > 0 ? lines.join('\n') : 'Nada aqui.',
      ]
        .join('\n')
        .slice(0, MAX_DESCRIPTION),
    );
  const select = new StringSelectMenuBuilder()
    .setCustomId(`${PANEL_IDS.section}/${tableId}/${sheet.actorId}`)
    .setPlaceholder('Aba')
    .addOptions(
      tabs.slice(0, 25).map((label, i) => ({
        label: label.slice(0, 100),
        value: String(i),
        default: i === current,
      })),
    );
  // linhas com rolagem do perfil viram um menu, só com o mundo aberto
  const rollable = sheet.savedAt ? [] : (section?.rows ?? []).filter((r) => r.rollId);
  const rolls = rollable.length
    ? [
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(`${SHEET_ROLL_ID}/${tableId}/${sheet.actorId}`)
            .setPlaceholder('Rolar desta aba')
            .addOptions(
              rollable.slice(0, 25).map((r) => ({
                label: r.label.slice(0, 100),
                value: r.rollId ?? '',
                ...(r.value ? { description: r.value.slice(0, 100) } : {}),
              })),
            ),
        ),
      ]
    : [];
  // linhas com descrição, como poderes e vantagens, abrem o texto num menu à parte
  const described = (section?.rows ?? [])
    .map((r, index) => ({ r, index }))
    .filter(({ r }) => r.description);
  const descriptions = described.length
    ? [
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(`${PANEL_IDS.describe}/${tableId}/${sheet.actorId}`)
            .setPlaceholder('Ver descrição')
            .addOptions(
              described.slice(0, 25).map(({ r, index }) => ({
                label: rowName(r.label).slice(0, 100),
                value: `${String(current)}:${String(index)}`,
                description: (r.description ?? '').replace(/[*\n]+/g, ' ').slice(0, 100),
              })),
            ),
        ),
      ]
    : [];
  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select),
      ...rolls,
      ...descriptions,
    ],
  };
}

/** "↳ Fascínio" vira "Fascínio": a seta só faz sentido dentro da lista. */
function rowName(label: string): string {
  return label.replace(/^↳\s*/, '');
}

/** Descrição de uma linha da ficha, só para quem pediu; `choice` é "aba:linha". */
export function descriptionMessage(sheet: CharacterSheet, choice: string): BaseMessageOptions {
  const [tab = 0, index = 0] = choice.split(':').map(Number);
  const row = sheet.sections[tab - 1]?.rows[index];
  if (!row?.description) return { content: 'Esta descrição não está mais na ficha.' };
  const embed = new EmbedBuilder()
    .setColor(sheet.color ?? ACCENT)
    .setTitle(rowName(row.label).slice(0, 256))
    .setDescription(row.description.slice(0, MAX_DESCRIPTION));
  if (row.value) embed.setFooter({ text: row.value.slice(0, 2048) });
  return { embeds: [embed] };
}

/** A primeira aba com descrições, onde o botão Itens abre; sem nenhuma, a primeira seção. */
export function itemsTab(sheet: CharacterSheet): number {
  const index = sheet.sections.findIndex((s) => s.rows.some((r) => r.description));
  return index >= 0 ? index + 1 : 1;
}

/** Igual a `ROLL_IDS.fromSheet`; fica aqui para a ficha não depender da tela de rolagem. */
export const SHEET_ROLL_ID = 'roll/sheet';

/** Marca do botão Itens: abre a aba de `itemsTab`, que depende da ficha. */
export const ITEMS_TAB = -1;
