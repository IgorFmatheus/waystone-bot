import type { Logger } from '@nestjs/common';
import { MessageFlags, type RepliableInteraction } from 'discord.js';
import { UserError } from '../common/errors.js';

/**
 * Mostra só a quem interagiu a mensagem de um `UserError`; outros erros vão para o log e
 * aparecem como falha genérica, sem expor detalhes internos.
 */
export async function replyWithError(
  interaction: RepliableInteraction,
  error: unknown,
  logger: Logger,
): Promise<void> {
  const isUserError = error instanceof UserError;
  if (!isUserError) logger.error(error);
  const content = isUserError ? error.message : 'Algo deu errado. Tente de novo em instantes.';
  try {
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply({ content, embeds: [], components: [] });
    } else {
      await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    }
  } catch (replyError) {
    logger.warn(`Não foi possível responder à interação: ${String(replyError)}`);
  }
}
