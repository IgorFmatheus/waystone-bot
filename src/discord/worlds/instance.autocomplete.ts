import { Injectable } from '@nestjs/common';
import type { AutocompleteInteraction } from 'discord.js';
import { AutocompleteInterceptor } from 'necord';
import { WorldRegistrationService } from '../../application/worlds/world-registration.service.js';

/** Sugere só as instâncias que este mestre pode cadastrar neste servidor. */
@Injectable()
export class InstanceAutocomplete extends AutocompleteInterceptor {
  constructor(private readonly worlds: WorldRegistrationService) {
    super();
  }

  async transformOptions(interaction: AutocompleteInteraction) {
    if (!interaction.guildId) return interaction.respond([]);
    const typed = interaction.options.getFocused().toLowerCase();
    const choices = this.worlds
      .authorizedInstances(interaction.guildId, interaction.user.id)
      .filter((i) => i.id.includes(typed))
      .slice(0, 25)
      .map((i) => ({ name: i.id, value: i.id }));
    await interaction.respond(choices);
  }
}
