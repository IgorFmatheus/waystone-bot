import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DatabaseService } from './database.service.js';
import { tables, type NewTableRow, type TableRow } from './schema.js';

@Injectable()
export class TablesRepository {
  constructor(private readonly database: DatabaseService) {}

  findByWorld(instanceId: string, worldId: string): TableRow | undefined {
    return this.database.db
      .select()
      .from(tables)
      .where(and(eq(tables.instanceId, instanceId), eq(tables.worldId, worldId)))
      .get();
  }

  listByGuild(guildId: string): TableRow[] {
    return this.database.db.select().from(tables).where(eq(tables.guildId, guildId)).all();
  }

  insert(row: NewTableRow): TableRow {
    return this.database.db.insert(tables).values(row).returning().get();
  }
}
