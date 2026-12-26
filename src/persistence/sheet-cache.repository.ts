import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DatabaseService } from './database.service.js';
import { sheetCache, type SheetCacheRow } from './schema.js';

export interface CachedOwners {
  tableId: number;
  actorId: string;
  actorName: string;
  ownerUserIds: string[];
}

@Injectable()
export class SheetCacheRepository {
  constructor(private readonly database: DatabaseService) {}

  find(tableId: number, actorId: string): SheetCacheRow | undefined {
    return this.database.db
      .select()
      .from(sheetCache)
      .where(and(eq(sheetCache.tableId, tableId), eq(sheetCache.actorId, actorId)))
      .get();
  }

  listByTable(tableId: number): SheetCacheRow[] {
    return this.database.db.select().from(sheetCache).where(eq(sheetCache.tableId, tableId)).all();
  }

  /** Guarda nome e donos; a ficha salva antes continua lá. */
  saveOwners(owners: CachedOwners, now = new Date()): void {
    this.database.db
      .insert(sheetCache)
      .values({ ...owners, savedAt: now })
      .onConflictDoUpdate({
        target: [sheetCache.tableId, sheetCache.actorId],
        set: { actorName: owners.actorName, ownerUserIds: owners.ownerUserIds, savedAt: now },
      })
      .run();
  }

  saveSheet(owners: CachedOwners, sheet: Record<string, unknown>, now = new Date()): void {
    this.database.db
      .insert(sheetCache)
      .values({ ...owners, sheet, savedAt: now })
      .onConflictDoUpdate({
        target: [sheetCache.tableId, sheetCache.actorId],
        set: {
          actorName: owners.actorName,
          ownerUserIds: owners.ownerUserIds,
          sheet,
          savedAt: now,
        },
      })
      .run();
  }
}
