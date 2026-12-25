import { Injectable } from '@nestjs/common';
import { and, eq, isNotNull, lt } from 'drizzle-orm';
import { DatabaseService } from './database.service.js';
import { links, tables, type LinkRow, type NewLinkRow, type TableRow } from './schema.js';

@Injectable()
export class LinksRepository {
  constructor(private readonly database: DatabaseService) {}

  findById(id: number): LinkRow | undefined {
    return this.database.db.select().from(links).where(eq(links.id, id)).get();
  }

  findByDiscordUser(tableId: number, discordUserId: string): LinkRow | undefined {
    return this.database.db
      .select()
      .from(links)
      .where(and(eq(links.tableId, tableId), eq(links.discordUserId, discordUserId)))
      .get();
  }

  findByFoundryUser(tableId: number, foundryUserId: string): LinkRow | undefined {
    return this.database.db
      .select()
      .from(links)
      .where(and(eq(links.tableId, tableId), eq(links.foundryUserId, foundryUserId)))
      .get();
  }

  listByTable(tableId: number): LinkRow[] {
    return this.database.db.select().from(links).where(eq(links.tableId, tableId)).all();
  }

  /** Vínculos de uma conta do Discord nas mesas de um servidor, com a mesa de cada um. */
  listByDiscordUserInGuild(
    guildId: string,
    discordUserId: string,
  ): { link: LinkRow; table: TableRow }[] {
    return this.database.db
      .select({ link: links, table: tables })
      .from(links)
      .innerJoin(tables, eq(links.tableId, tables.id))
      .where(and(eq(tables.guildId, guildId), eq(links.discordUserId, discordUserId)))
      .all();
  }

  listActiveByTable(tableId: number): LinkRow[] {
    return this.database.db
      .select()
      .from(links)
      .where(and(eq(links.tableId, tableId), eq(links.status, 'active')))
      .all();
  }

  insert(row: NewLinkRow): LinkRow {
    return this.database.db.insert(links).values(row).returning().get();
  }

  update(id: number, changes: Partial<NewLinkRow>): LinkRow {
    return this.database.db.update(links).set(changes).where(eq(links.id, id)).returning().get();
  }

  delete(id: number): void {
    this.database.db.delete(links).where(eq(links.id, id)).run();
  }

  /** Apaga os pedidos pendentes vencidos; devolve quantos saíram. */
  deleteExpired(now: Date): number {
    return this.database.db
      .delete(links)
      .where(and(eq(links.status, 'pending'), isNotNull(links.expiresAt), lt(links.expiresAt, now)))
      .run().changes;
  }
}
