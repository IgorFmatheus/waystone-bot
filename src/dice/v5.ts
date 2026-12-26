/**
 * Regras de dados de Vampiro: A Máscara 5ª edição. Cada d10 com 6 ou mais é um sucesso, e
 * cada par de 10 vale dois sucessos extras (crítico). Os dados de Fome trazem as
 * complicações: um 10 de Fome num crítico o torna confuso, e um 1 de Fome numa falha a
 * torna bestial.
 */
export interface V5Outcome {
  successes: number;
  /** 0 quando a dificuldade não foi informada. */
  difficulty: number;
  /** Só faz sentido com dificuldade; sem ela, vale ter ao menos um sucesso. */
  success: boolean;
  margin: number;
  critical: boolean;
  messy: boolean;
  bestial: boolean;
  totalFailure: boolean;
  /** Há 1 na Fome: com dificuldade desconhecida, a falha seria bestial. */
  hungerOne: boolean;
}

export function v5Outcome(basic: number[], hunger: number[], difficulty = 0): V5Outcome {
  const all = [...basic, ...hunger];
  const tens = all.filter((v) => v === 10).length;
  const pairs = Math.floor(tens / 2);
  const successes = all.filter((v) => v >= 6).length + pairs * 2;
  const critical = pairs > 0;
  const success = difficulty > 0 ? successes >= difficulty : successes > 0;
  const hungerOne = hunger.includes(1);
  return {
    successes,
    difficulty,
    success,
    margin: successes - difficulty,
    critical,
    messy: critical && hunger.includes(10),
    bestial: !success && hungerOne,
    totalFailure: successes === 0,
    hungerOne,
  };
}

/** Divide a parada entre dados comuns e de Fome; a Fome nunca passa do total da parada. */
export function splitPool(pool: number, hunger: number): { basic: number; hunger: number } {
  const total = Math.max(pool, 1);
  const hungerDice = Math.min(Math.max(hunger, 0), total);
  return { basic: total - hungerDice, hunger: hungerDice };
}

/** "3 sucessos · dificuldade 2: sucesso por 1 · crítico confuso" */
export function outcomeText(outcome: V5Outcome): string {
  return [successCount(outcome.successes), ...outcomeDetails(outcome)].join(' · ');
}

/** "1 sucesso", "3 sucessos" */
export function successCount(successes: number): string {
  return `${String(successes)} ${successes === 1 ? 'sucesso' : 'sucessos'}`;
}

/** O que acompanha os sucessos: resultado contra a dificuldade, crítico e falha bestial. */
export function outcomeDetails(outcome: V5Outcome): string[] {
  const parts: string[] = [];
  if (outcome.difficulty > 0) {
    const result = outcome.success
      ? `sucesso por ${String(outcome.margin)}`
      : `falha por ${String(-outcome.margin)}`;
    parts.push(`dificuldade ${String(outcome.difficulty)}: ${result}`);
  }
  if (outcome.messy) parts.push('crítico confuso');
  else if (outcome.critical) parts.push('crítico');
  if (outcome.bestial && outcome.difficulty > 0) parts.push('falha bestial');
  else if (outcome.totalFailure) parts.push(outcome.hungerOne ? 'falha bestial' : 'falha total');
  else if (outcome.hungerOne && outcome.difficulty === 0) parts.push('1 na Fome');
  return parts;
}

/** Trilha de Vitalidade ou Força de Vontade, com caixas de dano superficial e agravado. */
export interface DamageTrack {
  max: number;
  superficial: number;
  aggravated: number;
}

/**
 * Aplica dano caixa a caixa, como o sistema: com a trilha cheia, cada dano superficial
 * vira agravado; com tudo agravado, o dano não tem mais efeito.
 */
export function applyDamage(
  track: DamageTrack,
  amount: number,
  kind: 'superficial' | 'aggravated',
): DamageTrack {
  let { superficial, aggravated } = track;
  for (let i = 0; i < amount; i++) {
    if (superficial + aggravated < track.max) {
      if (kind === 'superficial') superficial++;
      else aggravated++;
    } else if (superficial > 0) {
      superficial--;
      aggravated++;
    }
  }
  return { max: track.max, superficial, aggravated };
}

/** Cura primeiro o dano superficial; o agravado só quando não houver superficial. */
export function healDamage(track: DamageTrack, amount: number): DamageTrack {
  let { superficial, aggravated } = track;
  for (let i = 0; i < amount; i++) {
    if (superficial > 0) superficial--;
    else if (aggravated > 0) aggravated--;
  }
  return { max: track.max, superficial, aggravated };
}

/** Pontos livres na trilha, o que o sistema mostra como valor. */
export function remaining(track: DamageTrack): number {
  return Math.max(track.max - track.superficial - track.aggravated, 0);
}

/** Nível máximo de poder cujo Teste de sangue é rerrolado, pela Potência do Sangue (0 a 10). */
export const ROUSE_REROLL_LEVEL = [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5] as const;

/** Dados que o Blood Surge soma, pela Potência do Sangue (0 a 10). */
export const BLOOD_SURGE = [1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6] as const;

/** Quanto dano superficial um Teste de sangue cura, pela Potência do Sangue (0 a 10). */
export const MEND_AMOUNT = [1, 1, 2, 2, 3, 3, 3, 3, 4, 4, 5] as const;

export function bloodPotencyIndex(potency: number): number {
  return Math.min(Math.max(Math.trunc(potency), 0), 10);
}
