import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  time,
  TimestampStyles,
  type BaseMessageOptions,
} from 'discord.js';
import type { SheetImage } from '../../application/characters/sheet-image.service.js';

export const FOUNDRY_SHEET_IDS = {
  tab: 'fsheet/tab',
  refresh: 'fsheet/refresh',
} as const;

/** Aba nos IDs quando o sistema não lista abas. */
export const NO_TAB = '-';

const FILE = 'ficha.png';
const ACCENT = 0xd9682b;
const PER_ROW = 5;

/** Print da ficha, só para quem tocou, com as abas e o Atualizar em botões. */
export function foundrySheetMessage(
  image: SheetImage,
  target: { tableId: number; actorId: string },
  now = new Date(),
): BaseMessageOptions & { attachments: [] } {
  const current = image.tab?.id ?? NO_TAB;
  const embed = new EmbedBuilder()
    .setColor(ACCENT)
    .setTitle(`Ficha de ${image.actorName} no Foundry`.slice(0, 256))
    .setDescription(
      `${image.tab ? `Aba ${image.tab.label}, ` : ''}desenhada pelo Foundry ${time(now, TimestampStyles.RelativeTime)}. A imagem não é clicável: use os botões do painel para rolar.`,
    )
    .setImage(`attachment://${FILE}`);
  const id = (prefix: string, tab: string) =>
    `${prefix}/${String(target.tableId)}/${target.actorId}/${tab}`;
  const tabButtons = image.tabs.map((t) =>
    new ButtonBuilder()
      .setCustomId(id(FOUNDRY_SHEET_IDS.tab, t.id))
      .setLabel(t.label.slice(0, 80))
      .setStyle(t.id === current ? ButtonStyle.Primary : ButtonStyle.Secondary),
  );
  const refresh = new ButtonBuilder()
    .setCustomId(id(FOUNDRY_SHEET_IDS.refresh, current))
    .setLabel('Atualizar')
    .setStyle(ButtonStyle.Secondary);
  const rows: ButtonBuilder[][] = [];
  for (let i = 0; i < tabButtons.length && rows.length < 4; i += PER_ROW) {
    rows.push(tabButtons.slice(i, i + PER_ROW));
  }
  rows.push([refresh]);
  return {
    embeds: [embed],
    files: [new AttachmentBuilder(image.png, { name: FILE })],
    // troca o print anterior, em vez de juntar os dois na mensagem
    attachments: [],
    components: rows.map((row) => new ActionRowBuilder<ButtonBuilder>().addComponents(row)),
  };
}
