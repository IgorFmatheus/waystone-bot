import { z } from 'zod';

const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

export const envSchema = z.object({
  DISCORD_TOKEN: z.string().min(1, 'defina o token do bot no .env'),
  DISCORD_DEV_GUILD_ID: z.preprocess(emptyToUndefined, z.string().optional()),
  FOUNDRY_CLIENT: z.enum(['fake', 'playwright']).default('fake'),
  INSTANCES_FILE: z.string().default('./instances.yaml'),
  /** Pasta com perfis de sistema em JSON, além dos que vêm com o bot. */
  PROFILES_DIR: z.preprocess(emptyToUndefined, z.string().optional()),
  DATABASE_PATH: z.string().default('./data/waystone.sqlite'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'log', 'debug', 'verbose']).default('log'),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Configuração inválida:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
