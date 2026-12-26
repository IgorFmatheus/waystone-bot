import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { validateEnv } from './env.js';

describe('carga do .env', () => {
  afterEach(() => {
    Reflect.deleteProperty(process.env, 'WAYSTONE_TESTE_SENHA');
    Reflect.deleteProperty(process.env, 'DISCORD_TOKEN');
  });

  it('leva ao process.env as senhas das instâncias, que o schema não declara', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'waystone-env-'));
    const file = join(dir, '.env');
    writeFileSync(file, 'DISCORD_TOKEN=token\nWAYSTONE_TESTE_SENHA=segredo\n');

    await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ envFilePath: file, validate: validateEnv })],
    }).compile();

    expect(process.env.WAYSTONE_TESTE_SENHA).toBe('segredo');
  });
});
