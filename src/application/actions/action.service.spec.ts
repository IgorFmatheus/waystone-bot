import { describe, expect, it } from 'vitest';
import { FakeFoundryClient } from '../../foundry/fake/fake-foundry-client.js';
import { vampireWorld } from '../../foundry/fake/sample-world.js';
import { VampireAdapter } from '../../systems/wod5e/vampire-adapter.js';
import type { CharacterService } from '../characters/character.service.js';
import { tableWithAna } from '../testing.js';
import { WorldQueue } from '../world-queue.js';
import { RollService } from '../rolls/roll.service.js';
import { ActionService } from './action.service.js';

const ana = { userId: 'ana', isGm: false };

function vampireTable() {
  const setup = tableWithAna(() => 8);
  const foundry = new FakeFoundryClient(vampireWorld(), () => 8);
  const characters = Object.assign(Object.create(setup.characters) as CharacterService, {
    adapter: () => new VampireAdapter(foundry, 'wod5e'),
    assertCanView: () =>
      Promise.resolve({ id: 'lucia', name: 'Lúcia', ownerUserIds: ['user-ana'] }),
  });
  return { ...setup, foundry, characters };
}

describe('ActionService', () => {
  it('manda as ações que são rolagens para o fluxo das rolagens', async () => {
    const setup = vampireTable();
    const service = new ActionService(setup.characters, new WorldQueue(), setup.history);

    await expect(service.run(setup.table, 'lucia', ana, 'rouse')).resolves.toEqual({
      kind: 'roll',
      rollId: 'rouse',
    });
  });

  it('executa as outras ações e registra no histórico', async () => {
    const setup = vampireTable();
    const service = new ActionService(setup.characters, new WorldQueue(), setup.history);

    await expect(service.run(setup.table, 'lucia', ana, 'aggravated-health')).resolves.toEqual({
      kind: 'done',
      text: 'Vitalidade 4 → 3, dano agravado',
    });
    const rows = setup.historyRows.list({
      tableId: setup.table.id,
      actorId: 'lucia',
      visibility: ['all'],
      limit: 5,
      offset: 0,
    }).rows;
    expect(rows.map((r) => r.text)).toEqual(['Vitalidade 4 → 3, dano agravado, por <@ana>']);
    await expect(service.run(setup.table, 'lucia', ana, 'voar')).rejects.toThrow(/não existe/);
  });

  it('guarda a parada como favorita e a repete com o nome', async () => {
    const setup = vampireTable();
    const rolls = new RollService(setup.characters, setup.threads, new WorldQueue());
    setup.threads.insert({
      tableId: setup.table.id,
      actorId: 'lucia',
      actorName: 'Lúcia',
      threadId: 't',
    });

    await rolls.roll(setup.table, 'lucia', ana, { rollId: 'p.a_strength.s_brawl.2.0' }, 'gmroll');

    expect(rolls.favorites(setup.table, 'lucia')[0]).toEqual({
      id: 'r:p.a_strength.s_brawl.2.0',
      label: 'Força + Briga, dificuldade 2',
    });
    await expect(rolls.repeat(setup.table, 'lucia', ana)).resolves.toMatchObject({
      label: 'Força + Briga, dificuldade 2',
      result: { summary: '3 sucessos · dificuldade 2: sucesso por 1' },
    });
  });
});
