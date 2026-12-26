import { Injectable } from '@nestjs/common';
import { and, eq, lt } from 'drizzle-orm';
import { DatabaseService } from './database.service.js';
import { mirroredMessages, type MirroredMessageRow } from './schema.js';

@Injectable()
export class MirroredMessagesRepository {
  constructor(private readonly database: DatabaseService) {}

  insert(row: {
    tableId: number;
    foundryMessageId: string;
    channelId: string;
    discordMessageId: string;
  }): void {
    this.database.db.insert(mirroredMessages).values(row).run();
  }

  listByFoundryMessage(tableId: number, foundryMessageId: string): MirroredMessageRow[] {
    return this.database.db
      .select()
      .from(mirroredMessages)
      .where(
        and(
          eq(mirroredMessages.tableId, tableId),
          eq(mirroredMessages.foundryMessageId, foundryMessageId),
        ),
      )
      .all();
  }

  deleteByFoundryMessage(tableId: number, foundryMessageId: string): void {
    this.database.db
      .delete(mirroredMessages)
      .where(
        and(
          eq(mirroredMessages.tableId, tableId),
          eq(mirroredMessages.foundryMessageId, foundryMessageId),
        ),
      )
      .run();
  }

  /** Esquece as ligações antigas; editar uma mensagem de meses atrás não vale a guarda. */
  deleteOlderThan(date: Date): number {
    return this.database.db
      .delete(mirroredMessages)
      .where(lt(mirroredMessages.createdAt, date))
      .run().changes;
  }
}
