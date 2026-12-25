import { Injectable } from '@nestjs/common';
import { UserError } from '../../common/errors.js';
import type { FoundryUser } from '../../foundry/foundry-client.js';
import { FoundryConnections } from '../../foundry/foundry-connections.js';
import { LinksRepository } from '../../persistence/links.repository.js';
import type { LinkRow, TableRow } from '../../persistence/schema.js';
import { TablesRepository } from '../../persistence/tables.repository.js';
import { canManageInstance } from '../worlds/authorization.js';

/** Prazo de um pedido de vínculo pendente. */
export const LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type LinkSide = 'gm' | 'player';

/**
 * Vínculo entre conta do Discord e usuário do Foundry. Quem começa já confirma a sua parte;
 * o vínculo só fica ativo quando o mestre e o jogador confirmaram.
 */
@Injectable()
export class LinkService {
  constructor(
    private readonly foundry: FoundryConnections,
    private readonly tables: TablesRepository,
    private readonly links: LinksRepository,
  ) {}

  /** Mestre da mesa: tem o cargo de mestre dela ou a instância o autoriza neste servidor. */
  isTableGm(table: TableRow, userId: string, roleIds: readonly string[]): boolean {
    if (roleIds.includes(table.gmRoleId)) return true;
    const instance = this.foundry.instances().find((i) => i.id === table.instanceId);
    return instance !== undefined && canManageInstance(instance, table.guildId, userId);
  }

  /** A mesa do canal em que o comando foi usado. */
  tableForCategory(guildId: string, categoryId: string | null): TableRow {
    const table = categoryId ? this.tables.findByCategory(guildId, categoryId) : undefined;
    if (!table) throw new UserError('Use este comando em um canal da mesa.');
    return assertActive(table);
  }

  /** Mesas deste servidor que aceitam pedidos de vínculo. */
  activeTables(guildId: string): TableRow[] {
    return this.tables.listByGuild(guildId).filter((t) => t.status === 'active');
  }

  table(tableId: number): TableRow {
    const table = this.tables.findById(tableId);
    if (!table) throw new UserError('Esta mesa não existe mais.');
    return table;
  }

  /** A mesa de um pedido, para conferir quem pode respondê-lo. */
  tableOfLink(linkId: number): TableRow {
    const link = this.links.findById(linkId);
    if (!link) throw new UserError('Este pedido de vínculo não existe mais.');
    return this.table(link.tableId);
  }

  tableInGuild(guildId: string, tableId: number): TableRow {
    const table = this.tables.findById(tableId);
    if (table?.guildId !== guildId) throw new UserError('Mesa não encontrada neste servidor.');
    return assertActive(table);
  }

  /** Usuários do Foundry ainda sem vínculo; os de mestre só aparecem para o mestre. */
  async availableFoundryUsers(table: TableRow, includeGmUsers: boolean): Promise<FoundryUser[]> {
    this.links.deleteExpired(new Date());
    const taken = new Set(this.links.listByTable(table.id).map((l) => l.foundryUserId));
    const users = await this.foundry.client(table.instanceId).listUsers();
    return users.filter((u) => !taken.has(u.id) && (includeGmUsers || !u.isGM));
  }

  /** O mestre convida um jogador; se o jogador for ele mesmo, o vínculo já fica ativo. */
  async requestByGm(
    table: TableRow,
    gmId: string,
    playerId: string,
    foundryUserId: string,
  ): Promise<LinkRow> {
    const self = playerId === gmId;
    const user = await this.foundryUser(table, foundryUserId);
    if (user.isGM && !self) {
      throw new UserError(
        'Usuários de mestre do Foundry só podem ser vinculados ao próprio mestre.',
      );
    }
    this.ensureFree(table, playerId, user, 'gm');
    return this.links.insert({
      ...this.newLink(table, playerId, user, 'gm', self),
      gmConfirmedBy: gmId,
      playerConfirmed: self,
    });
  }

  /** O jogador pede o vínculo; se quem pede é o mestre da mesa, já fica ativo. */
  async requestByPlayer(
    table: TableRow,
    playerId: string,
    foundryUserId: string,
    isGm: boolean,
  ): Promise<LinkRow> {
    const user = await this.foundryUser(table, foundryUserId);
    if (user.isGM && !isGm) {
      throw new UserError('Este usuário do Foundry é de mestre. Escolha o seu usuário de jogador.');
    }
    this.ensureFree(table, playerId, user, 'player');
    return this.links.insert({
      ...this.newLink(table, playerId, user, 'player', isGm),
      gmConfirmedBy: isGm ? playerId : null,
      playerConfirmed: true,
    });
  }

