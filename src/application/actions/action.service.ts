import { Injectable } from '@nestjs/common';
import { UserError } from '../../common/errors.js';
import type { TableRow } from '../../persistence/schema.js';
import type { SystemAction } from '../../systems/core/system-adapter.js';
import { CharacterService } from '../characters/character.service.js';
import { HistoryService } from '../history/history.service.js';
import type { Roller } from '../rolls/roll.service.js';
import { WorldQueue } from '../world-queue.js';

/** O que uma ação fez: virou rolagem, a cargo das rolagens, ou alterou a ficha. */
export type ActionResult = { kind: 'roll'; rollId: string } | { kind: 'done'; text: string };

/** Ações do sistema pelo bot, como sofrer dano agravado: dono conferido, fila e histórico. */
@Injectable()
export class ActionService {
  constructor(
    private readonly characters: CharacterService,
    private readonly queue: WorldQueue,
    private readonly history: HistoryService,
  ) {}

  async list(table: TableRow, actorId: string, who: Roller): Promise<SystemAction[]> {
    await this.characters.assertCanView(table, actorId, who.userId, who.isGm);
    return this.characters.adapter(table).actions(actorId);
  }

  async run(
    table: TableRow,
    actorId: string,
    who: Roller,
    actionId: string,
  ): Promise<ActionResult> {
    const action = (await this.list(table, actorId, who)).find((a) => a.id === actionId);
    if (!action) throw new UserError('Esta ação não existe para este personagem.');
    if (action.rollId) return { kind: 'roll', rollId: action.rollId };
    const adapter = this.characters.adapter(table);
    const text = await this.queue.run(table.instanceId, () => adapter.runAction(actorId, actionId));
    this.history.record(table, actorId, 'resource', `${text}, por <@${who.userId}>`);
    return { kind: 'done', text };
  }
}
