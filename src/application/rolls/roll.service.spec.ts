import { beforeEach, describe, expect, it } from 'vitest';
import { tableWithAna } from '../testing.js';
import { WorldQueue } from '../world-queue.js';
import { RollService, parseFavorite } from './roll.service.js';
import type { CharacterService } from '../characters/character.service.js';
import { ProfileAdapter } from '../../systems/profiles/profile-adapter.js';
import { parseProfile } from '../../systems/profiles/profile.js';

const ana = { userId: 'ana', isGm: false };

describe('RollService', () => {
  let setup: ReturnType<typeof tableWithAna>;
  let service: RollService;

  beforeEach(() => {
    setup = tableWithAna(() => 4);
    service = new RollService(setup.characters, setup.threads, new WorldQueue());
  });

  it('rola para o dono e guarda a última rolagem no tópico', async () => {
    setup.threads.insert({
      tableId: setup.table.id,
      actorId: 'helena',
      actorName: 'Helena',
      threadId: 't1',
    });

    const outcome = await service.roll(setup.table, 'helena', ana, '1d20+3', 'gmroll');

    expect(outcome).toMatchObject({ actorName: 'Helena', mode: 'gmroll', result: { total: 7 } });
    expect(setup.threads.findByActor(setup.table.id, 'helena')).toMatchObject({
      lastFormula: '1d20 + 3',
      lastTotal: 7,
      lastMode: 'gmroll',
    });
  });

  it('não rola personagens de outra pessoa, mas o mestre rola', async () => {
    await expect(service.roll(setup.table, 'doran', ana, '1d20', 'publicroll')).rejects.toThrow(
      /não é seu/,
    );
    await expect(
      service.roll(setup.table, 'doran', { userId: 'mestre', isGm: true }, '1d20', 'publicroll'),
    ).resolves.toMatchObject({ actorName: 'Doran' });
  });

  it('recusa um toque duplo enquanto a primeira rolagem não termina', async () => {
    const first = service.roll(setup.table, 'helena', ana, '1d20', 'publicroll');

    await expect(service.roll(setup.table, 'helena', ana, '1d20', 'publicroll')).rejects.toThrow(
      /Aguarde/,
    );
    await first;
    await expect(
      service.roll(setup.table, 'helena', ana, '1d20', 'publicroll'),
    ).resolves.toBeDefined();
  });

  it('recusa rerrolar com Força de Vontade em sistema que não a tem', async () => {
    await expect(
      service.reroll(setup.table, 'helena', ana, {
        title: '1d20',
        dice: { basic: [3], hunger: [], difficulty: 0, kind: 'pool', rerollable: true },
        indices: [0],
        mode: 'publicroll',
      }),
    ).rejects.toThrow(/não rerrola com Força de Vontade/);
  });

  it('repete a última rolagem no mesmo modo', async () => {
    setup.threads.insert({
      tableId: setup.table.id,
      actorId: 'helena',
      actorName: 'Helena',
      threadId: 't1',
    });
    await expect(service.repeat(setup.table, 'helena', ana)).rejects.toThrow(/Ainda não há/);

    await service.roll(setup.table, 'helena', ana, '2d6', 'blindroll');

    await expect(service.repeat(setup.table, 'helena', ana)).resolves.toMatchObject({
      mode: 'blindroll',
      result: { formula: '2d6', total: 8 },
    });
  });
});

describe('RollService com perfil', () => {
  it('rola pelo nome, repete e guarda as recentes como favoritas', async () => {
    const setup = tableWithAna(() => 4);
    const helena = setup.world.actors.find((a) => a.id === 'helena');
    if (helena) helena.system = { ...helena.system, abilities: { str: { mod: 2 } } };
    const profile = parseProfile(
      {
        systemId: 'waystone-fake',
        name: 'Teste',
        rolls: [{ id: 'forca', label: 'Teste de Força', formula: '1d20 + @abilities.str.mod' }],
        favorites: ['forca'],
      },
      'teste',
    );
    const characters = Object.assign(Object.create(setup.characters) as CharacterService, {
      adapter: () => new ProfileAdapter(setup.client, profile),
    });
    const service = new RollService(characters, setup.threads, new WorldQueue());
    setup.threads.insert({
      tableId: setup.table.id,
      actorId: 'helena',
      actorName: 'Helena',
      threadId: 't1',
    });

    await expect(
      service.roll(setup.table, 'helena', ana, { rollId: 'forca' }, 'gmroll'),
    ).resolves.toMatchObject({
      label: 'Teste de Força',
      result: { formula: '1d20 + 2', total: 6 },
    });
    await service.roll(setup.table, 'helena', ana, '2d6', 'publicroll');
    await service.roll(setup.table, 'helena', ana, { rollId: 'forca' }, 'gmroll');

    expect(service.favorites(setup.table, 'helena')).toEqual([
      { id: 'r:forca', label: 'Teste de Força' },
      { id: 'f:2d6', label: '2d6' },
    ]);
    await expect(service.repeat(setup.table, 'helena', ana)).resolves.toMatchObject({
      label: 'Teste de Força',
      mode: 'gmroll',
    });
    await expect(
      service.roll(setup.table, 'helena', ana, { rollId: 'nada' }, 'gmroll'),
    ).rejects.toThrow(/não existe/);
    expect(parseFavorite('r:forca')).toEqual({ rollId: 'forca' });
    expect(parseFavorite('f:1d20')).toBe('1d20');
    expect(parseFavorite('1d20')).toBeUndefined();
  });
});
