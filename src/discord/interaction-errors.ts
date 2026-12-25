import type { Logger } from '@nestjs/common';
import { MessageFlags, type RepliableInteraction } from 'discord.js';
import { UserError } from '../common/errors.js';

/**
 * Mostra só a quem interagiu a mensagem de um `UserError`; outros erros vão para o log e
 * aparecem como falha genérica, sem expor detalhes internos. Com `keepMessage`, o aviso
 * chega como mensagem nova e a tela em que a pessoa tocou continua como estava.
 */
export async function replyWithError(
  interaction: RepliableInteraction,
  error: unknown,
  logger: Logger,
  options: { keepMessage?: boolean } = {},
): Promise<void> {
  const isUserError = error instanceof UserError;
  if (!isUserError) logger.error(error);
  const content = isUserError ? error.message : 'Algo deu errado. Tente de novo em instantes.';
  try {
    if ((interaction.deferred || interaction.replied) && options.keepMessage) {
      await interaction.followUp({ content, flags: MessageFlags.Ephemeral });
    } else if (interaction.deferred || interaction.replied) {
      await interaction.editReply({ content, embeds: [], components: [] });
    } else {
      await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    }
  } catch (replyError) {
    logger.warn(`Não foi possível responder à interação: ${String(replyError)}`);
  }
}
