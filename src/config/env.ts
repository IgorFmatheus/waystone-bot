import { z } from 'zod';

const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

export const envSchema = z.object({
  DISCORD_TOKEN: z.string().min(1, 'defina o token do bot no .env'),
  DISCORD_DEV_GUILD_ID: z.preprocess(emptyToUndefined, z.string().optional()),
  FOUNDRY_CLIENT: z.enum(['fake', 'playwright']).default('fake'),
  /** Mundo do Foundry simulado: o genérico ou um de Vampiro, no formato do wod5e. */
  FAKE_WORLD: z.enum(['generic', 'vampire']).default('generic'),
  INSTANCES_FILE: z.string().default('./instances.yaml'),
  /**
   * O conteúdo do instances.yaml em base64, no lugar do arquivo: para o Docker Manager da
   * Hostinger, que só recebe variáveis de ambiente.
   */
  INSTANCES_BASE64: z.preprocess(emptyToUndefined, z.base64().optional()),
  /** Pasta com perfis de sistema em JSON, além dos que vêm com o bot. */
  PROFILES_DIR: z.preprocess(emptyToUndefined, z.string().optional()),
  DATABASE_PATH: z.string().default('./data/waystone.sqlite'),
  /** Hora local (0 a 23) do reinício diário das sessões e da limpeza do histórico. */
  DAILY_RESTART_HOUR: z.coerce.number().int().min(0).max(23).default(6),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'log', 'debug', 'verbose']).default('log'),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Valida o ambiente para o `ConfigModule`. Devolve também as variáveis que o schema não
 * declara: o Nest só leva ao `process.env` o que a validação devolve, e as senhas das
 * instâncias têm o nome escolhido no `instances.yaml` (`senhaEnv`), lido do `process.env`.
 */
export function validateEnv(raw: Record<string, unknown>): Env & Record<string, unknown> {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Configuração inválida:\n${z.prettifyError(result.error)}`);
  }
  return { ...raw, ...result.data };
}
