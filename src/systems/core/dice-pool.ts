/**
 * Parada de dados escolhida na tela de rolagem, guardada como id de rolagem para passar pelo
 * mesmo caminho das rolagens com nome: favoritas, Repetir e histórico. O formato é
 * `p.<primeira>.<segunda ou ->.<dificuldade>.<modificador>`, como `p.a_strength.s_brawl.3.0`.
 */
export interface PoolChoice {
  first: string;
  second?: string;
  difficulty: number;
  modifier: number;
}

export const POOL_LIMITS = { maxDifficulty: 10, maxModifier: 10 } as const;

const KEY = /^[a-z]_[a-z0-9]{1,24}$/;

export function encodePool(choice: PoolChoice): string {
  return [
    'p',
    choice.first,
    choice.second ?? '-',
    String(choice.difficulty),
    String(choice.modifier),
  ].join('.');
}

export function decodePool(rollId: string): PoolChoice | undefined {
  const [p, first, second, difficulty, modifier, ...rest] = rollId.split('.');
  if (p !== 'p' || rest.length > 0 || !first || !KEY.test(first)) return undefined;
  if (second === undefined || (second !== '-' && !KEY.test(second))) return undefined;
  const diff = Number(difficulty);
  const mod = Number(modifier);
  if (!Number.isInteger(diff) || diff < 0 || diff > POOL_LIMITS.maxDifficulty) return undefined;
  if (!Number.isInteger(mod) || Math.abs(mod) > POOL_LIMITS.maxModifier) return undefined;
  return {
    first,
    ...(second === '-' ? {} : { second }),
    difficulty: diff,
    modifier: mod,
  };
}
