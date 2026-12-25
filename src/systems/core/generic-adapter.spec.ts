import { beforeEach, describe, expect, it } from 'vitest';
import { FakeFoundryClient } from '../../foundry/fake/fake-foundry-client.js';
import { sampleWorld } from '../../foundry/fake/sample-world.js';
import { GenericAdapter } from './generic-adapter.js';

describe('GenericAdapter', () => {
  let foundry: FakeFoundryClient;
  let adapter: GenericAdapter;

  beforeEach(() => {
    foundry = new FakeFoundryClient(sampleWorld(), () => 3);
    adapter = new GenericAdapter(foundry, 'waystone-fake');
  });

  it('monta a ficha com recursos declarados e itens por tipo', async () => {
    await expect(adapter.getSheet('helena')).resolves.toEqual({
      actorId: 'helena',
      name: 'Helena',
      resources: [
        { key: 'attributes.hp', label: 'HP', value: 7, max: 10 },
        { key: 'attributes.mana', label: 'Mana', value: 3, max: 5 },
      ],
      sections: [
        { label: 'Weapon', rows: [{ label: 'Espada longa', value: '' }] },
        { label: 'Consumable', rows: [{ label: 'Poção de cura', value: '' }] },
      ],
    });
  });

  it('ignora recursos declarados que não existem na ficha', async () => {
    const world = sampleWorld();
    world.trackedAttributes.character?.push('attributes.inexistente');
    const sheet = await new GenericAdapter(new FakeFoundryClient(world), 'x').getSheet('helena');

    expect(sheet.resources.map((r) => r.key)).toEqual(['attributes.hp', 'attributes.mana']);
  });

  it('rola a fórmula normalizada, com bônus', async () => {
    const result = await adapter.roll('helena', { formula: '2D6', bonus: -1, mode: 'publicroll' });

    expect(result).toMatchObject({ formula: '2d6 - 1', total: 5 });
  });

  it('recusa fórmulas inválidas antes de chegar ao Foundry', async () => {
    await expect(
      adapter.roll('helena', { formula: '1d20; x', mode: 'publicroll' }),
    ).rejects.toThrow(/Não entendi/);
  });

  it('recusa rolagens com nome no nível genérico', async () => {
    await expect(adapter.roll('helena', { rollId: 'forca', mode: 'publicroll' })).rejects.toThrow(
      /perfil do sistema/,
    );
  });

  it('altera recursos dentro dos limites', async () => {
    await adapter.updateResource('helena', 'attributes.hp', 10);
    await adapter.updateResource('helena', 'attributes.mana', -10);

    const sheet = await adapter.getSheet('helena');
    expect(sheet.resources).toMatchObject([{ value: 10 }, { value: 0 }]);
  });

  it('só altera recursos declarados pelo sistema', async () => {
    await expect(adapter.updateResource('helena', 'level', 1)).rejects.toThrow(/não existe/);
    await expect(adapter.updateResource('helena', 'attributes.hp', 0.5)).rejects.toThrow(/inteiro/);
  });
});
