import { Injectable, Logger } from '@nestjs/common';
import { ChannelType, PermissionsBitField, type Guild } from 'discord.js';
import { UserError } from '../../common/errors.js';
import type {
  TableResources,
  WorldPreview,
} from '../../application/worlds/world-registration.service.js';
import type { TableRow } from '../../persistence/schema.js';
import { BOT_PERMISSIONS, roleNames, worldLayout, type ChannelKey } from './world-layout.js';

const CHANNEL_FIELDS: Record<ChannelKey, keyof TableResources> = {
  table: 'tableChannelId',
  characters: 'charactersChannelId',
  gm: 'gmChannelId',
};

/** Cria e remove a categoria, os canais e os cargos de uma mesa no Discord. */
@Injectable()
export class WorldChannelsService {
  private readonly logger = new Logger(WorldChannelsService.name);

  /** Falha com a lista do que falta, antes de criar qualquer coisa. */
  assertBotPermissions(guild: Guild): void {
    const missing = guild.members.me?.permissions.missing(BOT_PERMISSIONS) ?? ['ViewChannel'];
    if (missing.length > 0) {
      throw new UserError(`O bot precisa destas permissões no servidor: ${missing.join(', ')}.`);
    }
  }

  /**
   * Cria tudo e dá o cargo de mestre a quem cadastrou. Se algo falhar no meio, desfaz o que
   * já tinha sido criado, do mais novo para o mais antigo.
   */
  async create(guild: Guild, preview: WorldPreview, gmUserId: string): Promise<TableResources> {
    const created: { delete: () => Promise<unknown> }[] = [];
    try {
      const names = roleNames(preview.worldTitle);
      const reason = `Mesa ${preview.worldTitle} (${preview.instanceId})`;
      const noPermissions = new PermissionsBitField();
      const gmRole = await guild.roles.create({
        name: names.gm,
        permissions: noPermissions,
        reason,
      });
      created.unshift(gmRole);
      const playerRole = await guild.roles.create({
        name: names.player,
        permissions: noPermissions,
        reason,
      });
      created.unshift(playerRole);

      const layout = worldLayout({
        everyoneRoleId: guild.roles.everyone.id,
        botUserId: guild.client.user.id,
        playerRoleId: playerRole.id,
        gmRoleId: gmRole.id,
      });
      const category = await guild.channels.create({
        name: preview.worldTitle.slice(0, 100),
        type: ChannelType.GuildCategory,
        permissionOverwrites: layout.category,
        reason,
      });
      created.unshift(category);

      const channelIds: Partial<TableResources> = {};
      for (const spec of layout.channels) {
        const channel = await guild.channels.create({ ...spec, parent: category.id, reason });
        created.unshift(channel);
        channelIds[CHANNEL_FIELDS[spec.key]] = channel.id;
      }

      const gm = await guild.members.fetch(gmUserId);
      await gm.roles.add(gmRole, reason);

      return {
        categoryId: category.id,
        tableChannelId: required(channelIds.tableChannelId),
        charactersChannelId: required(channelIds.charactersChannelId),
        gmChannelId: required(channelIds.gmChannelId),
        playerRoleId: playerRole.id,
        gmRoleId: gmRole.id,
      };
    } catch (error) {
      await this.rollback(created);
      throw error;
    }
  }

  /**
   * Arquiva uma mesa removida: apaga os cargos e renomeia a categoria. Os canais ficam com o
   * histórico, visíveis só para administradores. Falhas viram aviso no log, sem interromper.
   */
  async archive(guild: Guild, table: TableRow): Promise<void> {
    const reason = `Mesa ${table.worldTitle} removida`;
    await this.rollback([
      { delete: () => guild.roles.delete(table.playerRoleId, reason) },
      { delete: () => guild.roles.delete(table.gmRoleId, reason) },
      {
        delete: () =>
          guild.channels.edit(table.categoryId, { name: archivedName(table.worldTitle), reason }),
      },
    ]);
  }

  /** Apaga a mesa do Discord: canais, categoria e cargos, nessa ordem. */
  async remove(guild: Guild, resources: TableResources): Promise<void> {
    const ids = [
      resources.tableChannelId,
      resources.charactersChannelId,
      resources.gmChannelId,
      resources.categoryId,
    ];
    const items = [
      ...ids.map((id) => ({ delete: () => guild.channels.delete(id) })),
      { delete: () => guild.roles.delete(resources.playerRoleId) },
      { delete: () => guild.roles.delete(resources.gmRoleId) },
    ];
    await this.rollback(items);
  }

  private async rollback(items: { delete: () => Promise<unknown> }[]) {
    for (const item of items) {
      try {
        await item.delete();
      } catch (error) {
        this.logger.warn(`Não foi possível desfazer parte da mesa: ${String(error)}`);
      }
    }
  }
}

export function archivedName(worldTitle: string): string {
  return `${worldTitle.slice(0, 88)} · arquivada`;
}

function required(id: string | undefined): string {
  if (!id) throw new Error('Canal da mesa não foi criado');
  return id;
}
