import { beforeEach, describe, expect, it } from 'vitest';
import { WorldOfflineError } from '../../foundry/foundry-client.js';
import { FakeFoundryClient } from '../../foundry/fake/fake-foundry-client.js';
import { sampleWorld } from '../../foundry/fake/sample-world.js';
import type { FoundryConnections } from '../../foundry/foundry-connections.js';
import { CharacterThreadsRepository } from '../../persistence/character-threads.repository.js';
import { LinksRepository } from '../../persistence/links.repository.js';
import type { TableRow } from '../../persistence/schema.js';
import { SheetCacheRepository } from '../../persistence/sheet-cache.repository.js';
import { TablesRepository } from '../../persistence/tables.repository.js';
import { inMemoryDatabase, tableRow } from '../../persistence/testing.js';
import { SystemRegistry } from '../../systems/core/system-registry.js';
import { CharacterService, portraitUrl } from './character.service.js';

describe('CharacterService', () => {
  let world: ReturnType<typeof sampleWorld>;
  let links: LinksRepository;
  let threads: CharacterThreadsRepository;
  let service: CharacterService;
  let table: TableRow;
  let client: FakeFoundryClient;

  const activeLink = (discordUserId: string, foundryUserId: string) =>
    links.insert({
      tableId: table.id,
      discordUserId,
      foundryUserId,
      foundryUserName: foundryUserId,
      initiatedBy: 'gm',
      status: 'active',
    });

  beforeEach(() => {
    world = sampleWorld();
    client = new FakeFoundryClient(world);
    const connections = {
      client: () => client,
      instance: () => ({ url: 'https://foundry.example' }),
    } as unknown as FoundryConnections;
    const database = inMemoryDatabase();
    links = new LinksRepository(database);
    threads = new CharacterThreadsRepository(database);
    table = new TablesRepository(database).insert(
      tableRow({ systemId: 'waystone-fake', worldId: 'mundo-de-teste' }),
    );
    service = new CharacterService(
      connections,
      new SystemRegistry(),
      threads,
      links,
      new SheetCacheRepository(database),
    );
  });

  it('acha o personagem selecionado no usuário do Foundry', async () => {
    await expect(service.mainCharacter(table, 'user-ana')).resolves.toMatchObject({ id: 'helena' });
    await expect(service.mainCharacter(table, 'user-carla')).resolves.toBeUndefined();
  });

  it('explica quando a instância está com outro mundo aberto', async () => {
    world.worldId = 'outro-mundo';
    world.worldTitle = 'Outro Mundo';

    await expect(service.mainCharacter(table, 'user-ana')).rejects.toThrow(
      /outro mundo aberto \(Outro Mundo\), não o desta mesa/,
    );
    await expect(service.mainCharacter(table, 'user-ana')).rejects.toBeInstanceOf(
      WorldOfflineError,
    );
    client.setOnline(false);
    await expect(service.mainCharacter(table, 'user-ana')).rejects.toThrow(/está fechado/);
  });

  it('sem personagem selecionado, usa a única ficha de que o usuário é dono', async () => {
    const carla = world.users.find((u) => u.id === 'user-carla');
    if (carla) carla.characterId = undefined;
    world.actors[1]?.ownerUserIds.push('user-carla');

    await expect(service.mainCharacter(table, 'user-carla')).resolves.toMatchObject({
      id: 'doran',
    });

    // com duas fichas, não dá para saber qual é a principal
    world.actors[0]?.ownerUserIds.push('user-carla');
    await expect(service.mainCharacter(table, 'user-carla')).resolves.toBeUndefined();
  });

  it('lista os donos vinculados, incluindo personagens compartilhados', async () => {
    world.actors[0]?.ownerUserIds.push('user-bruno');
    activeLink('ana', 'user-ana');
    activeLink('bruno', 'user-bruno');
    const helena = await new FakeFoundryClient(world).getActor('helena');

    expect(service.ownerDiscordIds(table, helena)).toEqual(['ana', 'bruno']);
  });

  it('deixa o mestre ver qualquer personagem e o jogador só os seus', async () => {
    activeLink('ana', 'user-ana');

    await expect(service.assertCanView(table, 'helena', 'ana', false)).resolves.toBeDefined();
    await expect(service.assertCanView(table, 'doran', 'ana', false)).rejects.toThrow(/não é seu/);
    await expect(service.assertCanView(table, 'doran', 'mestre', true)).resolves.toBeDefined();
  });

  it('usa o personagem do tópico ou o principal de quem pediu', async () => {
    activeLink('ana', 'user-ana');
    threads.insert({
      tableId: table.id,
      actorId: 'doran',
      actorName: 'Doran',
      threadId: 't-doran',
    });

    await expect(service.characterInContext(table, 't-doran', 'ana')).resolves.toBe('doran');
    await expect(service.characterInContext(table, null, 'ana')).resolves.toBe('helena');
    await expect(service.characterInContext(table, null, 'sem-vinculo')).rejects.toThrow(/\/link/);
  });

  it('avisa quando o usuário do Foundry não tem personagem selecionado', async () => {
    activeLink('carla', 'user-carla');

    await expect(service.characterInContext(table, null, 'carla')).rejects.toThrow(
      /não tem personagem selecionado/,
    );
  });

  it('monta o painel com a ficha, o mundo e a última rolagem', async () => {
    const thread = threads.insert({
      tableId: table.id,
      actorId: 'helena',
      actorName: 'Helena',
      threadId: 't1',
    });
    threads.update(thread.id, { lastFormula: '1d20 + 3', lastTotal: 17 });

    const panel = await service.panel(table, 'helena');

    expect(panel).toMatchObject({
      online: true,
      sheet: { name: 'Helena' },
      lastRoll: { formula: '1d20 + 3', total: 17 },
    });
    expect(panel.capabilities).toContain('formulaRoll');
  });

  it('monta o endereço do retrato pelo Foundry, só em https e sem SVG', () => {
    expect(portraitUrl('worlds/rio/lydia.webp', 'https://foundry.example')).toBe(
      'https://foundry.example/worlds/rio/lydia.webp',
    );
    expect(portraitUrl('worlds/rio/lydia.webp', 'https://exemplo.com/foundry/')).toBe(
      'https://exemplo.com/foundry/worlds/rio/lydia.webp',
    );
    expect(portraitUrl('https://cdn.example/l.png', 'http://localhost:30000')).toBe(
      'https://cdn.example/l.png',
    );
    expect(portraitUrl('worlds/rio/lydia.webp', 'http://localhost:30000')).toBeUndefined();
    expect(portraitUrl('icons/svg/mystery-man.svg', 'https://foundry.example')).toBeUndefined();
    expect(portraitUrl(undefined, 'https://foundry.example')).toBeUndefined();
  });

  describe('com o mundo fechado', () => {
    it('mostra a última ficha lida, com a hora em que foi salva', async () => {
      activeLink('ana', 'user-ana');
      const live = await service.sheet(table, 'helena');
      expect(live.savedAt).toBeUndefined();

      client.setOnline(false);
      const panel = await service.panel(table, 'helena');

      expect(panel.online).toBe(false);
      expect(panel.sheet.savedAt).toBeInstanceOf(Date);
      expect(panel.sheet.resources).toEqual(live.resources);
    });

    it('confere o dono pela cópia só nas ações de leitura', async () => {
      activeLink('ana', 'user-ana');
      await service.assertCanView(table, 'helena', 'ana', false);
      client.setOnline(false);

      await expect(
        service.assertCanView(table, 'helena', 'ana', false, { offline: true }),
      ).resolves.toMatchObject({ name: 'Helena' });
      await expect(
        service.assertCanView(table, 'helena', 'bruno', false, { offline: true }),
      ).rejects.toThrow(/não é seu/);
      await expect(service.assertCanView(table, 'helena', 'ana', false)).rejects.toThrow(
        /fechado no Foundry/,
      );
    });

    it('explica quando ainda não há cópia', async () => {
      client.setOnline(false);

      await expect(service.panel(table, 'helena')).rejects.toThrow(/ainda não tem uma cópia/);
    });

    it('trata outro mundo aberto na instância como mundo fechado', async () => {
      const other = { ...table, worldId: 'outro-mundo' };

      await expect(service.sheet(other, 'helena')).rejects.toThrow(/ainda não tem uma cópia/);
    });
  });

  it('reaproveita o registro do tópico quando ele é recriado', () => {
    const helena = { id: 'helena', name: 'Helena' } as Parameters<
      CharacterService['saveThread']
    >[1];
    const first = service.saveThread(table, helena, 't1');
    service.setPanelMessage(first, 'm1');

    const again = service.saveThread(table, helena, 't2');

    expect(again).toMatchObject({ id: first.id, threadId: 't2', panelMessageId: null });
  });
});
