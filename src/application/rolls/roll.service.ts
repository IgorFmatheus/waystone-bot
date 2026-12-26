import { Injectable } from '@nestjs/common';
import { UserError } from '../../common/errors.js';
import type { RollMode, RollResult } from '../../foundry/foundry-client.js';
import { CharacterThreadsRepository } from '../../persistence/character-threads.repository.js';
import type { RecentRoll, TableRow } from '../../persistence/schema.js';
import type { RollOption, WillpowerReroll } from '../../systems/core/system-adapter.js';
import { CharacterService } from '../characters/character.service.js';
import { WorldQueue } from '../world-queue.js';

export interface RollOutcome {
  actorName: string;
  mode: RollMode;
  result: RollResult;
  /** Nome da rolagem do perfil, como "Teste de Força". */
  label?: string;
}

export interface Roller {
  userId: string;
  isGm: boolean;
}

/** Fórmula livre ou rolagem com nome do perfil do sistema. */
export type RollWhat = string | { rollId: string };

/** Quantas rolagens recentes entram nas favoritas. */
export const RECENT_ROLLS = 5;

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
    what: RollWhat,
    mode: RollMode,
  ): Promise<RollOutcome> {
    const key = `${table.id}:${actorId}:${roller.userId}`;
    if (this.inFlight.has(key)) throw new UserError('Aguarde a rolagem anterior terminar.');
    this.inFlight.add(key);
    try {
      const actor = await this.characters.assertCanView(table, actorId, roller.userId, roller.isGm);
      const adapter = this.characters.adapter(table);
      let label: string | undefined;
      if (typeof what !== 'string') {
        label = await adapter.describeRoll(actorId, what.rollId);
        if (!label) throw new UserError('Esta rolagem não existe no sistema do mundo.');
      }
      const request = typeof what === 'string' ? { formula: what } : { rollId: what.rollId };
      const result = await this.queue.run(table.instanceId, () =>
        adapter.roll(actorId, { ...request, mode }),
      );
      this.remember(
        table,
        actorId,
        mode,
        result,
        typeof what === 'string' ? undefined : what,
        label,
      );
      return { actorName: actor.name, mode, result, ...(label ? { label } : {}) };
    } finally {
      this.inFlight.delete(key);
    }
  }

  /**
   * Rerrola até 3 dados comuns de uma rolagem de parada com Força de Vontade, pelo sistema
   * do mundo. Só quem pode rolar pelo personagem, e só com o mundo aberto.
   */
  async reroll(
    table: TableRow,
    actorId: string,
    roller: Roller,
    req: WillpowerReroll,
  ): Promise<RollOutcome> {
    const key = `${table.id}:${actorId}:${roller.userId}`;
    if (this.inFlight.has(key)) throw new UserError('Aguarde a rolagem anterior terminar.');
    this.inFlight.add(key);
    try {
      const actor = await this.characters.assertCanView(table, actorId, roller.userId, roller.isGm);
      const adapter = this.characters.adapter(table);
      if (!adapter.willpowerReroll) {
        throw new UserError('O sistema deste mundo não rerrola com Força de Vontade.');
      }
      const reroll = adapter.willpowerReroll.bind(adapter);
      const result = await this.queue.run(table.instanceId, () => reroll(actorId, req));
      const thread = this.threads.findByActor(table.id, actorId);
      if (thread) this.threads.update(thread.id, { lastTotal: Math.round(result.total) });
      return { actorName: actor.name, mode: req.mode, result, label: req.title };
    } finally {
      this.inFlight.delete(key);
    }
  }

  /** Repete a última rolagem feita pelo bot para o personagem, no mesmo modo. */
  async repeat(table: TableRow, actorId: string, roller: Roller): Promise<RollOutcome> {
    const thread = this.threads.findByActor(table.id, actorId);
    if (!thread?.lastFormula) throw new UserError('Ainda não há rolagem para repetir.');
    const what = thread.lastRollId ? { rollId: thread.lastRollId } : thread.lastFormula;
    return this.roll(table, actorId, roller, what, thread.lastMode ?? 'publicroll');
  }

  /**
   * Favoritas do personagem: as do perfil do sistema e as últimas feitas pelo bot, sem
   * repetir. O valor de cada opção é `f:fórmula` ou `r:id`.
   */
  favorites(table: TableRow, actorId: string): RollOption[] {
    const fromProfile = this.characters
      .adapter(table)
      .favorites()
      .map((o) => ({ id: `r:${o.id}`, label: o.label }));
    const recent = (this.threads.findByActor(table.id, actorId)?.recentRolls ?? []).map((r) => ({
      id: r.rollId ? `r:${r.rollId}` : `f:${r.formula ?? ''}`,
      label: r.label,
    }));
    const seen = new Set<string>();
    return [...recent, ...fromProfile].filter((o) => !seen.has(o.id) && seen.add(o.id));
  }

  private remember(
    table: TableRow,
    actorId: string,
    mode: RollMode,
    result: RollResult,
    named: { rollId: string } | undefined,
    label: string | undefined,
  ) {
    const thread = this.threads.findByActor(table.id, actorId);
    if (!thread) return;
    const entry: RecentRoll = named
      ? { rollId: named.rollId, label: label ?? named.rollId }
      : { formula: result.formula, label: result.formula };
    const same = (r: RecentRoll) =>
      named ? r.rollId === named.rollId : !r.rollId && r.formula === result.formula;
    const recentRolls = [entry, ...(thread.recentRolls ?? []).filter((r) => !same(r))].slice(
      0,
      RECENT_ROLLS,
    );
    this.threads.update(thread.id, {
      // o painel mostra "Repetir" com o nome da rolagem, quando ela tem um
      lastFormula: label ?? result.formula,
      lastTotal: Math.round(result.total),
      lastMode: mode,
      lastRollId: named?.rollId ?? null,
      recentRolls,
    });
  }
}

/** Lê o valor de uma opção das favoritas, `f:fórmula` ou `r:id`. */
export function parseFavorite(value: string): RollWhat | undefined {
  if (value.startsWith('r:') && value.length > 2) return { rollId: value.slice(2) };
  if (value.startsWith('f:') && value.length > 2) return value.slice(2);
  return undefined;
}
