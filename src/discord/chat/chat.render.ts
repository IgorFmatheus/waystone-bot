import { AttachmentBuilder, EmbedBuilder } from 'discord.js';
import { truncate } from '../../common/html.js';
import type { RollMode } from '../../foundry/foundry-client.js';
import type { ChatView } from '../../systems/core/system-adapter.js';
import { DICE_FILE, diceImage } from '../rolls/dice.image.js';
import { diceLine, MODES, v5Headline } from '../rolls/roll.render.js';

const ROLL_COLOR = 0xd9682b;
const TEXT_COLOR = 0x4a4d57;
const MAX_TEXT = 3500;

/** Cartão de uma mensagem do chat do Foundry, como aparece no Discord. */
export function chatEmbed(view: ChatView, mode: RollMode): EmbedBuilder {
  const lines: string[] = [];
  if (view.text) lines.push(truncate(view.text, MAX_TEXT));
  if (view.summary) {
    if (lines.length > 0) lines.push('');
    lines.push(`**${view.summary}**`);
    for (const roll of view.rolls) {
      const dice = diceLine(roll.dice);
      if (dice) lines.push(dice);
    }
  } else {
    for (const roll of view.rolls) {
      if (lines.length > 0) lines.push('');
      lines.push(`**${roll.formula}** = **${String(roll.total)}**`);
      const dice = diceLine(roll.dice);
      if (dice) lines.push(dice);
    }
  }

  const embed = new EmbedBuilder()
    .setColor(view.rolls.length > 0 ? ROLL_COLOR : TEXT_COLOR)
    .setAuthor({ name: view.author.slice(0, 256) });
  if (view.title) embed.setTitle(view.title.slice(0, 256));
  if (lines.length > 0) embed.setDescription(lines.join('\n'));
  if (mode !== 'publicroll') embed.setFooter({ text: MODES[mode].split(':')[0] ?? '' });
  return embed;
}

/** Mensagem do espelho: o cartão e, nas rolagens de V5, a imagem dos dados. */
export interface ChatCard {
  embeds: EmbedBuilder[];
  files?: AttachmentBuilder[];
}

/**
 * Mensagem do chat do Foundry no Discord. Rolagens de V5 ganham os sucessos em destaque e os
 * dados desenhados, como as feitas pelo bot.
 */
export function chatCard(view: ChatView, mode: RollMode): ChatCard {
  if (!view.v5) return { embeds: [chatEmbed(view, mode)] };
  const embed = chatEmbed({ ...view, rolls: [], summary: undefined }, mode)
    .setColor(ROLL_COLOR)
    .setDescription(
      [
        ...(view.text ? [truncate(view.text, MAX_TEXT), ''] : []),
        ...v5Headline(view.v5, view.summary),
      ].join('\n'),
    )
    .setImage(`attachment://${DICE_FILE}`);
  return {
    embeds: [embed],
    files: [new AttachmentBuilder(diceImage(view.v5), { name: DICE_FILE })],
  };
}
