import { Injectable, Logger } from '@nestjs/common';
import {
  channelMention,
  MessageFlags,
  userMention,
  type Guild,
  type InteractionReplyOptions,
} from 'discord.js';
import type { Roller, RollOutcome } from '../../application/rolls/roll.service.js';
import { CharacterThreadsRepository } from '../../persistence/character-threads.repository.js';
import type { TableRow } from '../../persistence/schema.js';
import { CharacterThreadsService } from '../characters/character-threads.service.js';
import { rollCard, type RollCard } from './roll.render.js';

export interface PublishedRoll {
  /** Frase para quem rolou: onde o resultado foi parar. */
  summary: string;
  /** Cartão do resultado para mostrar só a quem rolou, quando ele não foi publicado. */
  privateResult?: RollCard;
}

/**
 * Leva o resultado aos canais conforme o modo, como no Foundry: a pública para #mesa, a
 * privada para o tópico e #mestre, a cega só para #mestre e a própria só para quem rolou.
 * Um NPC do mestre não tem tópico: a privada e a própria dele vão para #mestre.
 */
@Injectable()
export class RollPublisher {
  private readonly logger = new Logger(RollPublisher.name);

  constructor(
    private readonly threads: CharacterThreadsRepository,
    private readonly panels: CharacterThreadsService,
  ) {}

  async publish(
    guild: Guild,
    table: TableRow,
    actorId: string,
    roller: Roller,
    outcome: RollOutcome,
  ): Promise<PublishedRoll> {
    const thread = this.threads.findByActor(table.id, actorId);
    const result = rollCard(outcome, { tableId: table.id, actorId });
    const card = { content: `${userMention(roller.userId)} rolou`, ...result };
    const total = outcome.result.summary ?? String(outcome.result.total);
    let published: PublishedRoll;
    switch (outcome.mode) {
      case 'publicroll':
        await this.send(guild, table.tableChannelId, card);
        published = {
          summary: `Resultado **${total}** em ${channelMention(table.tableChannelId)}.`,
        };
        break;
      case 'gmroll': {
        const targets = thread ? [thread.threadId, table.gmChannelId] : [table.gmChannelId];
        for (const id of targets) await this.send(guild, id, card);
        published = {
          summary: `Resultado **${total}** em ${targets.map((id) => channelMention(id)).join(' e ')}.`,
        };
        break;
      }
      case 'blindroll':
        await this.send(guild, table.gmChannelId, card);
        published = { summary: 'Rolagem cega enviada ao mestre; só ele vê o resultado.' };
        break;
      case 'selfroll':
        if (!thread && roller.isGm) {
          await this.send(guild, table.gmChannelId, card);
          published = {
            summary: `Resultado **${total}** em ${channelMention(table.gmChannelId)}.`,
          };
        } else {
          published = { summary: 'Só você vê este resultado.', privateResult: result };
        }
        break;
    }
    if (thread) {
      try {
        await this.panels.refreshPanel(guild, table, thread);
      } catch (error) {
        this.logger.warn(`Painel não atualizado depois da rolagem: ${String(error)}`);
      }
    }
    return published;
  }

  private async send(
    guild: Guild,
    channelId: string,
    message: RollCard & { content: string },
  ): Promise<void> {
    const channel = await guild.channels.fetch(channelId).catch(() => null);
    if (!channel?.isSendable()) {
      this.logger.warn(`Canal ${channelId} indisponível para a rolagem`);
      return;
    }
    await channel.send({ ...message, allowedMentions: { parse: [] } });
  }
}

/**
 * Mostra só a quem rolou o resultado que não foi publicado, numa mensagem à parte: ela leva
 * a imagem dos dados e o menu de rerrolagem, que não cabem na tela de onde a rolagem saiu.
 */
export async function showPrivate(
  interaction: { followUp(options: InteractionReplyOptions): Promise<unknown> },
  published: PublishedRoll,
): Promise<void> {
  if (!published.privateResult) return;
  await interaction.followUp({ ...published.privateResult, flags: MessageFlags.Ephemeral });
}
