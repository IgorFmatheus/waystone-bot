import { Injectable, Logger } from '@nestjs/common';
import {
  ChannelType,
  DiscordAPIError,
  PermissionFlagsBits as P,
  RESTJSONErrorCodes,
  type Client,
  type Guild,
  type TextChannel,
} from 'discord.js';
import { UserError } from '../../common/errors.js';
import type { LinkRow, TableRow } from '../../persistence/schema.js';
import { TablesRepository } from '../../persistence/tables.repository.js';
import { inviteMessage, plain, requestMessage } from './link.messages.js';

/** Efeitos de um vínculo no Discord: mensagens, cargo de jogador e #convites. */
@Injectable()
export class LinkDiscordService {
  private readonly logger = new Logger(LinkDiscordService.name);

  constructor(private readonly tables: TablesRepository) {}

  async guildOf(client: Client, table: TableRow): Promise<Guild> {
    return client.guilds.cache.get(table.guildId) ?? client.guilds.fetch(table.guildId);
  }

  /**
   * Manda o convite por mensagem direta; se o jogador fechou as DMs, usa #convites, que só ele
   * e o mestre veem. Devolve onde o convite foi parar.
   */
  async sendInvite(guild: Guild, table: TableRow, link: LinkRow, gmName: string): Promise<string> {
    const message = inviteMessage(table, link, gmName);
    try {
      const member = await guild.members.fetch(link.discordUserId);
      await member.send(message);
      return 'por mensagem direta';
    } catch (error) {
      if (!isClosedDm(error)) throw error;
    }
    const channel = await this.invitesChannel(guild, table);
    await channel.permissionOverwrites.edit(link.discordUserId, {
      ViewChannel: true,
      ReadMessageHistory: true,
    });
    await channel.send(message);
    return `em <#${channel.id}>, porque as mensagens diretas dele estão fechadas`;
  }

  /** Tira o jogador de #convites depois que o convite foi respondido. */
  async closeInvite(guild: Guild, table: TableRow, discordUserId: string): Promise<void> {
    if (!table.invitesChannelId) return;
    await this.bestEffort('tirar o jogador de #convites', async () => {
      const channel = await guild.channels.fetch(table.invitesChannelId ?? '');
      if (channel?.type === ChannelType.GuildText) {
        await channel.permissionOverwrites.delete(discordUserId);
      }
    });
  }

  async sendRequest(guild: Guild, table: TableRow, link: LinkRow): Promise<void> {
    const channel = await guild.channels.fetch(table.gmChannelId);
    if (channel?.type !== ChannelType.GuildText) {
      throw new UserError('O canal #mestre desta mesa não existe mais. Avise o mestre.');
    }
    await channel.send(requestMessage(link));
  }

  async grantPlayerRole(guild: Guild, table: TableRow, discordUserId: string): Promise<void> {
    const member = await guild.members.fetch(discordUserId);
    await member.roles.add(table.playerRoleId, `Vínculo na mesa ${table.worldTitle}`);
  }

  async revokePlayerRole(guild: Guild, table: TableRow, discordUserId: string): Promise<void> {
    await this.bestEffort('tirar o cargo de jogador', async () => {
      const member = await guild.members.fetch(discordUserId);
      await member.roles.remove(table.playerRoleId, `Vínculo desfeito na mesa ${table.worldTitle}`);
    });
  }

  /** Avisa o jogador por mensagem direta, sem falhar se as DMs estiverem fechadas. */
  async notifyPlayer(guild: Guild, discordUserId: string, content: string): Promise<void> {
    await this.bestEffort('avisar o jogador', async () => {
      const member = await guild.members.fetch(discordUserId);
      await member.send(plain(content));
    });
  }

  async notifyGm(guild: Guild, table: TableRow, content: string): Promise<void> {
    await this.bestEffort('avisar em #mestre', async () => {
      const channel = await guild.channels.fetch(table.gmChannelId);
      if (channel?.type === ChannelType.GuildText) await channel.send(plain(content));
    });
  }

  private async invitesChannel(guild: Guild, table: TableRow): Promise<TextChannel> {
    if (table.invitesChannelId) {
      const existing = await guild.channels.fetch(table.invitesChannelId).catch(() => null);
      if (existing?.type === ChannelType.GuildText) return existing;
    }
    const channel = await guild.channels.create({
      name: 'convites',
      type: ChannelType.GuildText,
      parent: table.categoryId,
      topic: 'Convites para quem está com as mensagens diretas fechadas',
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [P.ViewChannel] },
        { id: table.playerRoleId, deny: [P.ViewChannel] },
        { id: table.gmRoleId, allow: [P.ViewChannel, P.ReadMessageHistory] },
        {
          id: guild.client.user.id,
          allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory],
        },
      ],
      reason: `Convites da mesa ${table.worldTitle}`,
    });
    this.tables.setInvitesChannel(table.id, channel.id);
    return channel;
  }

  private async bestEffort(what: string, action: () => Promise<unknown>) {
    try {
      await action();
    } catch (error) {
      this.logger.warn(`Não foi possível ${what}: ${String(error)}`);
    }
  }
}

function isClosedDm(error: unknown): boolean {
  return (
    error instanceof DiscordAPIError &&
    error.code === RESTJSONErrorCodes.CannotSendMessagesToThisUser
  );
}
