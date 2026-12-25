import { beforeEach, describe, expect, it } from 'vitest';
import { LinksRepository } from './links.repository.js';
import type { NewLinkRow } from './schema.js';
import { TablesRepository } from './tables.repository.js';
import { inMemoryDatabase, tableRow } from './testing.js';

describe('LinksRepository', () => {
  let tables: TablesRepository;
  let links: LinksRepository;
  let tableId: number;

  const link = (overrides: Partial<NewLinkRow> = {}): NewLinkRow => ({
    tableId,
    discordUserId: 'ana',
    foundryUserId: 'user-ana',
    foundryUserName: 'Ana',
    initiatedBy: 'gm',
    ...overrides,
  });

  beforeEach(() => {
    const database = inMemoryDatabase();
    tables = new TablesRepository(database);
    links = new LinksRepository(database);
    tableId = tables.insert(tableRow()).id;
  });

  it('não repete a conta do Discord nem o usuário do Foundry na mesma mesa', () => {
    links.insert(link());

    expect(() => links.insert(link({ foundryUserId: 'user-x' }))).toThrow(/UNIQUE/);
    expect(() => links.insert(link({ discordUserId: 'outra' }))).toThrow(/UNIQUE/);
  });

  it('apaga os vínculos junto com a mesa', () => {
    const row = links.insert(link());
    tables.delete(tableId);

    expect(links.findById(row.id)).toBeUndefined();
  });

  it('apaga só os pendentes vencidos', () => {
    const now = new Date('2026-12-25T12:00:00Z');
    links.insert(link({ expiresAt: new Date('2026-12-24T12:00:00Z') }));
    links.insert(
      link({
        discordUserId: 'bruno',
        foundryUserId: 'user-bruno',
        expiresAt: new Date('2026-12-26T12:00:00Z'),
      }),
    );
    links.insert(
      link({
        discordUserId: 'carla',
        foundryUserId: 'user-carla',
        status: 'active',
        expiresAt: new Date(0),
      }),
    );

    expect(links.deleteExpired(now)).toBe(1);
    expect(links.listByTable(tableId).map((l) => l.discordUserId)).toEqual(['bruno', 'carla']);
  });

  it('lista os vínculos de um jogador só no servidor pedido', () => {
    links.insert(link());
    const other = tables.insert(tableRow({ guildId: 'guild-2', instanceId: 'outra' }));
    links.insert(link({ tableId: other.id }));

    const result = links.listByDiscordUserInGuild('guild-1', 'ana');

    expect(result.map((r) => r.table.guildId)).toEqual(['guild-1']);
  });

  it('acha a mesa pela categoria do canal', () => {
    expect(tables.findByCategory('guild-1', 'cat')?.id).toBe(tableId);
    expect(tables.findByCategory('guild-2', 'cat')).toBeUndefined();
  });
});
