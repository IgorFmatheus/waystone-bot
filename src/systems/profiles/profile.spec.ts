import { describe, expect, it } from 'vitest';
import { FakeFoundryClient } from '../../foundry/fake/fake-foundry-client.js';
import { sampleWorld } from '../../foundry/fake/sample-world.js';
import { SystemRegistry } from '../core/system-registry.js';
import { ProfileAdapter } from './profile-adapter.js';
import { BUNDLED_PROFILES_DIR, loadProfilesFrom } from './profile-loader.js';
import { fillTemplate, parseProfile, type SystemProfile } from './profile.js';

const PROFILE = parseProfile(
  {
    systemId: 'waystone-fake',
    name: 'Teste',
    resources: [{ path: 'attributes.hp', label: 'PV' }],
    sections: [
      {
        label: 'Atributos',
        rows: [
          { label: 'Força', value: '@abilities.str.value (@abilities.str.mod)', roll: 'forca' },
          { label: 'Sorte', value: '@abilities.luck.value' },
        ],
      },
    ],
    rolls: [
      { id: 'forca', label: 'Teste de Força', formula: '1d20 + @abilities.str.mod' },
      { id: 'sorte', label: 'Sorte', formula: '1d20 + @abilities.luck.mod' },
    ],
    favorites: ['forca'],
  },
  'teste',
);

function adapter(profile: SystemProfile = PROFILE) {
  const world = sampleWorld();
  const helena = world.actors[0];
  if (helena) helena.system = { ...helena.system, abilities: { str: { value: 14, mod: 2 } } };
  const foundry = new FakeFoundryClient(world, () => 10);
  return { foundry, adapter: new ProfileAdapter(foundry, profile) };
}

describe('perfis de sistema', () => {
  it('carrega os perfis que vêm com o bot', () => {
    const profiles = loadProfilesFrom(BUNDLED_PROFILES_DIR);

    expect(profiles.map((p) => p.systemId)).toContain('dnd5e');
  });

  it('recusa perfis com rolagens que não existem', () => {
    expect(() => parseProfile({ systemId: 'x', name: 'X', favorites: ['nada'] }, 'x.json')).toThrow(
      /a rolagem nada não existe/,
    );
  });

  it('troca os caminhos pelos valores da ficha', () => {
    expect(fillTemplate('@a.b + @c', { a: { b: 3 } }, () => '?')).toBe('3 + ?');
  });

  it('é escolhido entre a especialização e o genérico', () => {
    const registry = new SystemRegistry(new Map(), new Map([['dnd5e', PROFILE]]));

    expect(registry.level('dnd5e')).toBe('profile');
    expect(registry.create('dnd5e', new FakeFoundryClient())).toBeInstanceOf(ProfileAdapter);
  });
});

describe('ProfileAdapter', () => {
  it('mostra os campos do perfil antes dos itens, com as rolagens nas linhas', async () => {
    const sheet = await adapter().adapter.getSheet('helena');

    expect(sheet.resources).toEqual([{ key: 'attributes.hp', label: 'PV', value: 7, max: 10 }]);
    expect(sheet.sections[0]).toEqual({
      label: 'Atributos',
      rows: [
        { label: 'Força', value: '14 (2)', rollId: 'forca' },
        { label: 'Sorte', value: '—' },
      ],
    });
    expect(sheet.sections.map((s) => s.label)).toEqual(['Atributos', 'Weapon', 'Consumable']);
  });

  it('rola pelo nome com os valores da ficha', async () => {
    const { adapter: profile } = adapter();

    await expect(
      profile.roll('helena', { rollId: 'forca', mode: 'publicroll' }),
    ).resolves.toMatchObject({ formula: '1d20 + 2', total: 12 });
    expect(profile.capabilities()).toContain('namedRolls');
    expect(profile.favorites()).toEqual([{ id: 'forca', label: 'Teste de Força' }]);
  });

  it('explica quando a ficha não tem o valor da fórmula', async () => {
    await expect(
      adapter().adapter.roll('helena', { rollId: 'sorte', mode: 'publicroll' }),
    ).rejects.toThrow(/abilities.luck.mod/);
  });

  it('altera os recursos declarados no perfil', async () => {
    const { foundry, adapter: profile } = adapter();

    await profile.updateResource('helena', 'attributes.hp', -3);

    expect((await foundry.getActor('helena')).system).toMatchObject({
      attributes: { hp: { value: 4 } },
    });
  });
});
