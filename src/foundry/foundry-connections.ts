import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { readInstances, type FoundryInstanceConfig } from '../config/instances.js';
import { FakeFoundryClient } from './fake/fake-foundry-client.js';
import { sampleWorld, vampireWorld } from './fake/sample-world.js';
import type { FoundryClient } from './foundry-client.js';
import { BrowserHost } from './playwright/browser-host.js';
import { PlaywrightFoundryClient } from './playwright/playwright-foundry-client.js';

interface Connection {
  config: FoundryInstanceConfig;
  client: FoundryClient;
}

/** Um cliente do Foundry por instância do `instances.yaml`, cada um isolado dos outros. */
@Injectable()
export class FoundryConnections
  implements OnModuleInit, OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(FoundryConnections.name);
  private readonly connections = new Map<string, Connection>();
  private readonly sessions: PlaywrightFoundryClient[] = [];
  private browser: BrowserHost | undefined;

  constructor(private readonly config: ConfigService<Env, true>) {}

  async onModuleInit() {
    const file = this.config.get('INSTANCES_FILE', { infer: true });
    const mode = this.config.get('FOUNDRY_CLIENT', { infer: true });
    const base64 = this.config.get('INSTANCES_BASE64', { infer: true });
    const instances = await readInstances({ file, base64 }).catch((error: unknown) => {
      if (isMissingFile(error)) {
        throw new Error(
          `Arquivo de instâncias não encontrado: ${file}. Copie o instances.example.yaml.`,
        );
      }
      throw error;
    });
    for (const instance of instances) {
      this.connections.set(instance.id, {
        config: instance,
        client: this.createClient(mode, instance),
      });
    }
    this.logger.log(`${instances.length} instância(s) do Foundry no modo ${mode}`);
  }

  /** As sessões reais conectam em segundo plano: o bot sobe mesmo com um mundo fechado. */
  onApplicationBootstrap() {
    for (const session of this.sessions) session.start();
  }

  async onApplicationShutdown() {
    await Promise.all(this.sessions.map((s) => s.stop()));
    await this.browser?.close();
  }

  /** Reinicia as sessões reais uma de cada vez, para não abrir todos os mundos juntos. */
  async restartSessions(): Promise<void> {
    for (const session of this.sessions) await session.restart();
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

  private createClient(
    mode: Env['FOUNDRY_CLIENT'],
    instance: FoundryInstanceConfig,
  ): FoundryClient {
    if (mode === 'fake') {
      const world = this.config.get('FAKE_WORLD', { infer: true });
      return new FakeFoundryClient(world === 'vampire' ? vampireWorld() : sampleWorld());
    }
    const password = process.env[instance.senhaEnv];
    if (!password) {
      throw new Error(
        `Defina a senha da instância ${instance.id} na variável de ambiente ${instance.senhaEnv}.`,
      );
    }
    const browser = (this.browser ??= new BrowserHost());
    const session = new PlaywrightFoundryClient({
      instanceId: instance.id,
      url: instance.url,
      user: instance.usuario,
      password,
      browser: () => browser.get(),
    });
    this.sessions.push(session);
    return session;
  }

  private connection(instanceId: string): Connection {
    const connection = this.connections.get(instanceId);
    if (!connection) throw new Error(`Instância do Foundry desconhecida: ${instanceId}`);
    return connection;
  }
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
