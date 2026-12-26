import type { Guild } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RollOutcome } from '../../application/rolls/roll.service.js';
import type { RollMode } from '../../foundry/foundry-client.js';
import { CharacterThreadsRepository } from '../../persistence/character-threads.repository.js';
import type { TableRow } from '../../persistence/schema.js';
import { TablesRepository } from '../../persistence/tables.repository.js';
import { inMemoryDatabase, tableRow } from '../../persistence/testing.js';
import type { CharacterThreadsService } from '../characters/character-threads.service.js';
import { RollPublisher } from './roll-publisher.service.js';

function outcome(mode: RollMode): RollOutcome {
  return { actorName: 'Helena', mode, result: { formula: '1d20 + 3', total: 17, dice: [] } };
}

describe('RollPublisher', () => {
  let table: TableRow;
  let threads: CharacterThreadsRepository;
  let publisher: RollPublisher;
  let sent: string[];
  let guild: Guild;
  const refreshPanel = vi.fn(() => Promise.resolve());

  beforeEach(() => {
    const database = inMemoryDatabase();
    table = new TablesRepository(database).insert(tableRow());
    threads = new CharacterThreadsRepository(database);
    publisher = new RollPublisher(threads, { refreshPanel } as unknown as CharacterThreadsService);
    sent = [];
    guild = {
      channels: {
        fetch: (id: string) =>
          Promise.resolve({
            isSendable: () => true,
            send: () => Promise.resolve(sent.push(id)),
          }),
      },
    } as unknown as Guild;
    refreshPanel.mockClear();
  });

  const publish = (mode: RollMode, isGm = false) =>
    publisher.publish(guild, table, 'helena', { userId: 'ana', isGm }, outcome(mode));

  it('manda a pública para #mesa', async () => {
    const published = await publish('publicroll');

    expect(sent).toEqual([table.tableChannelId]);
    expect(published.summary).toContain('**17**');
    expect(published.privateResult).toBeUndefined();
  });

  it('manda a privada para o tópico e #mestre, e atualiza o painel', async () => {
    threads.insert({ tableId: table.id, actorId: 'helena', actorName: 'Helena', threadId: 't1' });

    await publish('gmroll');

    expect(sent).toEqual(['t1', table.gmChannelId]);
    expect(refreshPanel).toHaveBeenCalledOnce();
  });

  it('manda a privada só para #mestre quando não há tópico, como um NPC', async () => {
    await publish('gmroll');

    expect(sent).toEqual([table.gmChannelId]);
  });

  it('manda a cega só para #mestre, sem mostrar o total a quem rolou', async () => {
    const published = await publish('blindroll');

    expect(sent).toEqual([table.gmChannelId]);
    expect(published.summary).not.toContain('17');
    expect(published.privateResult).toBeUndefined();
  });

  it('não publica a própria, que fica só para quem rolou', async () => {
    const published = await publish('selfroll');

    expect(sent).toEqual([]);
    expect(published.privateResult?.embeds[0]?.toJSON().title).toBe('Helena: 17');
  });

  it('manda a própria do mestre com um NPC para #mestre', async () => {
    await publish('selfroll', true);

    expect(sent).toEqual([table.gmChannelId]);
  });
});
