import {
  ActionRowBuilder,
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
} as const;

const ACCENT = 0xd9682b;
const BAR_SIZE = 10;
const MAX_DESCRIPTION = 4000;
const MAX_FIELDS = 25;
const MAX_BOXES = 20;

/** Barra em texto, como no protótipo: ▰▰▰▰▰▰▰▱▱▱. */
export function bar(value: number, max: number): string {
  if (max <= 0) return '▱'.repeat(BAR_SIZE);
  const filled = Math.round((Math.min(Math.max(value, 0), max) / max) * BAR_SIZE);
  return '▰'.repeat(filled) + '▱'.repeat(BAR_SIZE - filled);
}

/**
 * Caixinhas das fichas de World of Darkness: ■ marcada, ◪ meio marcada (dano superficial,
 * Mancha) e □ vazia, como ■■□□□ para Fome 2 ou □□□◪■ para Vitalidade com dano.
 */
export function boxes(max: number, track: NonNullable<SheetResource['track']>): string {
  const size = Math.min(Math.max(max, 0), MAX_BOXES);
  const fit = (n: number | undefined, room: number) => Math.min(Math.max(n ?? 0, 0), room);
  const lead = fit(track.lead, size);
  const tail = fit(track.tail, size - lead);
  const half = fit(track.half, size - lead - tail);
  return (
    '■'.repeat(lead) + '□'.repeat(size - lead - half - tail) + '◪'.repeat(half) + '■'.repeat(tail)
  );
}

export function resourceLines(resources: SheetResource[]): string[] {
  return resources.map((r) => {
    const gauge = r.max === undefined ? '' : r.track ? boxes(r.max, r.track) : bar(r.value, r.max);
    const line =
      r.max === undefined
        ? `**${r.label}** ${r.value}`
        : `**${r.label}** ${r.value} / ${r.max}\n${gauge}`;
    return r.detail ? `${line} ${r.detail}` : line;
  });
}

/** Aviso de mundo fechado, com a hora relativa da cópia, como "há 2 horas". */
export function offlineNotice(savedAt: Date): string {
  return `Mundo offline: dados da ficha salva ${time(savedAt, TimestampStyles.RelativeTime)}`;
}

/** Só URLs públicas aparecem no Discord; caminhos do Foundry ficam de fora. */
function publicImage(img: string | undefined): string | undefined {
  return img?.startsWith('https://') ? img : undefined;
}

/** Painel fixado no tópico: recursos e os botões de acesso. */
export function panelMessage(panel: PanelData): BaseMessageOptions {
  const { sheet, table } = panel;
  const lines = [
    ...(sheet.subtitle ? [sheet.subtitle] : []),
    panel.online || !sheet.savedAt ? 'Mundo online' : offlineNotice(sheet.savedAt),
  ];
  if (sheet.resources.length > 0) lines.push('', ...resourceLines(sheet.resources));

  const embed = new EmbedBuilder()
    .setColor(sheet.color ?? ACCENT)
    .setTitle(sheet.name)
    .setDescription(lines.join('\n').slice(0, MAX_DESCRIPTION));
  const image = publicImage(sheet.img);
  if (image) embed.setThumbnail(image);
  // o resumo no formato da ficha do sistema, com colunas lado a lado
  for (const block of (sheet.overview ?? []).slice(0, MAX_FIELDS)) {
    embed.addFields({
      name: block.label.slice(0, 256),
      value: block.text.slice(0, 1024) || '—',
      inline: block.inline ?? false,
    });
  }
  if (panel.lastRoll) {
    embed.setFooter({
      text: `Última rolagem: ${panel.lastRoll.total} em ${panel.lastRoll.formula}`,
    });
  }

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
  view.push(button(PANEL_IDS.sheet, 'Ficha'));
  if (panel.capabilities.includes('items') && sheet.sections.length > 0) {
    view.push(button(PANEL_IDS.items, 'Itens'));
  }
  view.push(button(PANEL_IDS.history, 'Histórico'));
  // o Foundry desenha a ficha na hora, então precisa do mundo aberto
  if (panel.capabilities.includes('sheetImage')) {
    view.push(action(PANEL_IDS.foundry, 'Ver no Foundry'));
  }
  return {
    embeds: [embed],
    components: [play, view]
      .filter((row) => row.length > 0)
      .map((row) => new ActionRowBuilder<ButtonBuilder>().addComponents(row)),
  };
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
  return {
    embeds: [embed],
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select), ...rolls],
  };
}

/** Igual a `ROLL_IDS.fromSheet`; fica aqui para a ficha não depender da tela de rolagem. */
export const SHEET_ROLL_ID = 'roll/sheet';

/** Aba que o botão Itens abre: a primeira seção, se houver. */
export const ITEMS_TAB = 1;
