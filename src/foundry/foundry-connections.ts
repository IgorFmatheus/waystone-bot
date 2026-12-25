import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { loadInstances, type FoundryInstanceConfig } from '../config/instances.js';
import { FakeFoundryClient } from './fake/fake-foundry-client.js';
import type { FoundryClient } from './foundry-client.js';

interface Connection {
  config: FoundryInstanceConfig;
  client: FoundryClient;
}

/** Um cliente do Foundry por instância do `instances.yaml`, cada um isolado dos outros. */
@Injectable()
export class FoundryConnections implements OnModuleInit {
  private readonly logger = new Logger(FoundryConnections.name);
  private readonly connections = new Map<string, Connection>();

  constructor(private readonly config: ConfigService<Env, true>) {}

  async onModuleInit() {
    const file = this.config.get('INSTANCES_FILE', { infer: true });
    const mode = this.config.get('FOUNDRY_CLIENT', { infer: true });
    const instances = await loadInstances(file).catch((error: unknown) => {
      if (isMissingFile(error)) {
        throw new Error(
          `Arquivo de instâncias não encontrado: ${file}. Copie o instances.example.yaml.`,
        );
      }
      throw error;
    });
    for (const instance of instances) {
      this.connections.set(instance.id, { config: instance, client: createClient(mode) });
    }
    this.logger.log(`${instances.length} instância(s) do Foundry no modo ${mode}`);
  }

  instanceIds(): string[] {
    return [...this.connections.keys()];
  }

  instances(): FoundryInstanceConfig[] {
    return [...this.connections.values()].map((c) => c.config);
  }

  instance(instanceId: string): FoundryInstanceConfig {
    return this.connection(instanceId).config;
  }

  client(instanceId: string): FoundryClient {
    return this.connection(instanceId).client;
  }

  private connection(instanceId: string): Connection {
    const connection = this.connections.get(instanceId);
    if (!connection) throw new Error(`Instância do Foundry desconhecida: ${instanceId}`);
    return connection;
  }
}

function createClient(mode: Env['FOUNDRY_CLIENT']): FoundryClient {
  switch (mode) {
    case 'fake':
      return new FakeFoundryClient();
    case 'playwright':
      throw new Error(
        'O cliente Playwright entra na etapa 3; por enquanto use FOUNDRY_CLIENT=fake.',
      );
  }
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
