import { ChannelType, type Guild } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { CharacterService } from '../../application/characters/character.service.js';
import { FakeFoundryClient } from '../../foundry/fake/fake-foundry-client.js';
import type { FoundryConnections } from '../../foundry/foundry-connections.js';
import { CharacterThreadsRepository } from '../../persistence/character-threads.repository.js';
import { LinksRepository } from '../../persistence/links.repository.js';
import type { LinkRow, TableRow } from '../../persistence/schema.js';
import { SheetCacheRepository } from '../../persistence/sheet-cache.repository.js';
import { TablesRepository } from '../../persistence/tables.repository.js';
import { inMemoryDatabase, tableRow } from '../../persistence/testing.js';
import { SystemRegistry } from '../../systems/core/system-registry.js';
import { CharacterThreadsService } from './character-threads.service.js';

interface FakeThread {
  id: string;
  archived: boolean;
  members: Set<string>;
  messages: Map<string, unknown>;
  pinned: string[];
}

/** Servidor falso com #personagens e tópicos privados em memória. */
function fakeGuild() {
  const threads = new Map<string, FakeThread>();
  let next = 0;
  const asChannel = (t: FakeThread) => ({
    id: t.id,
    get archived() {
      return t.archived;
    },
    isThread: () => true,
    toString: () => `<#${t.id}>`,
    setArchived: (value: boolean) => Promise.resolve((t.archived = value)),
    members: {
      add: (id: string) => Promise.resolve(t.members.add(id)),
      remove: (id: string) => Promise.resolve(t.members.delete(id)),
    },
    messages: {
      edit: (id: string, payload: unknown) => {
        if (!t.messages.has(id)) return Promise.reject(new Error('Unknown Message'));
        t.messages.set(id, payload);
        return Promise.resolve();
      },
    },
    send: (payload: unknown) => {
      const id = `m${++next}`;
      t.messages.set(id, payload);
      return Promise.resolve({ id, pin: () => Promise.resolve(t.pinned.push(id)) });
    },
  });
  const characters = {
    type: ChannelType.GuildText,
    threads: {
      create: ({ type }: { type: ChannelType }) => {
        expect(type).toBe(ChannelType.PrivateThread);
        const t: FakeThread = {
          id: `t${++next}`,
          archived: false,
          members: new Set(),
          messages: new Map(),
          pinned: [],
        };
        threads.set(t.id, t);
        return Promise.resolve(asChannel(t));
      },
    },
  };
  const guild = {
    channels: {
      fetch: (id: string) => {
        if (id === 'personagens') return Promise.resolve(characters);
        const t = threads.get(id);
        return t ? Promise.resolve(asChannel(t)) : Promise.reject(new Error('Unknown Channel'));
      },
    },
  };
  return { guild: guild as unknown as Guild, threads };
}

describe('CharacterThreadsService', () => {
  let table: TableRow;
  let links: LinksRepository;
  let rows: CharacterThreadsRepository;
  let service: CharacterThreadsService;
  let client: FakeFoundryClient;

  const link = (discordUserId: string, foundryUserId: string): LinkRow =>
    links.insert({
      tableId: table.id,
      discordUserId,
      foundryUserId,
      foundryUserName: foundryUserId,
      initiatedBy: 'gm',
      status: 'active',
    });

  beforeEach(() => {
    client = new FakeFoundryClient();
    const connections = {
      client: () => client,
      instance: () => ({ url: 'https://foundry.example' }),
    } as unknown as FoundryConnections;
    const database = inMemoryDatabase();
    links = new LinksRepository(database);
    rows = new CharacterThreadsRepository(database);
    table = new TablesRepository(database).insert(
      tableRow({ systemId: 'waystone-fake', worldId: 'mundo-de-teste' }),
    );
    const characters = new CharacterService(
      connections,
      new SystemRegistry(),
      rows,
      links,
      new SheetCacheRepository(database),
    );
    service = new CharacterThreadsService(characters);
  });

  it('cria o tópico do personagem principal com o painel fixado', async () => {
    const { guild, threads } = fakeGuild();

    const note = await service.onLinkActivated(guild, table, link('ana', 'user-ana'));

    const row = rows.findByActor(table.id, 'helena');
    const thread = threads.get(row?.threadId ?? '');
    expect(note).toBe(`O painel de Helena está em <#${row?.threadId}>.`);
    expect([...(thread?.members ?? [])]).toEqual(['ana']);
    expect(thread?.pinned).toEqual([row?.panelMessageId]);
  });

  it('explica quando o usuário do Foundry não tem personagem', async () => {
    const { guild } = fakeGuild();

    await expect(
      service.onLinkActivated(guild, table, link('carla', 'user-carla')),
    ).resolves.toMatch(/não tem personagem selecionado/);
  });

  it('reaproveita o tópico e recria o painel apagado', async () => {
    const { guild, threads } = fakeGuild();
    await service.onLinkActivated(guild, table, link('ana', 'user-ana'));
    const first = rows.findByActor(table.id, 'helena');
    const thread = threads.get(first?.threadId ?? '');
    thread?.messages.clear();

    await service.ensureThread(guild, table, await client.getActor('helena'));

    const again = rows.findByActor(table.id, 'helena');
    expect(again?.threadId).toBe(first?.threadId);
    expect(again?.panelMessageId).not.toBe(first?.panelMessageId);
    expect(threads.size).toBe(1);
  });

  it('recria o tópico apagado e desarquiva o arquivado', async () => {
    const { guild, threads } = fakeGuild();
    await service.onLinkActivated(guild, table, link('ana', 'user-ana'));
    const first = rows.findByActor(table.id, 'helena')?.threadId ?? '';
    threads.delete(first);

    await service.ensureThread(guild, table, await client.getActor('helena'));
    const second = rows.findByActor(table.id, 'helena')?.threadId ?? '';
    expect(second).not.toBe(first);

    const stored = threads.get(second);
    if (stored) stored.archived = true;
    await service.ensureThread(guild, table, await client.getActor('helena'));
    expect(threads.get(second)?.archived).toBe(false);
  });

  it('tira o jogador dos tópicos da mesa', async () => {
    const { guild, threads } = fakeGuild();
    await service.onLinkActivated(guild, table, link('ana', 'user-ana'));

    await service.removeMember(guild, table, 'ana');

    expect([...threads.values()].every((t) => !t.members.has('ana'))).toBe(true);
  });
});
