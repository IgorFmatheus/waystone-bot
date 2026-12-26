import { beforeEach, describe, expect, it } from 'vitest';
import { tableWithAna } from '../testing.js';
import { WorldQueue } from '../world-queue.js';
import { RollService } from './roll.service.js';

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
