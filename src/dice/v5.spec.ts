import { describe, expect, it } from 'vitest';
import { applyDamage, healDamage, outcomeText, remaining, splitPool, v5Outcome } from './v5.js';

describe('v5Outcome', () => {
  it('conta sucessos e pares de 10 como crítico', () => {
    const outcome = v5Outcome([10, 10, 6, 3], [2], 3);

    expect(outcome).toMatchObject({ successes: 5, critical: true, messy: false, success: true });
    expect(outcomeText(outcome)).toBe('5 sucessos · dificuldade 3: sucesso por 2 · crítico');
  });

  it('torna o crítico confuso com um 10 na Fome', () => {
    const outcome = v5Outcome([10, 4], [10], 2);

    expect(outcome).toMatchObject({ successes: 4, messy: true });
    expect(outcomeText(outcome)).toBe(
      '4 sucessos · dificuldade 2: sucesso por 2 · crítico confuso',
    );
  });

  it('torna bestial a falha com um 1 na Fome', () => {
    expect(outcomeText(v5Outcome([7, 2], [1], 3))).toBe(
      '1 sucesso · dificuldade 3: falha por 2 · falha bestial',
    );
    expect(outcomeText(v5Outcome([2, 3], [4]))).toBe('0 sucessos · falha total');
    expect(outcomeText(v5Outcome([8], [1]))).toBe('1 sucesso · 1 na Fome');
  });
});

describe('splitPool', () => {
  it('troca dados comuns por dados de Fome, sem passar do total', () => {
    expect(splitPool(6, 2)).toEqual({ basic: 4, hunger: 2 });
    expect(splitPool(2, 4)).toEqual({ basic: 0, hunger: 2 });
    expect(splitPool(0, 0)).toEqual({ basic: 1, hunger: 0 });
  });
});

describe('trilhas de dano', () => {
  const track = { max: 5, superficial: 3, aggravated: 1 };

  it('transforma superficial em agravado quando a trilha enche', () => {
    expect(applyDamage(track, 3, 'superficial')).toEqual({ max: 5, superficial: 2, aggravated: 3 });
    expect(applyDamage(track, 2, 'aggravated')).toEqual({ max: 5, superficial: 2, aggravated: 3 });
    expect(applyDamage({ max: 3, superficial: 0, aggravated: 3 }, 2, 'superficial')).toEqual({
      max: 3,
      superficial: 0,
      aggravated: 3,
    });
  });

  it('cura o superficial antes do agravado', () => {
    expect(healDamage(track, 4)).toEqual({ max: 5, superficial: 0, aggravated: 0 });
    expect(remaining(track)).toBe(1);
  });
});
