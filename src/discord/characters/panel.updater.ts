import { Injectable, Logger } from '@nestjs/common';
import { Client } from 'discord.js';
import { Once } from 'necord';
import { filter } from 'rxjs';
import { CharacterService } from '../../application/characters/character.service.js';
import { FoundryConnections } from '../../foundry/foundry-connections.js';
import { CharacterThreadsService } from './character-threads.service.js';

/** Atualiza os painéis quando uma ficha muda no Foundry, venha a mudança de onde vier. */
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
      this.foundry
        .client(instanceId)
        .events$.pipe(filter((e) => e.type === 'actorUpdated'))
        .subscribe((event) => {
          void this.refresh(instanceId, event.actorId);
        });
    }
  }

  private async refresh(instanceId: string, actorId: string) {
    for (const { thread, table } of this.characters.threadsOfActor(instanceId, actorId)) {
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
