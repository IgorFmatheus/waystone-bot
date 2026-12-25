import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.js';

describe('validateEnv', () => {
  it('aplica os valores padrão', () => {
    const env = validateEnv({ DISCORD_TOKEN: 'token', DISCORD_DEV_GUILD_ID: '' });

    expect(env.FOUNDRY_CLIENT).toBe('fake');
    expect(env.DISCORD_DEV_GUILD_ID).toBeUndefined();
    expect(env.INSTANCES_FILE).toBe('./instances.yaml');
  });

  it('recusa configuração sem token do Discord', () => {
    expect(() => validateEnv({})).toThrow(/DISCORD_TOKEN/);
  });
});
