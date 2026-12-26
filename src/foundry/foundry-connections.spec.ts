import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import { FakeFoundryClient } from './fake/fake-foundry-client.js';
import { FoundryConnections } from './foundry-connections.js';
import { PlaywrightFoundryClient } from './playwright/playwright-foundry-client.js';

const INSTANCES = `instancias:
  - id: vampire
    url: http://vampire:30004
    usuario: Waystone
    senhaEnv: FOUNDRY_VAMPIRE_SENHA
    servidores: ['1']
    mestres: ['2']
  - id: wildlands
    url: http://wildlands:30000
    usuario: Waystone
    senhaEnv: FOUNDRY_WILDLANDS_SENHA
    servidores: ['1']
    mestres: ['2']
`;

async function connections(env: Record<string, string>) {
  const service = new FoundryConnections(new ConfigService(env));
  await service.onModuleInit();
  return service;
}

async function instancesFile(content: string) {
  const file = join(await mkdtemp(join(tmpdir(), 'waystone-')), 'instances.yaml');
  await writeFile(file, content);
  return file;
}

describe('FoundryConnections', () => {
  it('cria um cliente separado para cada instância', async () => {
    const service = await connections({
      INSTANCES_FILE: await instancesFile(INSTANCES),
      FOUNDRY_CLIENT: 'fake',
    });

    expect(service.instanceIds()).toEqual(['vampire', 'wildlands']);
    expect(service.client('vampire')).toBeInstanceOf(FakeFoundryClient);
    expect(service.client('vampire')).not.toBe(service.client('wildlands'));
    expect(service.instance('wildlands').url).toBe('http://wildlands:30000');
    expect(() => service.client('outra')).toThrow(/desconhecida/);
  });

  it('explica quando o arquivo de instâncias não existe', async () => {
    await expect(
      connections({ INSTANCES_FILE: join(tmpdir(), 'nao-existe.yaml'), FOUNDRY_CLIENT: 'fake' }),
    ).rejects.toThrow(/instances.example.yaml/);
  });

  it('cria uma sessão real por instância, com a senha da variável de ambiente', async () => {
    process.env.FOUNDRY_VAMPIRE_SENHA = 'a';
    process.env.FOUNDRY_WILDLANDS_SENHA = 'b';
    try {
      const service = await connections({
        INSTANCES_FILE: await instancesFile(INSTANCES),
        FOUNDRY_CLIENT: 'playwright',
      });

      expect(service.client('vampire')).toBeInstanceOf(PlaywrightFoundryClient);
      await expect(service.client('vampire').getStatus()).resolves.toEqual({ online: false });
      await service.onApplicationShutdown();
    } finally {
      delete process.env.FOUNDRY_VAMPIRE_SENHA;
      delete process.env.FOUNDRY_WILDLANDS_SENHA;
    }
  });

  it('explica quando falta a senha de uma instância', async () => {
    await expect(
      connections({ INSTANCES_FILE: await instancesFile(INSTANCES), FOUNDRY_CLIENT: 'playwright' }),
    ).rejects.toThrow(/FOUNDRY_VAMPIRE_SENHA/);
  });
});
