import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  channelMention,
  EmbedBuilder,
  roleMention,
  type InteractionEditReplyOptions,
} from 'discord.js';
import { UserError } from '../../common/errors.js';
import type { WorldPreview } from '../../application/worlds/world-registration.service.js';
import type { TableRow } from '../../persistence/schema.js';

const SUPPORT_LABEL: Record<WorldPreview['supportLevel'], string> = {
  specialization: 'Especialização: mecânicas próprias do sistema',
  profile: 'Perfil: campos da ficha e rolagens com nome',
  generic: 'Genérico: fórmulas livres, itens e recursos principais',
};

export const CONFIRM_PREFIX = 'world-add/confirm';
export const CANCEL_ID = 'world-add/cancel';

/** O Discord limita o ID de um botão a 100 caracteres. */
export function confirmId(instanceId: string, worldId: string): string {
  const id = `${CONFIRM_PREFIX}/${instanceId}/${worldId}`;
  if (id.length > 100 || !/^[\w-]+$/.test(worldId)) {
    throw new UserError(
      'O ID deste mundo não é compatível com o bot. Use um ID curto, sem acentos.',
    );
  }
  return id;
}

export function previewMessage(preview: WorldPreview): InteractionEditReplyOptions {
  const embed = new EmbedBuilder()
    .setTitle(preview.worldTitle)
    .setDescription('Confira o mundo ativo antes de criar a mesa neste servidor.')
    .addFields(
      { name: 'Instância', value: preview.instanceId, inline: true },
      { name: 'Mundo', value: preview.worldId, inline: true },
      { name: 'Sistema', value: preview.systemId, inline: true },
      { name: 'Suporte', value: SUPPORT_LABEL[preview.supportLevel] },
      {
        name: 'O que será criado',
        value: 'Uma categoria com #mesa, #personagens e #mestre, e os cargos de jogador e mestre.',
      },
    );
  const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(confirmId(preview.instanceId, preview.worldId))
      .setLabel('Criar mesa')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(CANCEL_ID).setLabel('Cancelar').setStyle(ButtonStyle.Secondary),
  );
  return { content: '', embeds: [embed], components: [buttons] };
}

export function creatingMessage(preview: WorldPreview): InteractionEditReplyOptions {
  return { content: `Criando a mesa ${preview.worldTitle}…`, embeds: [], components: [] };
}

export function createdMessage(table: TableRow): InteractionEditReplyOptions {
  return {
    content: [
      `Mesa **${table.worldTitle}** criada.`,
      `Canais: ${channelMention(table.tableChannelId)}, ${channelMention(table.charactersChannelId)} e ${channelMention(table.gmChannelId)}.`,
      `Você recebeu o cargo ${roleMention(table.gmRoleId)}. Os jogadores entram pelo vínculo com o personagem.`,
    ].join('\n'),
    embeds: [],
    components: [],
    allowedMentions: { parse: [] },
  };
}
