import { Injectable, Logger } from '@nestjs/common';
import type { AutocompleteInteraction } from 'discord.js';
import { AutocompleteInterceptor } from 'necord';
import { ResourceService } from '../../application/resources/resource.service.js';
import { CharacterContext } from '../characters/character-context.js';

/** Sugestões de `/resource`: os recursos do personagem do canal. */
@Injectable()
export class ResourceAutocomplete extends AutocompleteInterceptor {
  private readonly logger = new Logger(ResourceAutocomplete.name);

  constructor(
    private readonly context: CharacterContext,
    private readonly resources: ResourceService,
  ) {
    super();
  }

  async transformOptions(interaction: AutocompleteInteraction) {
    let choices: { name: string; value: string }[] = [];
    try {
      if (interaction.inCachedGuild()) {
        const { table, actorId } = await this.context.fromChannel(interaction);
        const list = await this.resources.list(
          table,
          actorId,
          this.context.who(interaction, table),
        );
        choices = list.map((r) => ({
          name:
            r.max === undefined ? `${r.label}: ${r.value}` : `${r.label}: ${r.value} / ${r.max}`,
          value: r.key,
        }));
      }
    } catch (error) {
      this.logger.debug(`Autocomplete sem sugestões: ${String(error)}`);
    }
    const typed = interaction.options.getFocused().toLowerCase();
    await interaction.respond(
      choices
        .filter((c) => c.name.toLowerCase().includes(typed))
        .map((c) => ({ name: c.name.slice(0, 100), value: c.value.slice(0, 100) }))
        .slice(0, 25),
    );
  }
}
