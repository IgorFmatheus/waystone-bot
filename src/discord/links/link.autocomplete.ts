import { Injectable, Logger } from '@nestjs/common';
import type { AutocompleteInteraction } from 'discord.js';
import { AutocompleteInterceptor } from 'necord';
import { LinkService } from '../../application/links/link.service.js';
import { categoryOf } from '../channel-context.js';

interface Choice {
  name: string;
  value: string;
}

/**
 * Sugestões de `/link`, `/unlink` e `/player link`: mesas do servidor, vínculos do jogador e
 * usuários do Foundry ainda livres.
 */
@Injectable()
export class LinkAutocomplete extends AutocompleteInterceptor {
  private readonly logger = new Logger(LinkAutocomplete.name);

  constructor(private readonly links: LinkService) {
    super();
  }

  async transformOptions(interaction: AutocompleteInteraction) {
    let choices: Choice[] = [];
    try {
      choices = await this.choices(interaction);
    } catch (error) {
      // sem mesa no contexto, por exemplo: a validação de verdade acontece no comando
      this.logger.debug(`Autocomplete sem sugestões: ${String(error)}`);
    }
    const typed = interaction.options.getFocused().toLowerCase();
    await interaction.respond(
      choices
        .filter((c) => c.name.toLowerCase().includes(typed))
        .map((c) => ({ ...c, name: c.name.slice(0, 100) }))
        .slice(0, 25),
    );
  }

  private async choices(interaction: AutocompleteInteraction): Promise<Choice[]> {
    if (!interaction.inCachedGuild()) return [];
    const { guildId, user, commandName } = interaction;
    const focused = interaction.options.getFocused(true).name;

    if (focused === 'table' && commandName === 'unlink') {
      return this.links.linksOf(guildId, user.id).map(({ link, table }) => ({
        name: `${table.worldTitle} (${link.foundryUserName})`,
        value: String(table.id),
      }));
    }
    if (focused === 'table') {
      return this.links
        .activeTables(guildId)
        .map((t) => ({ name: t.worldTitle, value: String(t.id) }));
    }
    if (focused !== 'foundry_user') return [];

    const table =
      commandName === 'link'
        ? this.links.tableInGuild(guildId, Number(interaction.options.getString('table')))
        : this.links.tableForCategory(guildId, categoryOf(interaction.channel));
    const isGm = this.links.isTableGm(table, user.id, [...interaction.member.roles.cache.keys()]);
    const users = await this.links.availableFoundryUsers(table, isGm);
    return users.map((u) => ({ name: u.isGM ? `${u.name} (mestre)` : u.name, value: u.id }));
  }
}
