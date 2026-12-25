import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  userMention,
  type BaseMessageOptions,
} from 'discord.js';
import type { LinkRow, TableRow } from '../../persistence/schema.js';

export const LINK_IDS = {
  accept: 'link/accept',
  decline: 'link/decline',
  approve: 'link/approve',
  reject: 'link/reject',
} as const;

const NO_MENTIONS = { allowedMentions: { parse: [] } } satisfies BaseMessageOptions;

function answerButtons(link: LinkRow, yes: string, no: string, yesLabel: string) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${yes}/${link.id}`)
      .setLabel(yesLabel)
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`${no}/${link.id}`)
      .setLabel('Recusar')
      .setStyle(ButtonStyle.Secondary),
  );
}

function expiry(link: LinkRow): string {
  return link.expiresAt ? `<t:${Math.floor(link.expiresAt.getTime() / 1000)}:R>` : 'sem prazo';
}

/** Convite do mestre, por mensagem direta ou em #convites. */
export function inviteMessage(table: TableRow, link: LinkRow, gmName: string): BaseMessageOptions {
  const embed = new EmbedBuilder()
    .setTitle(`Convite para a mesa ${table.worldTitle}`)
    .setDescription(
      `${gmName} quer vincular sua conta ao usuário **${link.foundryUserName}** do Foundry. ` +
        'Ao aceitar, você passa a ver os canais da mesa e a ficha do seu personagem.',
    )
    .addFields({ name: 'Expira', value: expiry(link), inline: true });
  return {
    content: userMention(link.discordUserId),
    embeds: [embed],
    components: [answerButtons(link, LINK_IDS.accept, LINK_IDS.decline, 'Aceitar')],
    allowedMentions: { users: [link.discordUserId] },
  };
}

/** Pedido do jogador, em #mestre. */
export function requestMessage(link: LinkRow): BaseMessageOptions {
  const embed = new EmbedBuilder()
    .setTitle('Pedido de vínculo')
    .setDescription(
      `${userMention(link.discordUserId)} pediu o vínculo com o usuário **${link.foundryUserName}** do Foundry.`,
    )
    .addFields({ name: 'Expira', value: expiry(link), inline: true });
  return {
    embeds: [embed],
    components: [answerButtons(link, LINK_IDS.approve, LINK_IDS.reject, 'Aprovar')],
    ...NO_MENTIONS,
  };
}

/** Substitui os botões de um convite ou pedido já respondido. */
export function answeredMessage(content: string): BaseMessageOptions {
  return { content, embeds: [], components: [], ...NO_MENTIONS };
}

export function plain(content: string): BaseMessageOptions {
  return { content, ...NO_MENTIONS };
}
