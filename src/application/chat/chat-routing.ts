import type { ChatMessageData, FoundryUser } from '../../foundry/foundry-client.js';

/** Para onde uma mensagem do chat vai no Discord: #mesa, #mestre ou o tópico de um personagem. */
export type ChatTarget = { kind: 'table' } | { kind: 'gm' } | { kind: 'thread'; actorId: string };

/**
 * Destinos de uma mensagem do Foundry, seguindo a arquitetura: ninguém vê no Discord algo que
 * não veria no Foundry. Mensagens do próprio bot não voltam, porque ele já as publicou.
 *
 * - Rolagens seguem o modo: pública em #mesa; privada no tópico de quem rolou e em #mestre;
 *   cega só em #mestre; própria só em #mestre quando é do mestre, e em lugar nenhum quando é
 *   de um jogador, porque o tópico também é visto pelo mestre.
 * - Sussurros vão aos tópicos dos personagens de quem escreveu e de quem recebeu, e a #mestre.
 * - O resto, como narração e cartões públicos, vai para #mesa.
 */
export function chatTargets(message: ChatMessageData, users: FoundryUser[]): ChatTarget[] {
  if (message.fromBot) return [];
  const byId = new Map(users.map((u) => [u.id, u]));
  const authorIsGm = message.authorId ? (byId.get(message.authorId)?.isGM ?? false) : false;
  const threadOf = (userId: string | undefined): ChatTarget[] => {
    const user = userId ? byId.get(userId) : undefined;
    return user && !user.isGM && user.characterId
      ? [{ kind: 'thread', actorId: user.characterId }]
      : [];
  };
  const speakerThread: ChatTarget[] = message.speakerActorId
    ? [{ kind: 'thread', actorId: message.speakerActorId }]
    : [];
  const onlySelf = message.whisper.length === 1 && message.whisper[0] === message.authorId;

  let targets: ChatTarget[];
  if (message.rolls.length > 0 || message.mode === 'blindroll') {
    switch (message.mode) {
      case 'publicroll':
        targets = [{ kind: 'table' }];
        break;
      case 'gmroll':
        targets = [...(authorIsGm ? [] : speakerThread), { kind: 'gm' }];
        break;
      case 'blindroll':
        targets = [{ kind: 'gm' }];
        break;
      case 'selfroll':
        targets = authorIsGm ? [{ kind: 'gm' }] : [];
        break;
    }
  } else if (onlySelf) {
    targets = authorIsGm ? [{ kind: 'gm' }] : [];
  } else if (message.whisper.length > 0) {
    targets = [
      ...threadOf(message.authorId),
      ...message.whisper.flatMap((id) => threadOf(id)),
      { kind: 'gm' },
    ];
  } else {
    targets = [{ kind: 'table' }];
  }
  return dedupe(targets);
}

function dedupe(targets: ChatTarget[]): ChatTarget[] {
  const seen = new Set<string>();
  return targets.filter((t) => {
    const key = t.kind === 'thread' ? `thread:${t.actorId}` : t.kind;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
