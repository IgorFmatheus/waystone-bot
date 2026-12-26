import { Injectable } from '@nestjs/common';
import { UserError } from '../../common/errors.js';
import type { RollMode, RollResult } from '../../foundry/foundry-client.js';
import { CharacterThreadsRepository } from '../../persistence/character-threads.repository.js';
import type { TableRow } from '../../persistence/schema.js';
import { CharacterService } from '../characters/character.service.js';
import { WorldQueue } from '../world-queue.js';

export interface RollOutcome {
  actorName: string;
  mode: RollMode;
  result: RollResult;
}

export interface Roller {
  userId: string;
  isGm: boolean;
}

/** Rolagens pelo bot: confere o dono, passa pela fila do mundo e guarda a última. */
@Injectable()
export class RollService {
  /** Rolagens em andamento por pessoa e personagem, contra toque duplo. */
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly characters: CharacterService,
    private readonly threads: CharacterThreadsRepository,
    private readonly queue: WorldQueue,
  ) {}

  async roll(
    table: TableRow,
    actorId: string,
    roller: Roller,
    formula: string,
    mode: RollMode,
  ): Promise<RollOutcome> {
    const key = `${table.id}:${actorId}:${roller.userId}`;
    if (this.inFlight.has(key)) throw new UserError('Aguarde a rolagem anterior terminar.');
    this.inFlight.add(key);
    try {
      const actor = await this.characters.assertCanView(table, actorId, roller.userId, roller.isGm);
      const adapter = this.characters.adapter(table);
      const result = await this.queue.run(table.instanceId, () =>
        adapter.roll(actorId, { formula, mode }),
      );
      const thread = this.threads.findByActor(table.id, actorId);
      if (thread) {
        this.threads.update(thread.id, {
          lastFormula: result.formula,
          lastTotal: Math.round(result.total),
          lastMode: mode,
        });
      }
      return { actorName: actor.name, mode, result };
    } finally {
      this.inFlight.delete(key);
    }
  }

  /** Repete a última rolagem feita pelo bot para o personagem, no mesmo modo. */
  async repeat(table: TableRow, actorId: string, roller: Roller): Promise<RollOutcome> {
    const thread = this.threads.findByActor(table.id, actorId);
    if (!thread?.lastFormula) throw new UserError('Ainda não há rolagem para repetir.');
    return this.roll(table, actorId, roller, thread.lastFormula, thread.lastMode ?? 'publicroll');
  }
}
