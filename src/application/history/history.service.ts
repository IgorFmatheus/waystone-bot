import { Injectable, Logger } from '@nestjs/common';
import {
  ActorNotFoundError,
  type ChatMessageData,
  type FoundryEvent,
  type WorldStatus,
} from '../../foundry/foundry-client.js';
import { FoundryConnections } from '../../foundry/foundry-connections.js';
import { CharacterThreadsRepository } from '../../persistence/character-threads.repository.js';
import { HistoryRepository } from '../../persistence/history.repository.js';
import { MirroredMessagesRepository } from '../../persistence/mirrored-messages.repository.js';
import type {
  HistoryRow,
  HistoryVisibility,
  NewHistoryRow,
  TableRow,
} from '../../persistence/schema.js';
import { SheetCacheRepository } from '../../persistence/sheet-cache.repository.js';
import { TablesRepository } from '../../persistence/tables.repository.js';
import type { SheetResource, SheetView } from '../../systems/core/system-adapter.js';
import { CharacterService } from '../characters/character.service.js';

/** Quanto tempo o histórico e as ligações do chat ficam guardados. */
export const HISTORY_RETENTION_DAYS = 90;

/** Algo que aconteceu com o personagem sem ser ação dele; vira aviso no tópico. */
export interface HistoryNotice {
  table: TableRow;
  actorId: string;
  text: string;
}

export type HistoryFilter = 'combat' | 'all';

export const HISTORY_PAGE_SIZE = 12;

/** Página do histórico, das entradas mais novas para as mais antigas. */
export interface HistoryPage {
  actorName: string;
  rows: HistoryRow[];
  total: number;
  page: number;
  pageSize: number;
}

interface CombatState {
  combatId: string;
  label: string;
  round: number;
}

type Kind = NewHistoryRow['kind'];

/** "HP 12 → 5 (−7)", a linha de um recurso alterado. */
export function resourceLine(label: string, before: number, after: number): string {
  const delta = after - before;
  const sign = delta > 0 ? '+' : '−';
  return `${label} ${String(before)} → ${String(after)} (${sign}${String(Math.abs(delta))})`;
}

/** Recursos que mudaram entre duas leituras da ficha. */
export function resourceChanges(before: SheetView | undefined, after: SheetView): string[] {
  if (!before) return [];
  const previous = new Map<string, SheetResource>(before.resources.map((r) => [r.key, r]));
  return after.resources.flatMap((r) => {
    const old = previous.get(r.key);
    return old && old.value !== r.value ? [resourceLine(r.label, old.value, r.value)] : [];
  });
}

/**
 * Histórico dos personagens: transforma os eventos do Foundry em entradas, agrupadas pelo
 * combate e pela rodada em que aconteceram. Só registra personagens que o bot conhece, os que
 * já têm tópico ou cópia da ficha, e só o que vê conectado; ao reconectar, compara a ficha
 * com a cópia e registra a diferença como alteração feita enquanto ele estava fora.
 */
@Injectable()
export class HistoryService {
  private readonly logger = new Logger(HistoryService.name);
  private readonly combats = new Map<string, CombatState>();

  constructor(
    private readonly foundry: FoundryConnections,
    private readonly tables: TablesRepository,
    private readonly characters: CharacterService,
    private readonly cache: SheetCacheRepository,
    private readonly threads: CharacterThreadsRepository,
    private readonly history: HistoryRepository,
    private readonly mirrored: MirroredMessagesRepository,
  ) {}

  /** Registra o evento e devolve os avisos que devem ir aos tópicos. */
  async handle(instanceId: string, event: FoundryEvent): Promise<HistoryNotice[]> {
    const status = await this.foundry.client(instanceId).getStatus();
    if (!status.online || !status.worldId) return [];
    const table = this.tables.findByWorld(instanceId, status.worldId);
    if (table?.status !== 'active') return [];

    switch (event.type) {
      case 'status':
        await this.whileAway(table);
        return [];
      case 'actorUpdated':
        return this.actorUpdated(table, status, event.actorId, event.userId);
      case 'actorEffect': {
        if (!this.known(table, event.actorId)) return [];
        const text = `Efeito ${event.name} ${event.action === 'added' ? 'aplicado' : 'removido'}`;
        this.record(table, event.actorId, 'effect', text);
        return [{ table, actorId: event.actorId, text }];
      }
      case 'actorItem':
        if (this.known(table, event.actorId)) {
          const verb = event.action === 'added' ? 'Recebeu' : 'Perdeu';
          this.record(table, event.actorId, 'item', `${verb} ${event.name}`);
        }
        return [];
      case 'combat':
        return this.combat(table, event);
      case 'chatMessage':
        await this.action(table, status, event.message);
        return [];
      default:
        return [];
    }
  }

  /** Entrada com o combate e a rodada atuais, se houver um combate em andamento. */
  record(
    table: TableRow,
    actorId: string,
    kind: Kind,
    text: string,
    visibility: HistoryVisibility = 'all',
  ): HistoryRow {
    const combat = this.combats.get(table.instanceId);
    return this.history.insert({
      tableId: table.id,
      actorId,
      kind,
      text: text.slice(0, 300),
      visibility,
      ...(combat
        ? { combatId: combat.combatId, combatLabel: combat.label, round: combat.round }
        : {}),
    });
  }

