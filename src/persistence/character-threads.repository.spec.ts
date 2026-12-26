import { beforeEach, describe, expect, it } from 'vitest';
import { CharacterThreadsRepository } from './character-threads.repository.js';
import { TablesRepository } from './tables.repository.js';
import { inMemoryDatabase, tableRow } from './testing.js';

describe('CharacterThreadsRepository', () => {
  let tables: TablesRepository;
  let threads: CharacterThreadsRepository;

  beforeEach(() => {
    const database = inMemoryDatabase();
    tables = new TablesRepository(database);
    threads = new CharacterThreadsRepository(database);
  });

  it('guarda um tópico por personagem em cada mesa', () => {
    const { id } = tables.insert(tableRow());
    threads.insert({ tableId: id, actorId: 'helena', actorName: 'Helena', threadId: 't1' });

    expect(threads.findByThread('t1')?.actorId).toBe('helena');
    expect(() =>
      threads.insert({ tableId: id, actorId: 'helena', actorName: 'Helena', threadId: 't2' }),
    ).toThrow(/UNIQUE/);
  });

  it('acha os tópicos de um personagem só em mesas ativas da instância', () => {
    const active = tables.insert(tableRow());
    const suspended = tables.insert(tableRow({ guildId: 'guild-2', worldId: 'outro' }));
    tables.setGuildStatus('guild-2', 'suspended');
    threads.insert({ tableId: active.id, actorId: 'helena', actorName: 'Helena', threadId: 't1' });
    threads.insert({
      tableId: suspended.id,
      actorId: 'helena',
      actorName: 'Helena',
      threadId: 't2',
    });

    const found = threads.listByInstanceActor('vampire', 'helena');

    expect(found.map((f) => f.thread.threadId)).toEqual(['t1']);
  });
});
