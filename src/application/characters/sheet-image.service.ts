import { Injectable } from '@nestjs/common';
import { UserError } from '../../common/errors.js';
import { FoundryConnections } from '../../foundry/foundry-connections.js';
import type { TableRow } from '../../persistence/schema.js';
import type { SheetTab } from '../../systems/core/system-adapter.js';
import type { Roller } from '../rolls/roll.service.js';
import { WorldQueue } from '../world-queue.js';
import { CharacterService } from './character.service.js';

export interface SheetImage {
  actorName: string;
  png: Buffer;
  tabs: SheetTab[];
  /** A aba do print; vazia quando o sistema não lista abas. */
  tab?: SheetTab;
}

/**
 * Print da ficha como o Foundry a desenha. Só o dono ou o mestre pedem, com o mundo aberto,
 * e os prints passam pela fila do mundo, um por vez, porque usam a mesma página.
 */
@Injectable()
export class SheetImageService {
  constructor(
    private readonly characters: CharacterService,
    private readonly foundry: FoundryConnections,
    private readonly queue: WorldQueue,
  ) {}

  async capture(
    table: TableRow,
    actorId: string,
    who: Roller,
    tabId?: string,
  ): Promise<SheetImage> {
    const adapter = this.characters.adapter(table);
    if (!adapter.capabilities().includes('sheetImage')) {
      throw new UserError('Este sistema não mostra a ficha do Foundry.');
    }
    const actor = await this.characters.assertCanView(table, actorId, who.userId, who.isGm);
    // só as abas que o adaptador libera: anotações e configurações nunca viram print
    const offered = adapter.sheetTabs();
    if (tabId && !offered.some((t) => t.id === tabId)) {
      throw new UserError('Esta aba não existe na ficha.');
    }
    const client = this.foundry.client(table.instanceId);
    const capture = await this.queue.run(table.instanceId, () => client.sheetImage(actorId, tabId));
    // a ficha diz quais abas tem: a Everest, por exemplo, acrescenta Em sessão e Evolução
    const tabs =
      capture.tabs.length > 0 ? offered.filter((t) => capture.tabs.includes(t.id)) : offered;
    const tab = tabs.find((t) => t.id === capture.active);
    return { actorName: actor.name, png: capture.png, tabs, ...(tab ? { tab } : {}) };
  }
}
