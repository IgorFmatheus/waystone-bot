import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { Client } from 'discord.js';
import { Once } from 'necord';
import type { WorldStatus } from '../../foundry/foundry-client.js';
import { FoundryConnections } from '../../foundry/foundry-connections.js';
import { TablesRepository } from '../../persistence/tables.repository.js';

/** Quanto tempo o mundo pode ficar fora antes do aviso; quedas curtas se resolvem sozinhas. */
export const WORLD_DOWN_ALERT_MS = 2 * 60 * 1000;

interface Watch {
  /** Mundo aberto da última vez que a instância esteve online. */
  worldId?: string;
  timer?: NodeJS.Timeout;
  /** Mundo cuja queda já foi avisada em #mestre. */
  alerted?: string;
}

/**
 * Avisa em #mestre quando o mundo da mesa fica fora do ar por mais de dois minutos, e de novo
 * quando volta. Quedas curtas, como o reinício diário, não geram aviso.
 */
@Injectable()
export class WorldWatchService implements OnApplicationShutdown {
  private readonly logger = new Logger(WorldWatchService.name);
  private readonly watches = new Map<string, Watch>();
  alertDelayMs = WORLD_DOWN_ALERT_MS;

  constructor(
    private readonly foundry: FoundryConnections,
    private readonly tables: TablesRepository,
    private readonly client: Client,
  ) {}

  @Once('clientReady')
  start() {
    for (const instanceId of this.foundry.instanceIds()) {
      this.foundry.client(instanceId).events$.subscribe((event) => {
        if (event.type === 'status') this.onStatus(instanceId, event.status);
      });
    }
  }

  onApplicationShutdown() {
    for (const watch of this.watches.values()) clearTimeout(watch.timer);
  }

  onStatus(instanceId: string, status: WorldStatus) {
    const watch = this.watches.get(instanceId) ?? {};
    this.watches.set(instanceId, watch);
    if (status.online && status.worldId) {
      clearTimeout(watch.timer);
      watch.timer = undefined;
      if (watch.alerted === status.worldId) {
        void this.post(instanceId, status.worldId, 'O mundo voltou ao ar. O bot está conectado.');
      }
      watch.alerted = undefined;
      watch.worldId = status.worldId;
      return;
    }
    const worldId = watch.worldId;
    if (!worldId || watch.timer || watch.alerted === worldId) return;
    watch.timer = setTimeout(() => {
      watch.timer = undefined;
      watch.alerted = worldId;
      void this.post(
        instanceId,
        worldId,
        `O mundo está fora do ar há ${String(Math.round(this.alertDelayMs / 60_000))} minutos. ` +
          'As fichas mostram a última cópia salva e as rolagens ficam paradas; o bot ' +
          'reconecta sozinho quando o mundo voltar.',
      );
    }, this.alertDelayMs);
    watch.timer.unref();
  }

  private async post(instanceId: string, worldId: string, text: string) {
    const table = this.tables.findByWorld(instanceId, worldId);
    if (table?.status !== 'active') return;
    try {
      const guild = this.client.guilds.cache.get(table.guildId);
      const channel = await guild?.channels.fetch(table.gmChannelId);
      if (channel?.isSendable()) {
        await channel.send({ content: text, allowedMentions: { parse: [] } });
      }
    } catch (error) {
      this.logger.warn(`Aviso de ${table.worldTitle} não enviado: ${String(error)}`);
    }
  }
}
