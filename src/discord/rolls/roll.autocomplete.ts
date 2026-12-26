import { Injectable, Logger } from '@nestjs/common';
import type { AutocompleteInteraction } from 'discord.js';
import { AutocompleteInterceptor } from 'necord';
import { CharacterService } from '../../application/characters/character.service.js';
import { RollService } from '../../application/rolls/roll.service.js';
import { CharacterContext } from '../characters/character-context.js';

/**
 * Sugestões de `/roll`: as favoritas e as rolagens com nome do perfil do sistema. O que a
 * pessoa digitar fora da lista vale como fórmula livre.
 */
@Injectable()
export class RollAutocomplete extends AutocompleteInterceptor {
  private readonly logger = new Logger(RollAutocomplete.name);

  constructor(
    private readonly context: CharacterContext,
    private readonly characters: CharacterService,
    private readonly rolls: RollService,
  ) {
    super();
  }

  async transformOptions(interaction: AutocompleteInteraction) {
    const typed = interaction.options.getFocused().trim();
    let choices: { name: string; value: string }[] = [];
    try {
      if (interaction.inCachedGuild()) {
        const { table, actorId } = await this.context.fromChannel(interaction);
        const named = await this.characters.adapter(table).listRolls(actorId);
        const all = [
          ...this.rolls.favorites(table, actorId),
          ...named.map((o) => ({ id: `r:${o.id}`, label: o.label })),
        ];
        const seen = new Set<string>();
        choices = all
          .filter((o) => !seen.has(o.id) && seen.add(o.id))
          .map((o) => ({ name: o.label, value: o.id }));
      }
    } catch (error) {
      this.logger.debug(`Autocomplete sem sugestões: ${String(error)}`);
    }
    const lower = typed.toLowerCase();
    const matches = choices.filter((c) => c.name.toLowerCase().includes(lower));
    // a fórmula digitada aparece primeiro, para rolar sem escolher da lista
    const own =
      typed && !matches.some((c) => c.name === typed) ? [{ name: typed, value: typed }] : [];
    await interaction.respond(
      [...own, ...matches]
        .map((c) => ({ name: c.name.slice(0, 100), value: c.value.slice(0, 100) }))
        .slice(0, 25),
    );
  }
}
