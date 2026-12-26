import { describe, expect, it, vi } from 'vitest';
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
  return {
    service: new SheetImageService(characters, connections, new WorldQueue()),
    table,
    client,
  };
}

describe('SheetImageService', () => {
  it('tira o print da aba pedida', async () => {
    const { service, table } = setup();

    const image = await service.capture(table, 'lucia', ana, 'disciplines');

    expect(image.actorName).toBe('Lúcia');
    expect(image.tab?.id).toBe('disciplines');
    expect(image.tabs).toHaveLength(7);
    expect(image.png.subarray(1, 4).toString('ascii')).toBe('PNG');
  });

  it('oferece só as abas que a ficha do Foundry tem', async () => {
    const { service, table, client } = setup();
    vi.spyOn(client, 'sheetImage').mockResolvedValue({
      png: Buffer.from('png'),
      tabs: ['stats', 'disciplines', 'biography'],
      active: 'stats',
    });

    const image = await service.capture(table, 'lucia', ana);

    // a biografia existe na ficha, mas o adaptador não a libera
    expect(image.tabs.map((t) => t.id)).toEqual(['stats', 'disciplines']);
    expect(image.tab?.label).toBe('Atributos');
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
