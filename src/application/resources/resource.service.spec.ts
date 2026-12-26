import { beforeEach, describe, expect, it } from 'vitest';
import { tableWithAna } from '../testing.js';
import { WorldQueue } from '../world-queue.js';
import { ResourceService } from './resource.service.js';

const ana = { userId: 'ana', isGm: false };

describe('ResourceService', () => {
  let setup: ReturnType<typeof tableWithAna>;
  let service: ResourceService;

  beforeEach(() => {
    setup = tableWithAna();
    service = new ResourceService(setup.characters, setup.audit, new WorldQueue(), setup.history);
  });

  it('altera o recurso, informa o quanto mudou e audita', async () => {
    const change = await service.change(setup.table, 'helena', ana, 'attributes.hp', -2);

    expect(change).toMatchObject({ before: 7, applied: -2, resource: { value: 5, max: 10 } });
    expect(setup.audit.listByActor(setup.table.id, 'helena')).toEqual([
      expect.objectContaining({
        discordUserId: 'ana',
        key: 'attributes.hp',
        before: '7',
        after: '5',
      }),
    ]);
  });

  it('respeita os limites e não audita quando nada muda', async () => {
    const change = await service.change(setup.table, 'helena', ana, 'attributes.hp', 50);
    expect(change).toMatchObject({ applied: 3, resource: { value: 10 } });

    await service.change(setup.table, 'helena', ana, 'attributes.hp', 5);
    expect(setup.audit.listByActor(setup.table.id, 'helena')).toHaveLength(1);
  });

  it('define um valor exato', async () => {
    await expect(
      service.set(setup.table, 'helena', ana, 'attributes.mana', 1),
    ).resolves.toMatchObject({
      before: 3,
      applied: -2,
      resource: { value: 1 },
    });
  });

  it('não deixa alterar personagens de outra pessoa', async () => {
    await expect(service.change(setup.table, 'doran', ana, 'attributes.hp', -1)).rejects.toThrow(
      /não é seu/,
    );
  });

  it('lista só para quem pode ver', async () => {
    await expect(service.list(setup.table, 'helena', ana)).resolves.toHaveLength(2);
    await expect(service.list(setup.table, 'doran', ana)).rejects.toThrow(/não é seu/);
  });
});
