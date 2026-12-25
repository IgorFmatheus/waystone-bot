import { describe, expect, it } from 'vitest';
import { FORMULA_LIMITS, FormulaError, parseFormula, rollFormula, type Rng } from './formula.js';

/** Devolve os valores na ordem dada, para resultados previsíveis. */
function sequence(...values: number[]): Rng {
  let i = 0;
  return () => values[i++ % values.length] ?? 1;
}

describe('parseFormula', () => {
  it.each([
    ['1d20+3', '1d20 + 3'],
    ['  2D6 - 1 ', '2d6 - 1'],
    ['d20', '1d20'],
    ['4d6kh3', '4d6kh3'],
    ['2d20k', '2d20kh1'],
    ['2d20kl1 + (1d4 * 2)', '2d20kl1 + (1d4 * 2)'],
    ['-1d6', '-1d6'],
  ])('normaliza "%s" como "%s"', (input, expected) => {
    expect(parseFormula(input).formula).toBe(expected);
  });

  it.each([
    ['', /Informe uma fórmula/],
    ['1d20; drop table', /Não entendi ";"/],
    ['1d20 +', /incompleta/],
    ['2d6 3', /Não entendi "3"/],
    ['1d', /faces do dado/],
    ['0d6', /pelo menos um dado/],
    ['1d1001', /faces/],
    ['3d6kh4', /manter de 1 a 3/],
    ['(1d6', /fechar um parêntese/],
    ['@abilities.str.mod', /Não entendi "@"/],
  ])('recusa "%s"', (input, message) => {
    expect(() => parseFormula(input)).toThrow(message);
  });

  it('limita a quantidade de dados somada na fórmula toda', () => {
    expect(parseFormula('50d6 + 50d6').diceCount).toBe(100);
    expect(() => parseFormula('50d6 + 51d6')).toThrow(FormulaError);
  });

  it('limita tamanho e profundidade', () => {
    expect(() => parseFormula('1+'.repeat(60) + '1')).toThrow(/caracteres/);
    const deep =
      '('.repeat(FORMULA_LIMITS.maxDepth + 1) + '1' + ')'.repeat(FORMULA_LIMITS.maxDepth + 1);
    expect(() => parseFormula(deep)).toThrow(/parênteses demais/);
  });
});

describe('rollFormula', () => {
  it('respeita a precedência dos operadores', () => {
    expect(rollFormula('2 + 3 * 4 - 6 / 2').total).toBe(11);
    expect(rollFormula('(2 + 3) * 4').total).toBe(20);
  });

  it('soma os dados e registra cada resultado', () => {
    const result = rollFormula('2d6 + 1', sequence(4, 5));

    expect(result.total).toBe(10);
    expect(result.dice).toEqual([
      {
        notation: '2d6',
        results: [
          { value: 4, kept: true },
          { value: 5, kept: true },
        ],
      },
    ]);
  });

  it('mantém só os maiores ou menores dados', () => {
    expect(rollFormula('4d6kh3', sequence(1, 6, 3, 5)).total).toBe(14);
    expect(rollFormula('2d20kl1', sequence(17, 4)).total).toBe(4);
    expect(rollFormula('2d20kl1', sequence(17, 4)).dice[0]?.results).toEqual([
      { value: 17, kept: false },
      { value: 4, kept: true },
    ]);
  });

  it('recusa divisão por zero', () => {
    expect(() => rollFormula('1d6 / 0')).toThrow(/divisão por zero/);
  });

  it('gera valores dentro das faces do dado', () => {
    const { dice } = rollFormula('100d6');
    const values = dice[0]?.results.map((r) => r.value) ?? [];

    expect(values).toHaveLength(100);
    expect(values.every((v) => v >= 1 && v <= 6)).toBe(true);
  });
});
