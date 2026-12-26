import { Injectable, Logger } from '@nestjs/common';
import { Client } from 'discord.js';
import { Once } from 'necord';
import { CharacterService } from '../../application/characters/character.service.js';
import { HistoryService, type HistoryNotice } from '../../application/history/history.service.js';
import { KeyedQueue } from '../../common/keyed-queue.js';
import type { FoundryEvent } from '../../foundry/foundry-client.js';
import { FoundryConnections } from '../../foundry/foundry-connections.js';
import { CharacterThreadsRepository } from '../../persistence/character-threads.repository.js';
import type { CharacterThreadRow, TableRow } from '../../persistence/schema.js';
import { CharacterThreadsService } from './character-threads.service.js';

/**
 * Leva o que acontece no Foundry aos personagens no Discord: registra o histórico, atualiza
 * os painéis e avisa no tópico o que aconteceu com o personagem sem ser ação dele, como dano,
 * efeito ou início do turno. Os eventos de cada instância são tratados em ordem, e o histórico
 * vem antes do painel, porque compara a ficha nova com a cópia que o painel atualiza.
 */
@Injectable()
export class PanelUpdater {
  private readonly logger = new Logger(PanelUpdater.name);
  private readonly queue = new KeyedQueue();

  constructor(
    private readonly foundry: FoundryConnections,
    private readonly characters: CharacterService,
    private readonly history: HistoryService,
    private readonly threadRows: CharacterThreadsRepository,
    private readonly threads: CharacterThreadsService,
    private readonly client: Client,
  ) {}

  @Once('clientReady')
  start() {
    for (const instanceId of this.foundry.instanceIds()) {
      this.foundry.client(instanceId).events$.subscribe((event) => {
        void this.queue
          .run(instanceId, () => this.handle(instanceId, event))
          .catch((error: unknown) => {
            this.logger.warn(`Evento do Foundry não tratado: ${String(error)}`);
          });
      });
    }
  }

  async handle(instanceId: string, event: FoundryEvent): Promise<void> {
    if (event.type === 'chatMessageUpdated' || event.type === 'chatMessageDeleted') return;
    const online = event.type !== 'status' || event.status.online;
    const notices = online ? await this.history.handle(instanceId, event) : [];
    if (event.type === 'actorUpdated') {
      await this.refresh(this.characters.threadsOfActor(instanceId, event.actorId));
    } else if (event.type === 'status') {
      // fechou: o painel passa a mostrar a cópia; voltou: as mudanças feitas no intervalo
      // não geraram aviso
      await this.refresh(this.characters.threadsOfInstance(instanceId));
    }
    for (const notice of notices) await this.notify(notice);
  }

  private async refresh(items: { thread: CharacterThreadRow; table: TableRow }[]) {
    for (const { thread, table } of items) {
      const guild = this.client.guilds.cache.get(table.guildId);
      if (!guild) continue;
      try {
        await this.threads.refreshPanel(guild, table, thread);
      } catch (error) {
        this.logger.warn(`Painel de ${thread.actorName} não atualizado: ${String(error)}`);
      }
    }
  }

  /** Mensagem curta no tópico, para o jogador receber a notificação no celular. */
  private async notify({ table, actorId, text }: HistoryNotice) {
    const row = this.threadRows.findByActor(table.id, actorId);
    const guild = this.client.guilds.cache.get(table.guildId);
    if (!row || !guild) return;
    const channel = await guild.channels.fetch(row.threadId).catch(() => null);
    if (!channel?.isSendable()) return;
    await channel
      .send({ content: text, allowedMentions: { parse: [] } })
      .catch((error: unknown) => {
        this.logger.warn(`Aviso não enviado ao tópico de ${row.actorName}: ${String(error)}`);
      });
  }
}
