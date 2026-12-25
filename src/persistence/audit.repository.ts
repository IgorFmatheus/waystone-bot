import { Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { DatabaseService } from './database.service.js';
import { auditLog, type AuditRow, type NewAuditRow } from './schema.js';

@Injectable()
export class AuditRepository {
  constructor(private readonly database: DatabaseService) {}

  insert(row: NewAuditRow): AuditRow {
    return this.database.db.insert(auditLog).values(row).returning().get();
  }

  /** Últimas alterações de um personagem, das mais novas para as mais antigas. */
  listByActor(tableId: number, actorId: string, limit = 50): AuditRow[] {
    return this.database.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.tableId, tableId), eq(auditLog.actorId, actorId)))
      .orderBy(desc(auditLog.id))
      .limit(limit)
      .all();
  }
}
