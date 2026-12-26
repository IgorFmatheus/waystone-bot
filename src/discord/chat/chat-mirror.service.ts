import { Injectable, Logger } from '@nestjs/common';
import { Client, type Guild } from 'discord.js';
import { Once } from 'necord';
import { chatTargets, type ChatTarget } from '../../application/chat/chat-routing.js';
import { CharacterService } from '../../application/characters/character.service.js';
import { KeyedQueue } from '../../common/keyed-queue.js';
import type { ChatMessageData } from '../../foundry/foundry-client.js';
import { FoundryConnections } from '../../foundry/foundry-connections.js';
import { CharacterThreadsRepository } from '../../persistence/character-threads.repository.js';
import { MirroredMessagesRepository } from '../../persistence/mirrored-messages.repository.js';
import type { TableRow } from '../../persistence/schema.js';
import { TablesRepository } from '../../persistence/tables.repository.js';
import { chatCard, type ChatCard } from './chat.render.js';

interface Destination {
  table: TableRow;
  guild: Guild;
}

/**
 * Espelha o chat do Foundry nos canais da mesa, em mão única: o que se escreve no Discord não
 * vai para o Foundry. Cada canal tem a sua fila, para as mensagens chegarem na ordem; o
 * discord.js cuida dos limites de envio. Edições e exclusões no Foundry seguem para cá.
 */
@Injectable()
export class ChatMirrorService {
  private readonly logger = new Logger(ChatMirrorService.name);
  private readonly channels = new KeyedQueue();

  constructor(
    private readonly foundry: FoundryConnections,
    private readonly characters: CharacterService,
    private readonly tables: TablesRepository,
    private readonly threads: CharacterThreadsRepository,
    private readonly mirrored: MirroredMessagesRepository,
    private readonly client: Client,
  ) {}

  @Once('clientReady')
  start() {
    for (const instanceId of this.foundry.instanceIds()) {
      this.foundry.client(instanceId).events$.subscribe((event) => {
        let work: Promise<void> | undefined;
        if (event.type === 'chatMessage') work = this.created(instanceId, event.message);
        else if (event.type === 'chatMessageUpdated')
          work = this.updated(instanceId, event.message);
        else if (event.type === 'chatMessageDeleted') {
          work = this.deleted(instanceId, event.messageId);
        }
        work?.catch((error: unknown) => {
          this.logger.warn(`Chat não espelhado: ${String(error)}`);
        });
      });
    }
  }

  async created(instanceId: string, message: ChatMessageData): Promise<void> {
    if (message.fromBot) return;
    const destination = await this.destination(instanceId);
    if (!destination) return;
    const { table, guild } = destination;
    const users = await this.foundry.client(instanceId).listUsers();
    const channelIds = this.channelIds(table, chatTargets(message, users));
    if (channelIds.length === 0) return;
    const card = this.card(table, message);
    for (const channelId of channelIds) {
      await this.channels.run(channelId, async () => {
        const channel = await guild.channels.fetch(channelId).catch(() => null);
        if (!channel?.isSendable()) return;
        const sent = await channel.send({ ...card, allowedMentions: { parse: [] } });
        this.mirrored.insert({
          tableId: table.id,
          foundryMessageId: message.id,
          channelId,
          discordMessageId: sent.id,
        });
      });
    }
  }

  async updated(instanceId: string, message: ChatMessageData): Promise<void> {
    const destination = await this.destination(instanceId);
    if (!destination) return;
    const { table, guild } = destination;
    const copies = this.mirrored.listByFoundryMessage(table.id, message.id);
    if (copies.length === 0) return;
    const card = this.card(table, message);
    for (const copy of copies) {
      await this.channels.run(copy.channelId, async () => {
        const channel = await guild.channels.fetch(copy.channelId).catch(() => null);
        if (channel?.isTextBased()) {
          await channel.messages
            .edit(copy.discordMessageId, { ...card, attachments: [] })
            .catch(() => {
              // a cópia foi apagada no Discord; nada a editar
            });
        }
      });
    }
  }

  async deleted(instanceId: string, messageId: string): Promise<void> {
    const destination = await this.destination(instanceId);
    if (!destination) return;
    const { table, guild } = destination;
    for (const copy of this.mirrored.listByFoundryMessage(table.id, messageId)) {
      await this.channels.run(copy.channelId, async () => {
        const channel = await guild.channels.fetch(copy.channelId).catch(() => null);
        if (channel?.isTextBased()) {
          await channel.messages.delete(copy.discordMessageId).catch(() => undefined);
        }
      });
    }
    this.mirrored.deleteByFoundryMessage(table.id, messageId);
  }

  /** A mesa do mundo aberto na instância, se estiver cadastrada e ativa. */
  private async destination(instanceId: string): Promise<Destination | undefined> {
    const status = await this.foundry.client(instanceId).getStatus();
    if (!status.online || !status.worldId) return undefined;
    const table = this.tables.findByWorld(instanceId, status.worldId);
    if (table?.status !== 'active') return undefined;
    const guild = this.client.guilds.cache.get(table.guildId);
    return guild ? { table, guild } : undefined;
  }

  private channelIds(table: TableRow, targets: ChatTarget[]): string[] {
    return targets.flatMap((target) => {
      switch (target.kind) {
        case 'table':
          return [table.tableChannelId];
        case 'gm':
          return [table.gmChannelId];
        case 'thread': {
          const thread = this.threads.findByActor(table.id, target.actorId);
          return thread ? [thread.threadId] : [];
        }
      }
    });
  }

  private card(table: TableRow, message: ChatMessageData): ChatCard {
    return chatCard(this.characters.adapter(table).describeChatMessage(message), message.mode);
  }
}
