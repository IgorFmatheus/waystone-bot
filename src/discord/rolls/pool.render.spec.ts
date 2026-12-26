import type { APIEmbed } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { parsePoolState, poolScreen, poolSize, type PoolState } from './pool.render.js';

interface Plain {
  custom_id?: string;
  label?: string;
  disabled?: boolean;
  options?: { label: string; value: string; default?: boolean }[];
}

const OPTIONS = {
  first: [
    { key: 'a_strength', label: 'Força', value: 2 },
    { key: 'a_charisma', label: 'Carisma', value: 4 },
  ],
  second: [
    { key: 's_brawl', label: 'Briga', value: 1 },
    { key: 'd_presence', label: 'Presença', value: 3 },
  ],
};
const TARGET = { tableId: 7, actorId: 'lucia' };
const STATE: PoolState = {
  first: 'a_charisma',
  second: 'd_presence',
  difficulty: 3,
  modifier: -1,
  mode: 'gmroll',
};

function render(state: PoolState) {
  const message = poolScreen('Lúcia', TARGET, OPTIONS, state);
  const embed = (message.embeds?.[0] as { toJSON: () => APIEmbed }).toJSON();
  const components = (message.components ?? []).flatMap(
    (row) => (row as { toJSON: () => { components: Plain[] } }).toJSON().components,
  );
  return { embed, components };
}

describe('poolScreen', () => {
  it('guarda a parada inteira nos IDs e mostra o total de dados', () => {
    const { embed, components } = render(STATE);

    expect(embed.description).toBe('Lúcia\nDificuldade: 3 · Dados extras: −1');
    expect(components.map((c) => c.custom_id)).toEqual([
      'pool/first/7/lucia/d_presence/3/-1/0/gmroll',
      'pool/second/7/lucia/a_charisma/3/-1/0/gmroll',
      'pool/set/7/lucia/a_charisma/d_presence/2/-1/0/gmroll/d-',
      'pool/set/7/lucia/a_charisma/d_presence/4/-1/0/gmroll/d+',
      'pool/set/7/lucia/a_charisma/d_presence/3/-2/0/gmroll/m-',
      'pool/set/7/lucia/a_charisma/d_presence/3/0/0/gmroll/m+',
      'pool/mode/7/lucia/a_charisma/d_presence/3/-1/0',
      'pool/go/7/lucia/a_charisma/d_presence/3/-1/0/gmroll',
    ]);
    expect(components[7]?.label).toBe('Rolar 6 dados');
    expect(components[1]?.options?.[0]).toEqual({
      label: 'Só o atributo',
      value: '-',
      default: false,
    });
  });

  it('liga o Blood Surge só para vampiros, somando os dados da Potência', () => {
    const withSurge = { ...OPTIONS, surge: 2 };
    const off = poolScreen('Lúcia', TARGET, withSurge, STATE);
    const rowOf = (message: typeof off) =>
      (message.components?.at(-1) as { toJSON: () => { components: Plain[] } }).toJSON().components;

    expect(rowOf(off).map((c) => c.label)).toEqual(['Rolar 6 dados', 'Blood Surge (+2)']);
    expect(rowOf(off)[1]?.custom_id).toBe(
      'pool/set/7/lucia/a_charisma/d_presence/3/-1/1/gmroll/bs',
    );
    const on = poolScreen('Lúcia', TARGET, withSurge, { ...STATE, surge: true });
    expect(rowOf(on).map((c) => c.label)).toEqual(['Rolar 8 dados', 'Blood Surge ligado (+2)']);
    expect(rowOf(on)[0]?.custom_id).toBe('pool/go/7/lucia/a_charisma/d_presence/3/-1/1/gmroll');
    // sem Fome, como um carniçal, o botão não aparece
    expect(render(STATE).components.at(-1)?.label).toBe('Rolar 6 dados');
    expect(
      parsePoolState({
        first: 'a_strength',
        second: '-',
        difficulty: '0',
        modifier: '0',
        surge: '1',
        mode: 'publicroll',
      }).surge,
    ).toBe(true);
  });

  it('lê os IDs corrigindo valores fora dos limites', () => {
    expect(
      parsePoolState({
        first: 'a_strength',
        second: '-',
        difficulty: '99',
        modifier: 'x',
        mode: 'y',
      }),
    ).toEqual({ first: 'a_strength', difficulty: 10, modifier: 0, mode: 'publicroll' });
    expect(poolSize(OPTIONS, { first: 'a_strength', difficulty: 0, modifier: -5 })).toBe(1);
  });
});
