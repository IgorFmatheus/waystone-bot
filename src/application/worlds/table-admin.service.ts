import { Injectable } from '@nestjs/common';
import { UserError } from '../../common/errors.js';
import { FoundryConnections } from '../../foundry/foundry-connections.js';
import type { TableRow } from '../../persistence/schema.js';
import { TablesRepository } from '../../persistence/tables.repository.js';
import { canManageInstance } from './authorization.js';

/** Quem pede, em qual servidor e se é administrador dele no Discord. */
export interface Requester {
  guildId: string;
  userId: string;
  isServerAdmin: boolean;
}

/** Remoção de mesas e suspensão quando o bot sai de um servidor. */
@Injectable()
export class TableAdminService {
  constructor(
    private readonly foundry: FoundryConnections,
    private readonly tables: TablesRepository,
  ) {}

  /** Mesas deste servidor que quem pede pode remover. */
  removableTables(requester: Requester): TableRow[] {
    return this.tables
      .listByGuild(requester.guildId)
      .filter((table) => this.canManage(table, requester));
  }

  /** Encontra a mesa e confere a permissão; não altera nada. */
  findForRemoval(requester: Requester, tableId: number): TableRow {
    const table = this.tables.findById(tableId);
    if (table?.guildId !== requester.guildId) {
      throw new UserError('Mesa não encontrada neste servidor.');
    }
    if (!this.canManage(table, requester)) {
      throw new UserError(
        'Só o mestre da instância ou um administrador do servidor remove esta mesa.',
      );
    }
    return table;
  }

  remove(table: TableRow): void {
    this.tables.delete(table.id);
  }

  suspendGuild(guildId: string): number {
    return this.tables.setGuildStatus(guildId, 'suspended');
  }

  resumeGuild(guildId: string): number {
    return this.tables.setGuildStatus(guildId, 'active');
  }

  /**
   * Administradores do servidor sempre podem; mestres, se a instância ainda os autoriza
   * neste servidor. Uma instância que saiu do `instances.yaml` só é removida por um admin.
   */
  private canManage(table: TableRow, requester: Requester): boolean {
    if (requester.isServerAdmin) return true;
    const instance = this.foundry.instances().find((i) => i.id === table.instanceId);
    return (
      instance !== undefined && canManageInstance(instance, requester.guildId, requester.userId)
    );
  }
}
