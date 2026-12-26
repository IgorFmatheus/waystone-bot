import { Injectable } from '@nestjs/common';
import { UserError } from '../../common/errors.js';
import {
  ActorNotFoundError,
  OtherWorldOpenError,
  WorldOfflineError,
  type ActorData,
} from '../../foundry/foundry-client.js';
import { FoundryConnections } from '../../foundry/foundry-connections.js';
import { CharacterThreadsRepository } from '../../persistence/character-threads.repository.js';
import { LinksRepository } from '../../persistence/links.repository.js';
import type { CharacterThreadRow, TableRow } from '../../persistence/schema.js';
import { SheetCacheRepository } from '../../persistence/sheet-cache.repository.js';
import type { Capability, SheetView, SystemAdapter } from '../../systems/core/system-adapter.js';
import { SystemRegistry } from '../../systems/core/system-registry.js';

/** O que o bot precisa saber de um personagem para conferir permissões e nomear coisas. */
export interface CharacterRef {
  id: string;
  name: string;
  ownerUserIds: string[];
}

/** Ficha do adaptador; `savedAt` só existe quando ela veio da cópia, com o mundo fechado. */
export type CharacterSheet = SheetView & { savedAt?: Date };

const NO_COPY =
  'O mundo desta mesa está fechado no Foundry e o bot ainda não tem uma cópia desta ficha.';

/** Tudo o que o painel fixado no tópico mostra. */
export interface PanelData {
  table: TableRow;
  sheet: CharacterSheet;
  online: boolean;
  capabilities: Capability[];
  lastRoll?: { formula: string; total: number };
  /** Retrato que o Discord consegue buscar, já com o endereço do Foundry. */
  portrait?: string;
}

/**
 * Endereço público do retrato: uma URL https ou um caminho do Foundry, que serve os arquivos
 * do mundo sem login, quando o Foundry está em https. SVG fica de fora: o Discord não mostra.
 */
