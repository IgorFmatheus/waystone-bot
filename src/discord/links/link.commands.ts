import { Injectable, Logger, UseInterceptors } from '@nestjs/common';
import {
  InteractionContextType,
  MessageFlags,
  userMention,
  type ButtonInteraction,
  type GuildMember,
  type User,
} from 'discord.js';
import {
  Button,
  type ButtonContext,
  ComponentParam,
  Context,
  createCommandGroupDecorator,
  Options,
  SlashCommand,
  type SlashCommandContext,
  StringOption,
  Subcommand,
  UserOption,
} from 'necord';
import { LinkService } from '../../application/links/link.service.js';
import { UserError } from '../../common/errors.js';
import { CharacterThreadsService } from '../characters/character-threads.service.js';
import { categoryOf } from '../channel-context.js';
import { replyWithError } from '../interaction-errors.js';
import { LinkDiscordService } from './link-discord.service.js';
import { LinkAutocomplete } from './link.autocomplete.js';
import { answeredMessage, LINK_IDS } from './link.messages.js';

const GUILD_ONLY = [InteractionContextType.Guild];

const PlayerCommand = createCommandGroupDecorator({
  name: 'player',
  description: 'Jogadores desta mesa',
  contexts: GUILD_ONLY,
});

class LinkOptions {
  @StringOption({ name: 'table', description: 'Mesa', required: true, autocomplete: true })
  table!: string;

  @StringOption({
    name: 'foundry_user',
    description: 'Seu usuário no Foundry',
    required: true,
    autocomplete: true,
  })
  foundryUser!: string;
}

class UnlinkOptions {
  @StringOption({ name: 'table', description: 'Mesa', required: true, autocomplete: true })
  table!: string;
}

class PlayerLinkOptions {
  @UserOption({ name: 'member', description: 'Jogador no Discord', required: true })
  member!: User;

  @StringOption({
    name: 'foundry_user',
    description: 'Usuário do jogador no Foundry',
    required: true,
    autocomplete: true,
  })
  foundryUser!: string;
}

class PlayerUnlinkOptions {
  @UserOption({ name: 'member', description: 'Jogador no Discord', required: true })
  member!: User;
}

function roleIds(member: GuildMember): string[] {
  return [...member.roles.cache.keys()];
}

@Injectable()
export class LinkCommands {
  private readonly logger = new Logger(LinkCommands.name);

  constructor(
    private readonly links: LinkService,
    private readonly discord: LinkDiscordService,
    private readonly threads: CharacterThreadsService,
  ) {}

