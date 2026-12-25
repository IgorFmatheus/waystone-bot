/**
 * Erro com mensagem segura para mostrar ao jogador no Discord.
 * Os outros erros são registrados no log e aparecem como falha genérica.
 */
export class UserError extends Error {
  override name = 'UserError';
}
