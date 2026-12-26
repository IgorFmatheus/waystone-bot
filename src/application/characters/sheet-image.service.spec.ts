import { describe, expect, it } from 'vitest';
import { FakeFoundryClient } from '../../foundry/fake/fake-foundry-client.js';
import { vampireWorld } from '../../foundry/fake/sample-world.js';
import type { FoundryConnections } from '../../foundry/foundry-connections.js';
import type { TableRow } from '../../persistence/schema.js';
import { tableRow } from '../../persistence/testing.js';
import { VampireAdapter } from '../../systems/wod5e/vampire-adapter.js';
import { WorldQueue } from '../world-queue.js';
import type { CharacterService } from './character.service.js';
import { SheetImageService } from './sheet-image.service.js';

const ana = { userId: 'ana', isGm: false };

function setup(owner = true) {
  const client = new FakeFoundryClient(vampireWorld());
  const characters = {
    adapter: () => new VampireAdapter(client, 'wod5e'),
    assertCanView: () =>
      owner
        ? Promise.resolve({ id: 'lucia', name: 'Lúcia', ownerUserIds: ['user-ana'] })
        : Promise.reject(new Error('Este personagem não é seu.')),
  } as unknown as CharacterService;
  const connections = { client: () => client } as unknown as FoundryConnections;
  const table = { ...tableRow({ systemId: 'wod5e' }), id: 1 } as TableRow;
  return { service: new SheetImageService(characters, connections, new WorldQueue()), table };
}

describe('SheetImageService', () => {
  it('tira o print da primeira aba quando nenhuma é pedida', async () => {
    const { service, table } = setup();

    const image = await service.capture(table, 'lucia', ana);

    expect(image.actorName).toBe('Lúcia');
    expect(image.tab?.id).toBe('stats');
    expect(image.tabs).toHaveLength(5);
    expect(image.png.subarray(1, 4).toString('ascii')).toBe('PNG');
  });

  it('recusa abas que o adaptador não oferece e quem não é dono', async () => {
    await expect(setup().service.capture(setup().table, 'lucia', ana, 'notepad')).rejects.toThrow(
      /não existe/,
    );
    await expect(setup(false).service.capture(setup().table, 'lucia', ana)).rejects.toThrow(
      /não é seu/,
    );
  });
});
