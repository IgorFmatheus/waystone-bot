import { z } from 'zod';

const path = z
  .string()
  .regex(/^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/, 'use um caminho como attributes.hp');
const rollId = z
  .string()
  .regex(/^[a-z0-9-]{1,32}$/, 'use até 32 letras minúsculas, números e hífens');

/**
 * Perfil de um sistema em JSON: diz onde ficam os recursos e os campos na ficha do Foundry e
 * quais rolagens com nome existem. Campos e fórmulas usam `@caminho` para ler valores de
 * `actor.system`, como `1d20 + @abilities.str.mod`.
 */
export const profileSchema = z
  .object({
    systemId: z.string().min(1),
    /** Nome do sistema, mostrado ao mestre no cadastro do mundo. */
    name: z.string().min(1),
    /** Recursos em barra, com `value` e `max`; sem a lista, valem os do sistema. */
    resources: z.array(z.object({ path, label: z.string().min(1).max(40) })).optional(),
    sections: z
      .array(
        z.object({
          label: z.string().min(1).max(40),
          rows: z
            .array(
              z.object({
                label: z.string().min(1).max(80),
                value: z.string().max(120).default(''),
                roll: rollId.optional(),
              }),
            )
            .min(1),
        }),
      )
      .default([]),
    /** Mostra os itens por tipo depois das seções do perfil, como no genérico. */
    items: z.boolean().default(true),
    rolls: z
      .array(
        z.object({
          id: rollId,
          label: z.string().min(1).max(80),
          formula: z.string().min(1).max(200),
        }),
      )
      .default([]),
    /** Rolagens que abrem a lista de favoritas na tela Nova rolagem. */
    favorites: z.array(rollId).max(20).default([]),
  })
  .superRefine((profile, ctx) => {
    const ids = new Set(profile.rolls.map((r) => r.id));
    if (ids.size !== profile.rolls.length) {
      ctx.addIssue({ code: 'custom', message: 'há rolagens com o mesmo id', path: ['rolls'] });
    }
    const used = [
      ...profile.favorites,
      ...profile.sections.flatMap((s) => s.rows.flatMap((r) => (r.roll ? [r.roll] : []))),
    ];
    for (const id of used) {
      if (!ids.has(id)) {
        ctx.addIssue({ code: 'custom', message: `a rolagem ${id} não existe em rolls` });
      }
    }
  });

export type SystemProfile = z.infer<typeof profileSchema>;

export function parseProfile(raw: unknown, source: string): SystemProfile {
  const result = profileSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Perfil inválido em ${source}:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

/** Valor em `actor.system` pelo caminho, como `abilities.str.mod`. */
export function readPath(system: Record<string, unknown>, dotted: string): unknown {
  let node: unknown = system;
  for (const key of dotted.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

const REFERENCE = /@([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)/g;

/** Troca cada `@caminho` pelo valor na ficha; `missing` decide o que entra no lugar do vazio. */
export function fillTemplate(
  template: string,
  system: Record<string, unknown>,
  missing: (path: string) => string,
): string {
  return template.replace(REFERENCE, (_match, ref: string) => {
    const value = readPath(system, ref);
    if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') {
      return String(value);
    }
    return missing(ref);
  });
}
