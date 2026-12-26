import type { APIEmbed } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { formulaOf, parseState, rollResult, rollScreen, type RollState } from './roll.render.js';

/** Forma simples dos componentes, sem os tipos de união do Discord. */
interface Plain {
  custom_id?: string;
  label?: string;
  disabled?: boolean;
  options?: { value: string; default?: boolean }[];
}

const TARGET = { tableId: 12, actorId: 'aBcDeFgHiJkLmNoP' };
const STATE: RollState = { dice: 1, faces: 20, bonus: 3, mode: 'gmroll' };

function components(state: RollState) {
  return (rollScreen('Helena', TARGET, state).components ?? []).flatMap(
    (row) => (row as { toJSON: () => { components: Plain[] } }).toJSON().components,
  );
}

describe('formulaOf', () => {
  it('monta a fórmula com o bônus', () => {
    expect(formulaOf({ dice: 1, faces: 20, bonus: 3 })).toBe('1d20 + 3');
    expect(formulaOf({ dice: 2, faces: 6, bonus: -1 })).toBe('2d6 - 1');
    expect(formulaOf({ dice: 4, faces: 8, bonus: 0 })).toBe('4d8');
  });
});

describe('parseState', () => {
  it('corrige valores fora dos limites vindos de um ID', () => {
    expect(parseState({ dice: '0', faces: '7', bonus: '99', mode: 'x' })).toEqual({
      dice: 1,
      faces: 20,
      bonus: 30,
      mode: 'publicroll',
    });
    expect(parseState({ dice: '3', faces: '100', bonus: '-2', mode: 'blindroll' })).toEqual({
      dice: 3,
      faces: 100,
      bonus: -2,
      mode: 'blindroll',
    });
  });
});

describe('rollScreen', () => {
  it('leva o estado nos IDs, todos únicos e dentro do limite do Discord', () => {
    const all = components(STATE);
    const ids = all.map((c) => c.custom_id ?? '');

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id.length <= 100)).toBe(true);
    expect(ids).toContain('roll/go/12/aBcDeFgHiJkLmNoP/1/20/3/gmroll');
    expect(ids).toContain('roll/set/12/aBcDeFgHiJkLmNoP/2/20/3/gmroll/q+');
    expect(all.find((c) => c.label === 'Rolar 1d20 + 3')).toBeDefined();
  });

  it('desliga os botões nos limites', () => {
    const disabled = components({ ...STATE, dice: 1 })
      .filter((c) => c.disabled)
      .map((c) => c.label ?? '');

    expect(disabled).toEqual(['Dados −']);
  });

  it('marca o modo escolhido', () => {
    const select = components(STATE).find((c) => c.options) as {
      options: { value: string; default?: boolean }[];
    };

    expect(select.options.find((o) => o.default)?.value).toBe('gmroll');
  });
});

describe('rollResult', () => {
  it('mostra o total, a fórmula e os dados, com os descartados riscados', () => {
    const embed: APIEmbed = rollResult({
      actorName: 'Helena',
      mode: 'publicroll',
      result: {
        formula: '2d20kh + 3',
        total: 17,
        dice: [
          {
            notation: '2d20kh',
            results: [
              { value: 14, kept: true },
              { value: 5, kept: false },
            ],
          },
        ],
      },
    }).toJSON();

    expect(embed.title).toBe('Helena: 17');
    expect(embed.description).toBe('**Fórmula** 2d20kh + 3\n**Dados** 2d20kh: 14, ~~5~~');
    expect(embed.footer?.text).toBe('Pública');
  });
});

describe('favoritas e rolagens com nome', () => {
  it('põe as favoritas no alto da tela, para rolar com um toque', () => {
    const favorites = [
      { id: 'r:forca', label: 'Teste de Força' },
      { id: 'f:2d6', label: '2d6' },
    ];
    const rows = (rollScreen('Helena', TARGET, STATE, undefined, favorites).components ?? []).map(
      (row) => (row as { toJSON: () => { components: Plain[] } }).toJSON().components,
    );

    expect(rows).toHaveLength(5);
    expect(rows[0]?.[0]).toMatchObject({
      custom_id: 'roll/fav/12/aBcDeFgHiJkLmNoP/gmroll',
      options: [
        { label: 'Teste de Força', value: 'r:forca' },
        { label: '2d6', value: 'f:2d6' },
      ],
    });
    expect(components(STATE)).toHaveLength(12);
  });

  it('mostra o nome da rolagem no resultado', () => {
    const embed = rollResult({
      actorName: 'Helena',
      mode: 'publicroll',
      label: 'Teste de Força',
      result: { formula: '1d20 + 2', total: 12, dice: [] },
    }).toJSON();

    expect(embed.description).toBe('**Teste de Força**\n**Fórmula** 1d20 + 2');
  });
});
