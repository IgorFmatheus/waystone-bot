import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
  time,
  TimestampStyles,
  type APIEmbedField,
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

/** Caixinhas em emoji, que o Discord pinta igual em todo aparelho. */
const BOX = { blood: '🟥', plain: '⬜', half: '🟧', empty: '🔲' } as const;

/**
 * Caixinhas das fichas de World of Darkness, como na Opção 1: 🟥 Fome ou dano agravado,
 * ⬜ ponto ativo, 🟧 dano superficial ou Mancha e 🔲 vazia. Fome 2 fica 🟥🟥🔲🔲🔲.
 */
export function boxes(max: number, track: NonNullable<SheetResource['track']>): string {
  const size = Math.min(Math.max(max, 0), MAX_BOXES);
  const fit = (n: number | undefined, room: number) => Math.min(Math.max(n ?? 0, 0), room);
  const lead = fit(track.lead, size);
  const tail = fit(track.tail, size - lead);
  const half = fit(track.half, size - lead - tail);
  return (
    (track.tone === 'blood' ? BOX.blood : BOX.plain).repeat(lead) +
    BOX.empty.repeat(size - lead - half - tail) +
    BOX.half.repeat(half) +
    BOX.blood.repeat(tail)
  );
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

/**
 * Recursos em duas colunas, como na Opção 1: Fome sobre Vitalidade e Humanidade sobre Força
 * de Vontade. São dois campos lado a lado, que o Discord abre em meia largura cada; com três,
 * a coluna vazia apertava as caixinhas, e a Humanidade quebrava a linha.
 */
function resourceFields(resources: SheetResource[]): APIEmbedField[] {
  const title = (r: SheetResource) =>
    `${r.label} ${amount(r, '/')}${r.detail ? ` · ${r.detail}` : ''}`;
  const column = (list: SheetResource[]): APIEmbedField | undefined => {
    const [first, ...rest] = list;
    if (!first) return undefined;
    const value = [gauge(first) || BLANK, ...rest.flatMap((r) => [`**${title(r)}**`, gauge(r)])]
      .filter((line) => line !== '')
      .join('\n');
    return { name: title(first).slice(0, 256), value: value.slice(0, 1024), inline: true };
  };
  return [
    column(resources.filter((_, i) => i % 2 === 0)),
    column(resources.filter((_, i) => i % 2 === 1)),
  ].filter((f): f is APIEmbedField => f !== undefined);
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
  // sistemas com resumo próprio, como Vampiro, seguem o desenho da ficha: recursos em campos
  const layout = sheet.overview !== undefined;
  const status = panel.online || !sheet.savedAt ? 'Mundo online' : offlineNotice(sheet.savedAt);
  const lines = [
    ...(sheet.subtitle ? [sheet.subtitle] : []),
    [status, ...(sheet.facts ?? [])].join(' · '),
  ];
  if (!layout && sheet.resources.length > 0) lines.push('', ...resourceLines(sheet.resources));

  const embed = new EmbedBuilder()
    .setColor(sheet.color ?? ACCENT)
    .setTitle(sheet.name)
    .setDescription(lines.join('\n').slice(0, MAX_DESCRIPTION));
  const image = panel.portrait ?? publicImage(sheet.img);
  if (image) embed.setThumbnail(image);
  const fields = layout ? resourceFields(sheet.resources) : [];
  for (const block of sheet.overview ?? []) {
    fields.push({
      name: block.label.slice(0, 256) || BLANK,
      value: block.text.slice(0, 1024) || BLANK,
      inline: block.inline ?? false,
    });
  }
  if (fields.length > 0) embed.addFields(fields.slice(0, MAX_FIELDS));
  if (panel.lastRoll) embed.setFooter({ text: lastRollText(panel) });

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
    embeds: [embed],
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
  return {
    embeds: [embed],
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select), ...rolls],
  };
}

/** Igual a `ROLL_IDS.fromSheet`; fica aqui para a ficha não depender da tela de rolagem. */
export const SHEET_ROLL_ID = 'roll/sheet';

/** Aba que o botão Itens abre: a primeira seção, se houver. */
export const ITEMS_TAB = 1;
