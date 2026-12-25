import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  type InteractionEditReplyOptions,
} from 'discord.js';
import type { TableRow } from '../../persistence/schema.js';

export const REMOVE_CONFIRM_PREFIX = 'world-remove/confirm';
export const REMOVE_CANCEL_ID = 'world-remove/cancel';

export function removalPrompt(table: TableRow): InteractionEditReplyOptions {
  const embed = new EmbedBuilder()
    .setTitle(`Remover ${table.worldTitle}?`)
    .setDescription(
      [
        'Os cargos de jogador e mestre e o cadastro da mesa serão apagados.',
        'Os canais ficam arquivados, com o histórico, visíveis só para administradores.',
        'Se a mesa for cadastrada de novo, os jogadores confirmam o vínculo outra vez.',
        'Nada muda no Foundry.',
      ].join('\n'),
    )
    .addFields({ name: 'Instância', value: table.instanceId, inline: true });
  const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${REMOVE_CONFIRM_PREFIX}/${table.id}`)
      .setLabel('Remover mesa')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(REMOVE_CANCEL_ID)
      .setLabel('Cancelar')
      .setStyle(ButtonStyle.Secondary),
  );
  return { content: '', embeds: [embed], components: [buttons] };
}

export function removedMessage(table: TableRow): InteractionEditReplyOptions {
  return {
    content: `Mesa **${table.worldTitle}** removida. Os canais ficaram arquivados.`,
    embeds: [],
    components: [],
  };
}
