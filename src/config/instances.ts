import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import { z } from 'zod';

const discordId = z.string().regex(/^\d+$/, 'use o ID numérico do Discord');

export const instanceSchema = z.object({
  // aparece em IDs de botões do Discord, que têm até 100 caracteres
  id: z.string().regex(/^[a-z0-9-]{1,32}$/, 'use até 32 letras minúsculas, números e hífens'),
  url: z.url(),
  usuario: z.string().min(1),
  senhaEnv: z.string().regex(/^[A-Z0-9_]+$/, 'use o nome de uma variável de ambiente'),
  servidores: z.array(discordId).min(1),
  mestres: z.array(discordId).min(1),
});

export const instancesFileSchema = z
  .object({ instancias: z.array(instanceSchema) })
  .refine(
    ({ instancias }) => new Set(instancias.map((i) => i.id)).size === instancias.length,
    'há instâncias com o mesmo id',
  );

export type FoundryInstanceConfig = z.infer<typeof instanceSchema>;

export function parseInstances(yamlText: string): FoundryInstanceConfig[] {
  const result = instancesFileSchema.safeParse(parse(yamlText));
  if (!result.success) {
    throw new Error(`instances.yaml inválido:\n${z.prettifyError(result.error)}`);
  }
  return result.data.instancias;
}

export async function loadInstances(path: string): Promise<FoundryInstanceConfig[]> {
  return parseInstances(await readFile(path, 'utf8'));
}

/** As instâncias de `INSTANCES_BASE64`, quando definida; sem ela, as do arquivo. */
export async function readInstances(source: {
  file: string;
  base64?: string | undefined;
}): Promise<FoundryInstanceConfig[]> {
  if (source.base64) return parseInstances(Buffer.from(source.base64, 'base64').toString('utf8'));
  return loadInstances(source.file);
}