export function portraitUrl(img: string | undefined, foundryUrl: string): string | undefined {
  if (!img) return undefined;
  try {
    const base = foundryUrl.endsWith('/') ? foundryUrl : `${foundryUrl}/`;
    const url = new URL(img, base);
    if (url.protocol !== 'https:' || url.pathname.toLowerCase().endsWith('.svg')) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

/** Personagens no Discord: o principal de cada jogador, quem pode vê-los e o painel. */
@Injectable()
export class CharacterService {
  constructor(
    private readonly foundry: FoundryConnections,
    private readonly systems: SystemRegistry,
    private readonly threads: CharacterThreadsRepository,
    private readonly links: LinksRepository,
    private readonly cache: SheetCacheRepository,
  ) {}

  adapter(table: TableRow): SystemAdapter {
    return this.systems.create(table.systemId, this.foundry.client(table.instanceId));
  }

  /**
   * O personagem selecionado no usuário do Foundry. Sem seleção, a única ficha de que o
   * usuário é dono, já que muitos mestres só dão a posse da ficha ao jogador.
   */
  async mainCharacter(table: TableRow, foundryUserId: string): Promise<ActorData | undefined> {
    if (!(await this.isLive(table))) throw await this.notLive(table);
    const client = this.foundry.client(table.instanceId);
    const user = (await client.listUsers()).find((u) => u.id === foundryUserId);
    const owned = user?.ownedActorIds ?? [];
    const actorId = user?.characterId ?? (owned.length === 1 ? owned[0] : undefined);
    if (!actorId) return undefined;
    try {
      return await client.getActor(actorId);
    } catch (error) {
      if (error instanceof ActorNotFoundError) return undefined;
      throw error;
    }
  }

  /** Contas do Discord com vínculo ativo cujo usuário do Foundry é dono do personagem. */
  ownerDiscordIds(table: TableRow, actor: Pick<CharacterRef, 'ownerUserIds'>): string[] {
    return this.links
      .listActiveByTable(table.id)
      .filter((l) => actor.ownerUserIds.includes(l.foundryUserId))
      .map((l) => l.discordUserId);
  }

  /**
   * O mestre vê todos; o jogador, só os personagens de que é dono pelo vínculo. Com
   * `offline`, um mundo fechado usa os donos da última cópia; sem ele, a ação exige o mundo
   * aberto, como rolar ou alterar a ficha.
   */
  async assertCanView(
    table: TableRow,
    actorId: string,
    userId: string,
    isGm: boolean,
    options: { offline?: boolean } = {},
  ): Promise<CharacterRef> {
    const actor = await this.character(table, actorId, options.offline ?? false);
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
        `O usuário ${link.foundryUserName} não tem personagem selecionado no Foundry, nem é dono de uma única ficha. Peça ao mestre para selecionar o personagem na Configuração do Usuário.`,
      );
    }
    return actor.id;
  }

  async panel(table: TableRow, actorId: string): Promise<PanelData> {
    const sheet = await this.sheet(table, actorId);
    const thread = this.threads.findByActor(table.id, actorId);
    const portrait = portraitUrl(sheet.img, this.foundry.instance(table.instanceId).url);
    return {
      table,
      sheet,
      ...(portrait ? { portrait } : {}),
      online: sheet.savedAt === undefined,
      capabilities: this.adapter(table).capabilities(),
      ...(thread?.lastFormula && thread.lastTotal !== null
        ? { lastRoll: { formula: thread.lastFormula, total: thread.lastTotal } }
        : {}),
    };
  }

  /** Ficha ao vivo, guardando a cópia; com o mundo fechado, a última cópia. */
  async sheet(table: TableRow, actorId: string): Promise<CharacterSheet> {
    if (await this.isLive(table)) {
      const client = this.foundry.client(table.instanceId);
      const [sheet, actor] = await Promise.all([
        this.adapter(table).getSheet(actorId),
        client.getActor(actorId),
      ]);
      this.cache.saveSheet(owners(table, actor), { ...sheet });
      return sheet;
    }
    const cached = this.cache.find(table.id, actorId);
    if (!cached?.sheet) throw new UserError(NO_COPY);
    return { ...(cached.sheet as unknown as SheetView), savedAt: cached.savedAt };
  }

  /** A instância está online e com o mundo desta mesa aberto, e não outro. */
  async isLive(table: TableRow): Promise<boolean> {
    const status = await this.foundry.client(table.instanceId).getStatus();
    return status.online && status.worldId === table.worldId;
  }

  /** Explica por que a mesa não está ao vivo: mundo fechado ou outro mundo aberto. */
  private async notLive(table: TableRow): Promise<WorldOfflineError> {
    const status = await this.foundry.client(table.instanceId).getStatus();
    if (status.online && status.worldId && status.worldId !== table.worldId) {
      return new OtherWorldOpenError(status.worldTitle ?? status.worldId, table.worldTitle);
    }
    return new WorldOfflineError();
  }

  private async character(
    table: TableRow,
    actorId: string,
    allowCopy: boolean,
  ): Promise<CharacterRef> {
    if (await this.isLive(table)) {
      const actor = await this.foundry.client(table.instanceId).getActor(actorId);
      this.cache.saveOwners(owners(table, actor));
      return actor;
    }
    if (!allowCopy) throw await this.notLive(table);
    const cached = this.cache.find(table.id, actorId);
    if (!cached) throw new UserError(NO_COPY);
    return { id: cached.actorId, name: cached.actorName, ownerUserIds: cached.ownerUserIds };
  }

  thread(table: TableRow, actorId: string): CharacterThreadRow | undefined {
    return this.threads.findByActor(table.id, actorId);
  }

  tableThreads(table: TableRow): CharacterThreadRow[] {
    return this.threads.listByTable(table.id);
  }

  saveThread(
    table: TableRow,
    actor: Pick<CharacterRef, 'id' | 'name'>,
    threadId: string,
  ): CharacterThreadRow {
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

function owners(table: TableRow, actor: CharacterRef) {
  return {
    tableId: table.id,
    actorId: actor.id,
    actorName: actor.name,
    ownerUserIds: actor.ownerUserIds,
  };
}