  @UseInterceptors(LinkAutocomplete)
  @SlashCommand({
    name: 'link',
    description: 'Pede o vínculo com o seu usuário do Foundry em uma mesa',
    contexts: GUILD_ONLY,
  })
  async link(@Context() [interaction]: SlashCommandContext, @Options() options: LinkOptions) {
    try {
      if (!interaction.inCachedGuild()) throw new UserError('Use este comando em um servidor.');
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const { guild, user, member } = interaction;
      const table = this.links.tableInGuild(guild.id, Number(options.table));
      const isGm = this.links.isTableGm(table, user.id, roleIds(member));
      const link = await this.links.requestByPlayer(table, user.id, options.foundryUser, isGm);

      if (link.status === 'active') {
        await this.discord.grantPlayerRole(guild, table, user.id);
        const note = await this.threads.onLinkActivated(guild, table, link);
        await interaction.editReply(
          `Vínculo com ${link.foundryUserName} ativo na mesa ${table.worldTitle}. ${note}`,
        );
        return;
      }
      try {
        await this.discord.sendRequest(guild, table, link);
      } catch (error) {
        this.links.unlink(table, user.id);
        throw error;
      }
      await interaction.editReply(
        `Pedido enviado ao mestre da mesa ${table.worldTitle}. Você recebe uma mensagem quando ele responder.`,
      );
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @UseInterceptors(LinkAutocomplete)
  @SlashCommand({
    name: 'unlink',
    description: 'Encerra o seu vínculo em uma mesa',
    contexts: GUILD_ONLY,
  })
  async unlink(@Context() [interaction]: SlashCommandContext, @Options() options: UnlinkOptions) {
    try {
      if (!interaction.inCachedGuild()) throw new UserError('Use este comando em um servidor.');
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const { guild, user } = interaction;
      const table = this.links.tableInGuild(guild.id, Number(options.table));
      const link = this.links.unlink(table, user.id);
      await this.discord.revokePlayerRole(guild, table, user.id);
      await this.threads.removeMember(guild, table, user.id);
      await this.discord.notifyGm(
        guild,
        table,
        `${userMention(user.id)} desfez o vínculo com ${link.foundryUserName}.`,
      );
      await interaction.editReply('Vínculo desfeito. Nada mudou na ficha do Foundry.');
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  // Os subcomandos de /player ficam em PlayerCommands, abaixo; os botões dos dois lados, aqui.

  @Button(`${LINK_IDS.accept}/:linkId`)
  async accept(@Context() [interaction]: ButtonContext, @ComponentParam('linkId') linkId: string) {
    await this.answer(interaction, async () => {
      const link = await this.links.confirm(Number(linkId), interaction.user.id, 'player', false);
      const table = this.links.table(link.tableId);
      const guild = await this.discord.guildOf(interaction.client, table);
      await this.discord.grantPlayerRole(guild, table, link.discordUserId);
      await this.discord.closeInvite(guild, table, link.discordUserId);
      const note = await this.threads.onLinkActivated(guild, table, link);
      await this.discord.notifyGm(
        guild,
        table,
        `${userMention(link.discordUserId)} aceitou o convite: vínculo com ${link.foundryUserName} ativo.`,
      );
      return `Vínculo ativo. Você já vê os canais da mesa ${table.worldTitle}. ${note}`;
    });
  }

  @Button(`${LINK_IDS.decline}/:linkId`)
  async decline(@Context() [interaction]: ButtonContext, @ComponentParam('linkId') linkId: string) {
    await this.answer(interaction, async () => {
      const link = this.links.decline(Number(linkId), interaction.user.id, 'player', false);
      const table = this.links.table(link.tableId);
      const guild = await this.discord.guildOf(interaction.client, table);
      await this.discord.closeInvite(guild, table, link.discordUserId);
      await this.discord.notifyGm(
        guild,
        table,
        `${userMention(link.discordUserId)} recusou o convite para o vínculo com ${link.foundryUserName}.`,
      );
      return 'Convite recusado.';
    });
  }

  @Button(`${LINK_IDS.approve}/:linkId`)
  async approve(@Context() [interaction]: ButtonContext, @ComponentParam('linkId') linkId: string) {
    await this.answer(interaction, async () => {
      const id = Number(linkId);
      const table = this.links.tableOfLink(id);
      const isGm = this.gmOf(interaction, table);
      const link = await this.links.confirm(id, interaction.user.id, 'gm', isGm);
      const guild = await this.discord.guildOf(interaction.client, table);
      await this.discord.grantPlayerRole(guild, table, link.discordUserId);
      const note = await this.threads.onLinkActivated(guild, table, link);
      await this.discord.notifyPlayer(
        guild,
        link.discordUserId,
        `Seu vínculo na mesa ${table.worldTitle} foi aprovado. Você já vê os canais da mesa. ${note}`,
      );
      return `Vínculo de ${userMention(link.discordUserId)} com ${link.foundryUserName} aprovado por ${userMention(interaction.user.id)}.`;
    });
  }

  @Button(`${LINK_IDS.reject}/:linkId`)
  async reject(@Context() [interaction]: ButtonContext, @ComponentParam('linkId') linkId: string) {
    await this.answer(interaction, async () => {
      const id = Number(linkId);
      const table = this.links.tableOfLink(id);
      const link = this.links.decline(id, interaction.user.id, 'gm', this.gmOf(interaction, table));
      const guild = await this.discord.guildOf(interaction.client, table);
      await this.discord.notifyPlayer(
        guild,
        link.discordUserId,
        `Seu pedido de vínculo na mesa ${table.worldTitle} foi recusado.`,
      );
      return `Pedido de ${userMention(link.discordUserId)} recusado por ${userMention(interaction.user.id)}.`;
    });
  }

  private gmOf(interaction: ButtonInteraction, table: Parameters<LinkService['isTableGm']>[0]) {
    const member = interaction.inCachedGuild() ? interaction.member : undefined;
    return this.links.isTableGm(table, interaction.user.id, member ? roleIds(member) : []);
  }

  /**
   * Responde a um convite ou pedido. Erros vão só para quem clicou, sem apagar os botões, que
   * podem estar em um canal visto por outras pessoas; o resultado substitui a mensagem.
   */
  private async answer(interaction: ButtonInteraction, action: () => Promise<string>) {
    try {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const outcome = await action();
      await interaction.message.edit(answeredMessage(outcome));
      await interaction.editReply(outcome);
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }
}

@Injectable()
@PlayerCommand()
export class PlayerCommands {
  private readonly logger = new Logger(PlayerCommands.name);

  constructor(
    private readonly links: LinkService,
    private readonly discord: LinkDiscordService,
    private readonly threads: CharacterThreadsService,
  ) {}

  @UseInterceptors(LinkAutocomplete)
  @Subcommand({ name: 'link', description: 'Convida um jogador para o vínculo nesta mesa' })
  async link(@Context() [interaction]: SlashCommandContext, @Options() options: PlayerLinkOptions) {
    try {
      const { guild, gm, table } = this.gmContext(interaction);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      if (options.member.bot) throw new UserError('Bots não podem ser vinculados.');
      const link = await this.links.requestByGm(
        table,
        gm.id,
        options.member.id,
        options.foundryUser,
      );

      if (link.status === 'active') {
        await this.discord.grantPlayerRole(guild, table, link.discordUserId);
        const note = await this.threads.onLinkActivated(guild, table, link);
        await interaction.editReply(`Vínculo com ${link.foundryUserName} ativo. ${note}`);
        return;
      }
      let where: string;
      try {
        where = await this.discord.sendInvite(guild, table, link, gm.displayName);
      } catch (error) {
        this.links.unlink(table, link.discordUserId);
        throw error;
      }
      await interaction.editReply({
        content: `Convite enviado a ${userMention(link.discordUserId)} ${where}. Ele expira em 7 dias.`,
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  @Subcommand({ name: 'unlink', description: 'Encerra o vínculo de um jogador nesta mesa' })
  async unlink(
    @Context() [interaction]: SlashCommandContext,
    @Options() options: PlayerUnlinkOptions,
  ) {
    try {
      const { guild, table } = this.gmContext(interaction);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const link = this.links.unlink(table, options.member.id);
      await this.discord.revokePlayerRole(guild, table, link.discordUserId);
      await this.discord.closeInvite(guild, table, link.discordUserId);
      await this.threads.removeMember(guild, table, link.discordUserId);
      await this.discord.notifyPlayer(
        guild,
        link.discordUserId,
        `O mestre encerrou seu vínculo com ${link.foundryUserName} na mesa ${table.worldTitle}.`,
      );
      await interaction.editReply({
        content: `Vínculo de ${userMention(link.discordUserId)} desfeito. Nada mudou na ficha do Foundry.`,
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      await replyWithError(interaction, error, this.logger);
    }
  }

  /** A mesa vem do canal; só o mestre dela usa os comandos de /player. */
  private gmContext(interaction: SlashCommandContext[0]) {
    if (!interaction.inCachedGuild()) throw new UserError('Use este comando em um servidor.');
    const table = this.links.tableForCategory(interaction.guildId, categoryOf(interaction.channel));
    const gm = interaction.member;
    if (!this.links.isTableGm(table, gm.id, roleIds(gm))) {
      throw new UserError('Só o mestre da mesa usa este comando.');
    }
    return { guild: interaction.guild, gm, table };
  }
}