  /**
   * Uma página do histórico para quem pediu: o dono vê as entradas de todos e as só dele; o
   * mestre, as de todos e as só do mestre. `combat` mostra o combate mais recente.
   */
  async page(
    table: TableRow,
    actorId: string,
    viewer: { userId: string; isGm: boolean },
    filter: HistoryFilter,
    page: number,
  ): Promise<HistoryPage> {
    const actor = await this.characters.assertCanView(table, actorId, viewer.userId, viewer.isGm, {
      offline: true,
    });
    const isOwner = this.characters.ownerDiscordIds(table, actor).includes(viewer.userId);
    const visibility: HistoryVisibility[] = ['all'];
    if (isOwner) visibility.push('owner');
    if (viewer.isGm) visibility.push('gm');
    const combatId = filter === 'combat' ? this.history.lastCombat(table.id, actorId) : undefined;
    if (filter === 'combat' && !combatId) {
      return { actorName: actor.name, rows: [], total: 0, page: 0, pageSize: HISTORY_PAGE_SIZE };
    }
    const current = Math.max(0, page);
    const { rows, total } = this.history.list({
      tableId: table.id,
      actorId,
      visibility,
      ...(combatId ? { combatId } : {}),
      limit: HISTORY_PAGE_SIZE,
      offset: current * HISTORY_PAGE_SIZE,
    });
    return { actorName: actor.name, rows, total, page: current, pageSize: HISTORY_PAGE_SIZE };
  }

  /** Apaga o que passou do prazo de guarda; roda uma vez por dia. */
  purge(now = new Date()): number {
    const limit = new Date(now.getTime() - HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    this.mirrored.deleteOlderThan(limit);
    return this.history.deleteOlderThan(limit);
  }

  private known(table: TableRow, actorId: string): boolean {
    return (
      this.cache.find(table.id, actorId) !== undefined ||
      this.threads.findByActor(table.id, actorId) !== undefined
    );
  }

  private async actorUpdated(
    table: TableRow,
    status: WorldStatus,
    actorId: string,
    userId: string | undefined,
  ): Promise<HistoryNotice[]> {
    if (!this.known(table, actorId)) return [];
    const before = this.cache.find(table.id, actorId);
    const after = await this.characters.sheet(table, actorId);
    // o que o bot alterou já foi registrado com o nome de quem pediu no Discord
    if (userId && userId === status.userId) return [];
    const lines = resourceChanges(before?.sheet as SheetView | undefined, after);
    if (lines.length === 0) return [];
    const users = await this.foundry.client(table.instanceId).listUsers();
    const by = users.find((u) => u.id === userId)?.name;
    const notices: HistoryNotice[] = [];
    for (const line of lines) {
      const text = by ? `${line}, por ${by}` : line;
      this.record(table, actorId, 'resource', text);
      // o dono não precisa ser avisado do que ele mesmo fez
      if (!userId || !before?.ownerUserIds.includes(userId)) {
        notices.push({ table, actorId, text });
      }
    }
    return notices;
  }

  private async whileAway(table: TableRow): Promise<void> {
    for (const row of this.cache.listByTable(table.id)) {
      if (!row.sheet) continue;
      try {
        const after = await this.characters.sheet(table, row.actorId);
        for (const line of resourceChanges(row.sheet as unknown as SheetView, after)) {
          this.record(table, row.actorId, 'absent', `${line}, enquanto o bot estava fora`);
        }
      } catch (error) {
        if (!(error instanceof ActorNotFoundError)) {
          this.logger.warn(`Ficha de ${row.actorName} não comparada: ${String(error)}`);
        }
      }
    }
  }

  private combat(
    table: TableRow,
    event: Extract<FoundryEvent, { type: 'combat' }>,
  ): HistoryNotice[] {
    const notices: HistoryNotice[] = [];
    const known = event.actorIds.filter((id) => this.known(table, id));
    if (event.action === 'started') {
      this.combats.set(table.instanceId, {
        combatId: event.combatId,
        label: event.label,
        round: event.round,
      });
      for (const actorId of known)
        this.record(table, actorId, 'combat', `Entrou em ${event.label}`);
    } else if (event.action === 'turn') {
      this.combats.set(table.instanceId, {
        combatId: event.combatId,
        label: event.label,
        round: event.round,
      });
      if (event.actorId && this.known(table, event.actorId)) {
        const name = this.cache.find(table.id, event.actorId)?.actorName ?? 'personagem';
        const text = `Início do turno de ${name}, rodada ${String(event.round)}`;
        this.record(table, event.actorId, 'combat', text);
        notices.push({ table, actorId: event.actorId, text });
      }
    } else {
      for (const actorId of known) this.record(table, actorId, 'combat', `Fim de ${event.label}`);
      this.combats.delete(table.instanceId);
    }
    return notices;
  }

  /**
   * Ação do personagem, vinda do chat. A visibilidade segue o modo: a cega não entra, porque
   * nem o dono a vê no Foundry, e a própria fica só com quem rolou.
   */
  private async action(table: TableRow, status: WorldStatus, message: ChatMessageData) {
    const actorId = message.speakerActorId;
    if (!actorId || !this.known(table, actorId) || message.mode === 'blindroll') return;
    let visibility: HistoryVisibility = 'all';
    if (message.mode === 'selfroll') {
      const users = await this.foundry.client(table.instanceId).listUsers();
      const author = users.find((u) => u.id === message.authorId);
      const fromGm = author?.isGM === true && message.authorId !== status.userId;
      visibility = fromGm ? 'gm' : 'owner';
    }
    const view = this.characters.adapter(table).describeChatMessage(message);
    const what =
      view.title ?? view.text?.split('\n')[0] ?? (view.rolls.length > 0 ? 'Rolagem' : '');
    if (!what && view.rolls.length === 0) return;
    const rolls =
      view.summary ?? view.rolls.map((r) => `${r.formula} = ${String(r.total)}`).join(', ');
    this.record(table, actorId, 'action', rolls ? `${what}: ${rolls}` : what, visibility);
  }
}
