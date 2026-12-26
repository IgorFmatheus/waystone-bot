import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DatabaseService } from './database.service.js';
import {
  characterThreads,
  tables,
  type CharacterThreadRow,
  type NewCharacterThreadRow,
  type TableRow,
} from './schema.js';

@Injectable()
export class CharacterThreadsRepository {
  constructor(private readonly database: DatabaseService) {}

  findByActor(tableId: number, actorId: string): CharacterThreadRow | undefined {
    return this.database.db
      .select()
      .from(characterThreads)
      .where(and(eq(characterThreads.tableId, tableId), eq(characterThreads.actorId, actorId)))
      .get();
  }

  findByThread(threadId: string): CharacterThreadRow | undefined {
    return this.database.db
      .select()
      .from(characterThreads)
      .where(eq(characterThreads.threadId, threadId))
      .get();
  }

  listByTable(tableId: number): CharacterThreadRow[] {
    return this.database.db
      .select()
      .from(characterThreads)
      .where(eq(characterThreads.tableId, tableId))
      .all();
  }

  /** Tópicos de um personagem em todas as mesas ativas de uma instância. */
  /** Tópicos das mesas ativas de uma instância, para reescrever os painéis ao reconectar. */
  listByInstance(instanceId: string): { thread: CharacterThreadRow; table: TableRow }[] {
    return this.database.db
      .select({ thread: characterThreads, table: tables })
      .from(characterThreads)
      .innerJoin(tables, eq(characterThreads.tableId, tables.id))
      .where(and(eq(tables.instanceId, instanceId), eq(tables.status, 'active')))
      .all();
  }

  listByInstanceActor(
    instanceId: string,
    actorId: string,
  ): { thread: CharacterThreadRow; table: TableRow }[] {
    return this.database.db
      .select({ thread: characterThreads, table: tables })
      .from(characterThreads)
      .innerJoin(tables, eq(characterThreads.tableId, tables.id))
      .where(
        and(
          eq(tables.instanceId, instanceId),
          eq(tables.status, 'active'),
          eq(characterThreads.actorId, actorId),
        ),
      )
      .all();
  }

  insert(row: NewCharacterThreadRow): CharacterThreadRow {
    return this.database.db.insert(characterThreads).values(row).returning().get();
  }

  update(id: number, changes: Partial<NewCharacterThreadRow>): CharacterThreadRow {
    return this.database.db
      .update(characterThreads)
      .set(changes)
      .where(eq(characterThreads.id, id))
      .returning()
      .get();
  }

  delete(id: number): void {
    this.database.db.delete(characterThreads).where(eq(characterThreads.id, id)).run();
  }
}
