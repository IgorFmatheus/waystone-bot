import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoundryInstanceConfig } from '../../config/instances.js';
import { FakeFoundryClient } from '../../foundry/fake/fake-foundry-client.js';
import { sampleWorld } from '../../foundry/fake/sample-world.js';
import type { FoundryConnections } from '../../foundry/foundry-connections.js';
import { LinksRepository } from '../../persistence/links.repository.js';
import type { TableRow } from '../../persistence/schema.js';
import { TablesRepository } from '../../persistence/tables.repository.js';
import { inMemoryDatabase, tableRow } from '../../persistence/testing.js';
import { LINK_TTL_MS, LinkService } from './link.service.js';

const GM = 'gm-discord';
const ANA = 'ana-discord';
const BRUNO = 'bruno-discord';

describe('LinkService', () => {
  let world: ReturnType<typeof sampleWorld>;
  let links: LinksRepository;
  let tables: TablesRepository;
  let service: LinkService;
  let table: TableRow;

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-25T12:00:00Z'), toFake: ['Date'] });
    world = sampleWorld();
    const instance: FoundryInstanceConfig = {
      id: 'vampire',
      url: 'http://vampire:30004',
      usuario: 'Waystone',
      senhaEnv: 'SENHA',
      servidores: ['guild-1'],
      mestres: [GM],
    };
    const client = new FakeFoundryClient(world);
    const connections = {
      instances: () => [instance],
      client: () => client,
    } as unknown as FoundryConnections;
    const database = inMemoryDatabase();
    tables = new TablesRepository(database);
    links = new LinksRepository(database);
    service = new LinkService(connections, tables, links);
    table = tables.insert(tableRow());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('isTableGm', () => {
    it('reconhece o mestre pelo cargo ou pelo instances.yaml', () => {
      expect(service.isTableGm(table, 'outro', ['role-mestre'])).toBe(true);
      expect(service.isTableGm(table, GM, [])).toBe(true);
      expect(service.isTableGm(table, ANA, ['role-jogador'])).toBe(false);
    });
  });

  it('acha a mesa pelo canal e recusa mesas suspensas', () => {
    expect(service.tableForCategory('guild-1', 'cat').id).toBe(table.id);
    expect(() => service.tableForCategory('guild-1', null)).toThrow(/canal da mesa/);
    tables.setGuildStatus('guild-1', 'suspended');
    expect(() => service.tableForCategory('guild-1', 'cat')).toThrow(/suspensa/);
  });

  describe('convite do mestre', () => {
    it('fica pendente até o jogador aceitar, e expira em 7 dias', async () => {
      const link = await service.requestByGm(table, GM, ANA, 'user-ana');

      expect(link).toMatchObject({ status: 'pending', gmConfirmedBy: GM, playerConfirmed: false });
      expect(link.expiresAt?.getTime()).toBe(Date.now() + LINK_TTL_MS);

      const active = await service.confirm(link.id, ANA, 'player', false);
      expect(active).toMatchObject({ status: 'active', expiresAt: null });
      expect(active.activatedAt).toBeInstanceOf(Date);
    });

    it('só o jogador convidado aceita', async () => {
      const link = await service.requestByGm(table, GM, ANA, 'user-ana');

      await expect(service.confirm(link.id, BRUNO, 'player', false)).rejects.toThrow(
        /outra pessoa/,
      );
    });

    it('ativa na hora quando o mestre vincula a si mesmo', async () => {
      const link = await service.requestByGm(table, GM, GM, 'gamemaster');

      expect(link).toMatchObject({ status: 'active', playerConfirmed: true });
    });

    it('não vincula usuários de mestre a jogadores', async () => {
      await expect(service.requestByGm(table, GM, ANA, 'gamemaster')).rejects.toThrow(
        /próprio mestre/,
      );
    });
  });

  describe('pedido do jogador', () => {
    it('fica pendente até um mestre aprovar', async () => {
      const link = await service.requestByPlayer(table, ANA, 'user-ana', false);
      expect(link).toMatchObject({ status: 'pending', playerConfirmed: true, gmConfirmedBy: null });

      await expect(service.confirm(link.id, BRUNO, 'gm', false)).rejects.toThrow(/Só o mestre/);
      await expect(service.confirm(link.id, GM, 'gm', true)).resolves.toMatchObject({
        status: 'active',
        gmConfirmedBy: GM,
      });
    });

    it('não deixa o jogador escolher um usuário de mestre', async () => {
      await expect(service.requestByPlayer(table, ANA, 'gamemaster', false)).rejects.toThrow(
        /de mestre/,
      );
    });
  });

  it('impede dois vínculos para a mesma conta ou o mesmo usuário do Foundry', async () => {
    await service.requestByGm(table, GM, ANA, 'user-ana');

    await expect(service.requestByPlayer(table, ANA, 'user-bruno', false)).rejects.toThrow(
      /pedido de vínculo pendente/,
    );
    await expect(service.requestByPlayer(table, BRUNO, 'user-ana', false)).rejects.toThrow(
      /Ana já está vinculado/,
    );
  });

  it('esconde dos jogadores os usuários de mestre e os já vinculados', async () => {
    await service.requestByGm(table, GM, ANA, 'user-ana');

    const ids = (users: { id: string }[]) => users.map((u) => u.id);
    expect(ids(await service.availableFoundryUsers(table, false))).toEqual([
      'user-bruno',
      'user-carla',
    ]);
    expect(ids(await service.availableFoundryUsers(table, true))).toContain('gamemaster');
  });

  it('recusa pedidos vencidos e libera o usuário do Foundry', async () => {
    const link = await service.requestByGm(table, GM, ANA, 'user-ana');
    vi.setSystemTime(Date.now() + LINK_TTL_MS + 1000);

    await expect(service.confirm(link.id, ANA, 'player', false)).rejects.toThrow(/expirou/);
    await expect(service.requestByPlayer(table, BRUNO, 'user-ana', false)).resolves.toMatchObject({
      discordUserId: BRUNO,
    });
  });

  it('confere o usuário no Foundry de novo ao ativar', async () => {
    const link = await service.requestByGm(table, GM, ANA, 'user-ana');
    world.users = world.users.filter((u) => u.id !== 'user-ana');

    await expect(service.confirm(link.id, ANA, 'player', false)).rejects.toThrow(/não existe mais/);
    expect(links.findById(link.id)).toBeUndefined();
  });

  it('recusa e desfaz o vínculo', async () => {
    const pending = await service.requestByPlayer(table, ANA, 'user-ana', false);
    expect(service.decline(pending.id, GM, 'gm', true).id).toBe(pending.id);
    expect(links.findById(pending.id)).toBeUndefined();

    const active = await service.requestByGm(table, GM, GM, 'gamemaster');
    expect(service.unlink(table, GM).id).toBe(active.id);
    expect(() => service.unlink(table, GM)).toThrow(/Não há vínculo/);
  });
});
