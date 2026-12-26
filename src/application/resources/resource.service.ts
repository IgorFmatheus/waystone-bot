import { Injectable } from '@nestjs/common';
import { UserError } from '../../common/errors.js';
import { AuditRepository } from '../../persistence/audit.repository.js';
import type { TableRow } from '../../persistence/schema.js';
import type { SheetResource } from '../../systems/core/system-adapter.js';
import { CharacterService } from '../characters/character.service.js';
import type { Roller } from '../rolls/roll.service.js';
import { HistoryService, resourceLine } from '../history/history.service.js';
import { WorldQueue } from '../world-queue.js';

export interface ResourceChange {
  resource: SheetResource;
  before: number;
  /** Quanto mudou de fato, depois dos limites do recurso; usado pelo Desfazer. */
  applied: number;
}

/** Alterações de recursos pelo bot, com dono conferido, fila do mundo e auditoria. */
@Injectable()
export class ResourceService {
  constructor(
    private readonly characters: CharacterService,
    private readonly audit: AuditRepository,
    private readonly queue: WorldQueue,
    private readonly history: HistoryService,
  ) {}

  async list(table: TableRow, actorId: string, who: Roller): Promise<SheetResource[]> {
    await this.characters.assertCanView(table, actorId, who.userId, who.isGm);
    return (await this.characters.sheet(table, actorId)).resources;
  }

  async change(
    table: TableRow,
    actorId: string,
    who: Roller,
    key: string,
    delta: number,
  ): Promise<ResourceChange> {
    await this.characters.assertCanView(table, actorId, who.userId, who.isGm);
    const adapter = this.characters.adapter(table);
    return this.queue.run(table.instanceId, async () => {
      const before = await this.resource(table, actorId, key);
      await adapter.updateResource(actorId, key, delta);
      const after = await this.resource(table, actorId, key);
      if (after.value !== before.value) {
        this.audit.insert({
          tableId: table.id,
          discordUserId: who.userId,
          actorId,
          action: 'resource',
          key,
          before: String(before.value),
          after: String(after.value),
        });
        this.history.record(
          table,
          actorId,
          'resource',
          `${resourceLine(after.label, before.value, after.value)}, por <@${who.userId}>`,
        );
      }
      return { resource: after, before: before.value, applied: after.value - before.value };
    });
  }

  /** Define um valor exato, como no botão Digitar valor. */
  async set(
    table: TableRow,
    actorId: string,
    who: Roller,
    key: string,
    value: number,
  ): Promise<ResourceChange> {
    if (!Number.isInteger(value)) throw new UserError('Use um número inteiro.');
    const current = await this.resource(table, actorId, key);
    return this.change(table, actorId, who, key, value - current.value);
  }

  private async resource(table: TableRow, actorId: string, key: string): Promise<SheetResource> {
    const sheet = await this.characters.sheet(table, actorId);
    const resource = sheet.resources.find((r) => r.key === key);
    if (!resource) throw new UserError('Este recurso não existe na ficha.');
    return resource;
  }
}
