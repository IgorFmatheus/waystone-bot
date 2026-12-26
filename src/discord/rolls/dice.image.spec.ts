import { describe, expect, it } from 'vitest';
import { diceImage, diceSvg, dieFace } from './dice.image.js';

describe('dados desenhados', () => {
  it('dá a cada dado a face das regras de V5', () => {
    expect([1, 5, 6, 9, 10].map((v) => dieFace(v, false))).toEqual([
      'failure',
      'failure',
      'success',
      'success',
      'critical',
    ]);
    expect([1, 2, 6, 10].map((v) => dieFace(v, true))).toEqual([
      'bestialFailure',
      'failure',
      'success',
      'bestialSuccess',
    ]);
    // no Teste de sangue, 1 e 10 de Fome só dizem se passou
    expect([1, 10].map((v) => dieFace(v, true, 'rouse'))).toEqual(['failure', 'success']);
  });

  it('põe até 10 dados por linha e destaca os rerrolados', () => {
    const svg = diceSvg({
      basic: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 7],
      hunger: [10],
      difficulty: 0,
      kind: 'pool',
      rerollable: true,
      rerolled: [1],
    });

    expect(svg).toContain('width="516" height="100"');
    expect(svg.match(/stroke="#f0c674" stroke-width="2.5"/g)).toHaveLength(1);
  });

  it('gera um PNG', () => {
    const png = diceImage({
      basic: [6],
      hunger: [1],
      difficulty: 0,
      kind: 'pool',
      rerollable: true,
    });

    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
  });
});
