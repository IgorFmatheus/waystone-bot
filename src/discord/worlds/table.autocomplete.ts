import { Injectable } from '@nestjs/common';
import { PermissionFlagsBits, type AutocompleteInteraction } from 'discord.js';
import { AutocompleteInterceptor } from 'necord';
import { TableAdminService } from '../../application/worlds/table-admin.service.js';

/** Sugere as mesas deste servidor que quem digita pode remover. */
@Injectable()
export class TableAutocomplete extends AutocompleteInterceptor {
  constructor(private readonly tables: TableAdminService) {
    super();
  }

  async transformOptions(interaction: AutocompleteInteraction) {
    if (!interaction.guildId) return interaction.respond([]);
    const typed = interaction.options.getFocused().toLowerCase();
    const choices = this.tables
      .removableTables({
        guildId: interaction.guildId,
        userId: interaction.user.id,
        isServerAdmin: interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ?? false,
      })
      .map((t) => ({
        name: `${t.worldTitle} (${t.instanceId})`.slice(0, 100),
        value: String(t.id),
      }))
      .filter((c) => c.name.toLowerCase().includes(typed))
      .slice(0, 25);
    await interaction.respond(choices);
  }
}
