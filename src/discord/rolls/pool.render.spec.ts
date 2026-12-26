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
      'pool/first/7/lucia/d_presence/3/-1/gmroll',
      'pool/second/7/lucia/a_charisma/3/-1/gmroll',
      'pool/set/7/lucia/a_charisma/d_presence/2/-1/gmroll/d-',
      'pool/set/7/lucia/a_charisma/d_presence/4/-1/gmroll/d+',
      'pool/set/7/lucia/a_charisma/d_presence/3/-2/gmroll/m-',
      'pool/set/7/lucia/a_charisma/d_presence/3/0/gmroll/m+',
      'pool/mode/7/lucia/a_charisma/d_presence/3/-1',
      'pool/go/7/lucia/a_charisma/d_presence/3/-1/gmroll',
    ]);
    expect(components[7]?.label).toBe('Rolar 6 dados');
    expect(components[1]?.options?.[0]).toEqual({
      label: 'Só o atributo',
      value: '-',
      default: false,
    });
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
