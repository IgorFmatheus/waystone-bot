import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  time,
  TimestampStyles,
  type BaseMessageOptions,
} from 'discord.js';
import type { HistoryFilter, HistoryPage } from '../../application/history/history.service.js';
import type { HistoryRow } from '../../persistence/schema.js';

export const HISTORY_ID = 'hist';

const ACCENT = 0xd9682b;
const MAX_DESCRIPTION = 4000;

function groupOf(row: HistoryRow): { key: string; title: string } {
  if (row.combatId) {
    const label = row.combatLabel ?? 'Combate';
    return {
      key: `${row.combatId}:${String(row.round ?? 0)}`,
      title: `${label} · rodada ${String(row.round ?? 0)}`,
    };
  }
  // fora de combate, uma sessão de jogo por dia
  const day = row.createdAt.toISOString().slice(0, 10);
  return { key: day, title: time(row.createdAt, TimestampStyles.LongDate) };
}

/** Linhas do histórico em ordem de acontecimento, com um título por combate e rodada, ou por dia. */
export function historyLines(rows: HistoryRow[]): string[] {
  const lines: string[] = [];
  let group = '';
  for (const row of [...rows].reverse()) {
    const { key, title } = groupOf(row);
    if (key !== group) {
      if (lines.length > 0) lines.push('');
      lines.push(`**${title}**`);
      group = key;
    }
    lines.push(`${time(row.createdAt, TimestampStyles.ShortTime)} ${row.text}`);
  }
  return lines;
}

/** Tela Histórico, só para quem tocou: filtro Combate atual ou Tudo, em páginas. */
export function historyMessage(
  target: { tableId: number; actorId: string },
  filter: HistoryFilter,
  page: HistoryPage,
): BaseMessageOptions {
  const base = `${HISTORY_ID}/${String(target.tableId)}/${target.actorId}`;
  const empty = filter === 'combat' ? 'Nenhum combate registrado ainda.' : 'Nada registrado ainda.';
  const lines = historyLines(page.rows);
  let description = lines.length > 0 ? lines.join('\n') : empty;
  if (description.length > MAX_DESCRIPTION) {
    description = `…\n${description.slice(description.length - MAX_DESCRIPTION + 2)}`;
  }
  const pages = Math.max(1, Math.ceil(page.total / page.pageSize));
  const embed = new EmbedBuilder()
    .setColor(ACCENT)
    .setTitle(`Histórico de ${page.actorName}`)
    .setDescription(description)
    .setFooter({ text: `Página ${String(page.page + 1)} de ${String(pages)}` });

  const filterButton = (value: HistoryFilter, label: string) =>
    new ButtonBuilder()
      .setCustomId(`${base}/${value}/0`)
      .setLabel(label)
      .setStyle(value === filter ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setDisabled(value === filter);
  const older = page.page + 1 < pages;
  const navigation = [
    new ButtonBuilder()
      .setCustomId(`${base}/${filter}/${String(page.page + 1)}`)
      .setLabel('Mais antigos')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!older),
    new ButtonBuilder()
      .setCustomId(`${base}/${filter}/${String(Math.max(0, page.page - 1))}/novos`)
      .setLabel('Mais novos')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page.page === 0),
  ];
  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        filterButton('combat', 'Combate atual'),
        filterButton('all', 'Tudo'),
      ),
      new ActionRowBuilder<ButtonBuilder>().addComponents(navigation),
    ],
  };
}
