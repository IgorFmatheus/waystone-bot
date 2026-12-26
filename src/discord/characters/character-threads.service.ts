import { Injectable, Logger } from '@nestjs/common';
import { ChannelType, ThreadAutoArchiveDuration, type Guild, type ThreadChannel } from 'discord.js';
import {
  CharacterService,
  type CharacterRef,
} from '../../application/characters/character.service.js';
import { UserError } from '../../common/errors.js';
import type { CharacterThreadRow, LinkRow, TableRow } from '../../persistence/schema.js';
import { panelMessage } from './panel.render.js';

/** Tópicos privados dos personagens em #personagens e o painel fixado em cada um. */
@Injectable()
export class CharacterThreadsService {
  private readonly logger = new Logger(CharacterThreadsService.name);

  constructor(private readonly characters: CharacterService) {}

  /**
   * Ao ativar um vínculo, o personagem principal ganha tópico e painel. Devolve uma frase
   * para a resposta: onde está o tópico, ou por que ele ainda não existe.
   */
  async onLinkActivated(guild: Guild, table: TableRow, link: LinkRow): Promise<string> {
    try {
      const actor = await this.characters.mainCharacter(table, link.foundryUserId);
      if (!actor) {
        return `${link.foundryUserName} não tem personagem selecionado no Foundry, nem é dono de uma única ficha. Quando o mestre selecionar o personagem na Configuração do Usuário, use /panel para criar o tópico.`;
      }
      const thread = await this.ensureThread(guild, table, actor);
      return `O painel de ${actor.name} está em ${thread.toString()}.`;
    } catch (error) {
      this.logger.warn(`Não foi possível criar o tópico do personagem: ${String(error)}`);
      return 'O tópico do personagem não pôde ser criado agora; tente /panel.';
    }
  }

  /**
   * Cria o tópico do personagem se ainda não existe (ou foi apagado), põe nele todos os donos
   * vinculados e garante o painel fixado.
   */
  async ensureThread(guild: Guild, table: TableRow, actor: CharacterRef): Promise<ThreadChannel> {
    let row = this.characters.thread(table, actor.id);
    let thread = row ? await this.fetchThread(guild, row.threadId) : null;
    if (!row || !thread) {
      const parent = await guild.channels.fetch(table.charactersChannelId).catch(() => null);
      if (parent?.type !== ChannelType.GuildText) {
        throw new UserError('O canal #personagens desta mesa não existe mais. Avise o mestre.');
      }
      thread = await parent.threads.create({
        name: actor.name.slice(0, 100),
        type: ChannelType.PrivateThread,
        invitable: false,
        autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
        reason: `Painel de ${actor.name}`,
      });
      row = this.characters.saveThread(table, actor, thread.id);
    }
    if (thread.archived) await thread.setArchived(false);
    for (const userId of this.characters.ownerDiscordIds(table, actor)) {
      await this.bestEffort(`pôr ${userId} no tópico`, () => thread.members.add(userId));
    }
    await this.refreshPanel(guild, table, row, thread);
    return thread;
  }

  /** Reescreve o painel; se a mensagem sumiu, publica e fixa outra. */
  async refreshPanel(
    guild: Guild,
    table: TableRow,
    row: CharacterThreadRow,
    known?: ThreadChannel,
  ): Promise<void> {
    const thread = known ?? (await this.fetchThread(guild, row.threadId));
    if (!thread) return;
    const message = panelMessage(await this.characters.panel(table, row.actorId));
    if (row.panelMessageId) {
      try {
        if (thread.archived) await thread.setArchived(false);
        await thread.messages.edit(row.panelMessageId, message);
        return;
      } catch (error) {
        this.logger.debug(`Painel ${row.panelMessageId} não pôde ser editado: ${String(error)}`);
      }
    }
    const sent = await thread.send(message);
    await this.bestEffort('fixar o painel', () => sent.pin());
    this.characters.setPanelMessage(row, sent.id);
  }

  /** Tira o jogador dos tópicos da mesa quando o vínculo é desfeito. */
  async removeMember(guild: Guild, table: TableRow, discordUserId: string): Promise<void> {
    for (const row of this.characters.tableThreads(table)) {
      const thread = await this.fetchThread(guild, row.threadId);
      if (thread) {
        await this.bestEffort('tirar o jogador do tópico', () =>
          thread.members.remove(discordUserId),
        );
      }
    }
  }

  private async fetchThread(guild: Guild, threadId: string): Promise<ThreadChannel | null> {
    const channel = await guild.channels.fetch(threadId).catch(() => null);
    return channel?.isThread() ? channel : null;
  }

  private async bestEffort(what: string, action: () => Promise<unknown>) {
    try {
      await action();
    } catch (error) {
      this.logger.warn(`Não foi possível ${what}: ${String(error)}`);
    }
  }
}
