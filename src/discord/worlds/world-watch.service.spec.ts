import type { Client } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoundryConnections } from '../../foundry/foundry-connections.js';
import { TablesRepository } from '../../persistence/tables.repository.js';
import { inMemoryDatabase, tableRow } from '../../persistence/testing.js';
import { WorldWatchService } from './world-watch.service.js';

const ONLINE = { online: true, worldId: 'mundo-de-teste' };

describe('WorldWatchService', () => {
  let sent: { channelId: string; content: string }[];
  let service: WorldWatchService;

  beforeEach(() => {
    vi.useFakeTimers();
    const tables = new TablesRepository(inMemoryDatabase());
    const table = tables.insert(tableRow({ worldId: 'mundo-de-teste', instanceId: 'vampire' }));
    sent = [];
    const guild = {
      channels: {
        fetch: (channelId: string) =>
          Promise.resolve({
            isSendable: () => true,
            send: ({ content }: { content: string }) => {
              sent.push({ channelId, content });
              return Promise.resolve();
            },
          }),
      },
    };
    const client = {
      guilds: { cache: { get: (id: string) => (id === table.guildId ? guild : undefined) } },
    } as unknown as Client;
    service = new WorldWatchService({} as FoundryConnections, tables, client);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('avisa #mestre quando o mundo fica fora por dois minutos, e quando volta', async () => {
    service.onStatus('vampire', ONLINE);
    service.onStatus('vampire', { online: false });
    service.onStatus('vampire', { online: false });

    await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
    expect(sent).toEqual([
      {
        channelId: 'mestre',
        content: expect.stringContaining('fora do ar há 2 minutos') as unknown,
      },
    ]);

    service.onStatus('vampire', ONLINE);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent[1]?.content).toMatch(/voltou ao ar/);
  });

  it('não avisa quedas curtas, como o reinício diário', async () => {
    service.onStatus('vampire', ONLINE);
    service.onStatus('vampire', { online: false });
    await vi.advanceTimersByTimeAsync(30_000);
    service.onStatus('vampire', ONLINE);
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);

    expect(sent).toEqual([]);
  });

  it('não avisa nada de instâncias que nunca abriram um mundo cadastrado', async () => {
    service.onStatus('outra', { online: false });
    service.onStatus('vampire', { online: true, worldId: 'sem-mesa' });
    service.onStatus('vampire', { online: false });
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);

    expect(sent).toEqual([]);
  });
});
