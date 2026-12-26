import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, inArray, isNotNull, lt } from 'drizzle-orm';
import { DatabaseService } from './database.service.js';
import {
  historyEntries,
  type HistoryRow,
  type HistoryVisibility,
  type NewHistoryRow,
} from './schema.js';

export interface HistoryQuery {
  tableId: number;
  actorId: string;
  visibility: HistoryVisibility[];
  /** Só as entradas deste combate. */
  combatId?: string;
  limit: number;
  offset: number;
}

@Injectable()
export class HistoryRepository {
  constructor(private readonly database: DatabaseService) {}

  insert(row: NewHistoryRow): HistoryRow {
    return this.database.db.insert(historyEntries).values(row).returning().get();
  }

  /** Página de entradas, das mais novas para as mais antigas, e o total do filtro. */
  list(query: HistoryQuery): { rows: HistoryRow[]; total: number } {
    const where = and(
      eq(historyEntries.tableId, query.tableId),
      eq(historyEntries.actorId, query.actorId),
      inArray(historyEntries.visibility, query.visibility),
      query.combatId ? eq(historyEntries.combatId, query.combatId) : undefined,
    );
    const rows = this.database.db
      .select()
      .from(historyEntries)
      .where(where)
      .orderBy(desc(historyEntries.id))
      .limit(query.limit)
      .offset(query.offset)
      .all();
    const total = this.database.db.select({ n: count() }).from(historyEntries).where(where).get();
    return { rows, total: total?.n ?? 0 };
  }

  /** Combate mais recente em que o personagem apareceu. */
  lastCombat(tableId: number, actorId: string): string | undefined {
    return (
      this.database.db
        .select({ combatId: historyEntries.combatId })
        .from(historyEntries)
        .where(
          and(
            eq(historyEntries.tableId, tableId),
            eq(historyEntries.actorId, actorId),
            isNotNull(historyEntries.combatId),
          ),
        )
        .orderBy(desc(historyEntries.id))
        .limit(1)
        .get()?.combatId ?? undefined
    );
  }

  deleteOlderThan(date: Date): number {
    return this.database.db.delete(historyEntries).where(lt(historyEntries.createdAt, date)).run()
      .changes;
  }
}