  /**
   * Confirma a parte de um dos lados. Quando os dois confirmaram, confere de novo o usuário no
   * Foundry e ativa o vínculo.
   */
  async confirm(linkId: number, userId: string, side: LinkSide, isGm: boolean): Promise<LinkRow> {
    const link = this.pending(linkId);
    this.assertCanAnswer(link, userId, side, isGm);
    const confirmed = this.links.update(
      link.id,
      side === 'gm' ? { gmConfirmedBy: userId } : { playerConfirmed: true },
    );
    if (!confirmed.gmConfirmedBy || !confirmed.playerConfirmed) return confirmed;

    const table = this.table(link.tableId);
    const users = await this.foundry.client(table.instanceId).listUsers();
    if (!users.some((u) => u.id === link.foundryUserId)) {
      this.links.delete(link.id);
      throw new UserError(
        'O usuário do Foundry deste vínculo não existe mais. Comece o vínculo de novo.',
      );
    }
    return this.links.update(link.id, {
      status: 'active',
      activatedAt: new Date(),
      expiresAt: null,
    });
  }

  /** Recusa um pedido pendente; devolve o pedido apagado, para avisar o outro lado. */
  decline(linkId: number, userId: string, side: LinkSide, isGm: boolean): LinkRow {
    const link = this.pending(linkId);
    this.assertCanAnswer(link, userId, side, isGm);
    this.links.delete(link.id);
    return link;
  }

  /** Desfaz o vínculo, ativo ou pendente; basta um dos lados. */
  unlink(table: TableRow, discordUserId: string): LinkRow {
    const link = this.links.findByDiscordUser(table.id, discordUserId);
    if (!link) throw new UserError('Não há vínculo desta conta nesta mesa.');
    this.links.delete(link.id);
    return link;
  }

  /** Vínculos de um jogador neste servidor, para o `/unlink`. */
  linksOf(guildId: string, discordUserId: string): { link: LinkRow; table: TableRow }[] {
    this.links.deleteExpired(new Date());
    return this.links.listByDiscordUserInGuild(guildId, discordUserId);
  }

  private newLink(
    table: TableRow,
    playerId: string,
    user: FoundryUser,
    initiatedBy: LinkSide,
    active: boolean,
  ) {
    const now = new Date();
    return {
      tableId: table.id,
      discordUserId: playerId,
      foundryUserId: user.id,
      foundryUserName: user.name,
      initiatedBy,
      status: active ? ('active' as const) : ('pending' as const),
      activatedAt: active ? now : null,
      expiresAt: active ? null : new Date(now.getTime() + LINK_TTL_MS),
    };
  }

  private async foundryUser(table: TableRow, foundryUserId: string): Promise<FoundryUser> {
    const users = await this.foundry.client(table.instanceId).listUsers();
    const user = users.find((u) => u.id === foundryUserId);
    if (!user) throw new UserError('Usuário do Foundry não encontrado neste mundo.');
    return user;
  }

  private ensureFree(table: TableRow, playerId: string, user: FoundryUser, by: LinkSide) {
    this.links.deleteExpired(new Date());
    const byPlayer = this.links.findByDiscordUser(table.id, playerId);
    if (byPlayer) {
      const who = by === 'gm' ? 'Este jogador' : 'Você';
      throw new UserError(
        byPlayer.status === 'active'
          ? `${who} já tem vínculo nesta mesa, com ${byPlayer.foundryUserName}.`
          : `${who} já tem um pedido de vínculo pendente nesta mesa.`,
      );
    }
    if (this.links.findByFoundryUser(table.id, user.id)) {
      throw new UserError(`${user.name} já está vinculado a outra conta ou tem pedido pendente.`);
    }
  }

  private pending(linkId: number): LinkRow {
    const link = this.links.findById(linkId);
    if (!link) throw new UserError('Este pedido de vínculo não existe mais.');
    if (link.status === 'active') throw new UserError('Este vínculo já está ativo.');
    if (link.expiresAt && link.expiresAt < new Date()) {
      this.links.delete(link.id);
      throw new UserError('Este pedido de vínculo expirou. Comece de novo.');
    }
    return link;
  }

  private assertCanAnswer(link: LinkRow, userId: string, side: LinkSide, isGm: boolean) {
    if (side === 'player' && link.discordUserId !== userId) {
      throw new UserError('Este convite é para outra pessoa.');
    }
    if (side === 'gm' && !isGm) {
      throw new UserError('Só o mestre da mesa responde a este pedido.');
    }
  }
}

function assertActive(table: TableRow): TableRow {
  if (table.status !== 'active') throw new UserError('Esta mesa está suspensa.');
  return table;
}
