import { ChannelType, PermissionFlagsBits, type OverwriteResolvable } from 'discord.js';

const P = PermissionFlagsBits;

/** Permissões que o bot precisa no servidor para montar a mesa. */
export const BOT_PERMISSIONS = [
  P.ViewChannel,
  P.SendMessages,
  P.SendMessagesInThreads,
  P.EmbedLinks,
  P.AttachFiles,
  P.ReadMessageHistory,
  P.ManageChannels,
  P.ManageRoles,
  P.ManageThreads,
  P.ManageMessages,
  P.CreatePrivateThreads,
];

/** Tudo do bot vale no canal, menos ManageRoles, que aqui gerenciaria as permissões do canal. */
const BOT_CHANNEL = BOT_PERMISSIONS.filter((p) => p !== P.ManageRoles);

const READ_AND_TALK = [
  P.ViewChannel,
  P.ReadMessageHistory,
  P.SendMessages,
  P.SendMessagesInThreads,
];

export interface LayoutIds {
  everyoneRoleId: string;
  botUserId: string;
  playerRoleId: string;
  gmRoleId: string;
}

export type ChannelKey = 'table' | 'characters' | 'gm';

export interface ChannelSpec {
  key: ChannelKey;
  name: string;
  topic: string;
  type: ChannelType.GuildText;
  permissionOverwrites: OverwriteResolvable[];
}

/** Nomes dos cargos da mesa, dentro do limite de 100 caracteres do Discord. */
export function roleNames(worldTitle: string): { player: string; gm: string } {
  const base = worldTitle.slice(0, 85);
  return { player: `${base} · Jogador`, gm: `${base} · Mestre` };
}

/**
 * Categoria visível só para os cargos da mesa. Em `#personagens`, os jogadores só falam nos
 * tópicos privados que o bot cria; `#mestre` é só do mestre. O mestre vê todos os tópicos
 * porque tem Gerenciar tópicos.
 */
export function worldLayout(ids: LayoutIds): {
  category: OverwriteResolvable[];
  channels: ChannelSpec[];
} {
  const everyone = { id: ids.everyoneRoleId, deny: [P.ViewChannel] };
  const bot = { id: ids.botUserId, allow: BOT_CHANNEL };
  const gm = { id: ids.gmRoleId, allow: [...READ_AND_TALK, P.ManageMessages, P.ManageThreads] };
  const player = {
    id: ids.playerRoleId,
    allow: READ_AND_TALK,
    deny: [P.CreatePublicThreads, P.CreatePrivateThreads],
  };
  const base = [everyone, bot, gm, player];

  return {
    category: base,
    channels: [
      {
        key: 'table',
        name: 'mesa',
        topic: 'Rolagens públicas e pedidos do mestre',
        type: ChannelType.GuildText,
        permissionOverwrites: base,
      },
      {
        key: 'characters',
        name: 'personagens',
        topic: 'Cada personagem tem um tópico privado com o seu painel',
        type: ChannelType.GuildText,
        permissionOverwrites: [
          everyone,
          bot,
          gm,
          { ...player, deny: [...player.deny, P.SendMessages] },
        ],
      },
      {
        key: 'gm',
        name: 'mestre',
        topic: 'Rolagens secretas e administração da mesa',
        type: ChannelType.GuildText,
        permissionOverwrites: [everyone, bot, gm, { id: ids.playerRoleId, deny: [P.ViewChannel] }],
      },
    ],
  };
}
