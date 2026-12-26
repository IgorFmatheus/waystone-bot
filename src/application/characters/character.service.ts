import { Injectable } from '@nestjs/common';
import { UserError } from '../../common/errors.js';
import { ActorNotFoundError, type ActorData } from '../../foundry/foundry-client.js';
import { FoundryConnections } from '../../foundry/foundry-connections.js';
import { CharacterThreadsRepository } from '../../persistence/character-threads.repository.js';
import { LinksRepository } from '../../persistence/links.repository.js';
import type { CharacterThreadRow, TableRow } from '../../persistence/schema.js';
import type { Capability, SheetView, SystemAdapter } from '../../systems/core/system-adapter.js';
import { SystemRegistry } from '../../systems/core/system-registry.js';

/** Tudo o que o painel fixado no tópico mostra. */
export interface PanelData {
  table: TableRow;
  sheet: SheetView;
  online: boolean;
  capabilities: Capability[];
  lastRoll?: { formula: string; total: number };
}

/** Personagens no Discord: o principal de cada jogador, quem pode vê-los e o painel. */
@Injectable()
export class CharacterService {
  constructor(
    private readonly foundry: FoundryConnections,
    private readonly systems: SystemRegistry,
    private readonly threads: CharacterThreadsRepository,
    private readonly links: LinksRepository,
  ) {}

  adapter(table: TableRow): SystemAdapter {
    return this.systems.create(table.systemId, this.foundry.client(table.instanceId));
  }

  /** O personagem selecionado no usuário do Foundry, se houver. */
  async mainCharacter(table: TableRow, foundryUserId: string): Promise<ActorData | undefined> {
    const client = this.foundry.client(table.instanceId);
    const user = (await client.listUsers()).find((u) => u.id === foundryUserId);
    if (!user?.characterId) return undefined;
    try {
      return await client.getActor(user.characterId);
    } catch (error) {
      if (error instanceof ActorNotFoundError) return undefined;
      throw error;
    }
  }

  /** Contas do Discord com vínculo ativo cujo usuário do Foundry é dono do personagem. */
  ownerDiscordIds(table: TableRow, actor: ActorData): string[] {
    return this.links
      .listActiveByTable(table.id)
      .filter((l) => actor.ownerUserIds.includes(l.foundryUserId))
      .map((l) => l.discordUserId);
  }

  /** O mestre vê todos; o jogador, só os personagens de que é dono pelo vínculo. */
  async assertCanView(
    table: TableRow,
    actorId: string,
    userId: string,
    isGm: boolean,
  ): Promise<ActorData> {
    const actor = await this.foundry.client(table.instanceId).getActor(actorId);
    if (!isGm && !this.ownerDiscordIds(table, actor).includes(userId)) {
      throw new UserError('Este personagem não é seu.');
    }
    return actor;
  }

  /** O personagem do tópico em que o comando foi usado; fora dele, o principal de quem pediu. */
  async characterInContext(
    table: TableRow,
    threadId: string | null,
    userId: string,
  ): Promise<string> {
    const thread = threadId ? this.threads.findByThread(threadId) : undefined;
    if (thread?.tableId === table.id) return thread.actorId;
    const link = this.links.findByDiscordUser(table.id, userId);
    if (link?.status !== 'active') {
      throw new UserError('Você não tem vínculo nesta mesa. Use /link para pedir.');
    }
    const actor = await this.mainCharacter(table, link.foundryUserId);
    if (!actor) {
      throw new UserError(
        `O usuário ${link.foundryUserName} não tem personagem selecionado no Foundry. Peça ao mestre.`,
      );
    }
    return actor.id;
  }

  async panel(table: TableRow, actorId: string): Promise<PanelData> {
    const adapter = this.adapter(table);
    const [sheet, status] = await Promise.all([
      adapter.getSheet(actorId),
      this.foundry.client(table.instanceId).getStatus(),
    ]);
    const thread = this.threads.findByActor(table.id, actorId);
    return {
      table,
      sheet,
      // a instância pode estar com outro mundo aberto
      online: status.online && status.worldId === table.worldId,
      capabilities: adapter.capabilities(),
      ...(thread?.lastFormula && thread.lastTotal !== null
        ? { lastRoll: { formula: thread.lastFormula, total: thread.lastTotal } }
        : {}),
    };
  }

  async sheet(table: TableRow, actorId: string): Promise<SheetView> {
    return this.adapter(table).getSheet(actorId);
  }

  thread(table: TableRow, actorId: string): CharacterThreadRow | undefined {
    return this.threads.findByActor(table.id, actorId);
  }

  tableThreads(table: TableRow): CharacterThreadRow[] {
    return this.threads.listByTable(table.id);
  }

  saveThread(table: TableRow, actor: ActorData, threadId: string): CharacterThreadRow {
    const existing = this.threads.findByActor(table.id, actor.id);
    if (existing) return this.threads.update(existing.id, { threadId, panelMessageId: null });
    return this.threads.insert({
      tableId: table.id,
      actorId: actor.id,
      actorName: actor.name,
      threadId,
    });
  }

  setPanelMessage(thread: CharacterThreadRow, messageId: string): CharacterThreadRow {
    return this.threads.update(thread.id, { panelMessageId: messageId });
  }

  /** Tópicos do personagem em todas as mesas ativas, para atualizar os painéis. */
  threadsOfInstance(instanceId: string) {
    return this.threads.listByInstance(instanceId);
  }

  threadsOfActor(instanceId: string, actorId: string) {
    return this.threads.listByInstanceActor(instanceId, actorId);
  }
}
