import { Injectable, Logger } from '@nestjs/common';
import { Client } from 'discord.js';
import { Once } from 'necord';
import { CharacterService } from '../../application/characters/character.service.js';
import { FoundryConnections } from '../../foundry/foundry-connections.js';
import type { CharacterThreadRow, TableRow } from '../../persistence/schema.js';
import { CharacterThreadsService } from './character-threads.service.js';

/**
 * Atualiza os painéis quando uma ficha muda no Foundry, venha a mudança de onde vier, e
 * reescreve todos os de uma instância quando o mundo fecha ou volta.
 */
@Injectable()
export class PanelUpdater {
  private readonly logger = new Logger(PanelUpdater.name);

  constructor(
    private readonly foundry: FoundryConnections,
    private readonly characters: CharacterService,
    private readonly threads: CharacterThreadsService,
    private readonly client: Client,
  ) {}

  @Once('clientReady')
  start() {
    for (const instanceId of this.foundry.instanceIds()) {
      this.foundry.client(instanceId).events$.subscribe((event) => {
        if (event.type === 'actorUpdated') {
          void this.refresh(this.characters.threadsOfActor(instanceId, event.actorId));
        } else if (event.type === 'status') {
          // fechou: o painel passa a mostrar a cópia; voltou: as mudanças feitas no intervalo
          // não geraram aviso
          void this.refresh(this.characters.threadsOfInstance(instanceId));
        }
      });
    }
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
}
