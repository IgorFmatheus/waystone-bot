import { Injectable } from '@nestjs/common';
import type { BaseInteraction } from 'discord.js';
import { CharacterService } from '../../application/characters/character.service.js';
import { LinkService } from '../../application/links/link.service.js';
import type { Roller } from '../../application/rolls/roll.service.js';
import { UserError } from '../../common/errors.js';
import type { TableRow } from '../../persistence/schema.js';
import { categoryOf } from '../channel-context.js';

/** Descobre a mesa e o personagem de uma interação, e se quem tocou é mestre da mesa. */
@Injectable()
export class CharacterContext {
  constructor(
    private readonly characters: CharacterService,
    private readonly links: LinkService,
  ) {}

  /** Mesa pela categoria do canal; personagem pelo tópico, ou o principal de quem pediu. */
  async fromChannel(interaction: BaseInteraction<'cached'>) {
    const table = this.links.tableForCategory(interaction.guildId, categoryOf(interaction.channel));
    const threadId = interaction.channel?.isThread() ? interaction.channel.id : null;
    const actorId = await this.characters.characterInContext(table, threadId, interaction.user.id);
    return { table, actorId };
  }

  /** Mesa indicada num botão, conferindo que é deste servidor. */
  table(interaction: BaseInteraction<'cached'>, tableId: string): TableRow {
    return this.links.tableInGuild(interaction.guildId, Number(tableId));
  }

  who(interaction: BaseInteraction<'cached'>, table: TableRow): Roller {
    const roles = [...interaction.member.roles.cache.keys()];
    return {
      userId: interaction.user.id,
      isGm: this.links.isTableGm(table, interaction.user.id, roles),
    };
  }
}

/** Erro para interações fora de um servidor; botões e comandos só funcionam lá. */
export function notInGuild(): UserError {
  return new UserError('Use isto em um servidor.');
}
