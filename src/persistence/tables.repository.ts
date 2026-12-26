import { Injectable } from '@nestjs/common';
import { and, eq, ne } from 'drizzle-orm';
import { DatabaseService } from './database.service.js';
import { tables, type NewTableRow, type TableRow } from './schema.js';

@Injectable()
export class TablesRepository {
  constructor(private readonly database: DatabaseService) {}

  findById(id: number): TableRow | undefined {
    return this.database.db.select().from(tables).where(eq(tables.id, id)).get();
  }

  findByWorld(instanceId: string, worldId: string): TableRow | undefined {
    return this.database.db
      .select()
      .from(tables)
      .where(and(eq(tables.instanceId, instanceId), eq(tables.worldId, worldId)))
      .get();
  }

  /** A mesa dona de uma categoria do Discord; é assim que um canal define o contexto. */
  findByCategory(guildId: string, categoryId: string): TableRow | undefined {
    return this.database.db
      .select()
      .from(tables)
      .where(and(eq(tables.guildId, guildId), eq(tables.categoryId, categoryId)))
      .get();
  }

  setInvitesChannel(id: number, channelId: string): void {
    this.database.db
      .update(tables)
      .set({ invitesChannelId: channelId })
      .where(eq(tables.id, id))
      .run();
  }

  listByInstance(instanceId: string): TableRow[] {
    return this.database.db.select().from(tables).where(eq(tables.instanceId, instanceId)).all();
  }

  listByGuild(guildId: string): TableRow[] {
    return this.database.db.select().from(tables).where(eq(tables.guildId, guildId)).all();
  }

  insert(row: NewTableRow): TableRow {
    return this.database.db.insert(tables).values(row).returning().get();
  }

  delete(id: number): void {
    this.database.db.delete(tables).where(eq(tables.id, id)).run();
  }

  /** Suspende ou reativa todas as mesas de um servidor; devolve quantas mudaram. */
  setGuildStatus(guildId: string, status: TableRow['status']): number {
    return this.database.db
      .update(tables)
      .set({ status })
      .where(and(eq(tables.guildId, guildId), ne(tables.status, status)))
      .run().changes;
  }
}
