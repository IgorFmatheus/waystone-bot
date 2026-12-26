import { describe, expect, it } from 'vitest';
import type { ChatMessageData, FoundryUser } from '../../foundry/foundry-client.js';
import { chatTargets } from './chat-routing.js';

const USERS: FoundryUser[] = [
  { id: 'gm', name: 'Mestre', isGM: true },
  { id: 'ana', name: 'Ana', isGM: false, characterId: 'helena' },
  { id: 'bruno', name: 'Bruno', isGM: false, characterId: 'doran' },
  { id: 'carla', name: 'Carla', isGM: false },
];

const ROLL = { formula: '1d20', total: 12, dice: [] };

function message(overrides: Partial<ChatMessageData>): ChatMessageData {
  return {
    id: 'm1',
    authorId: 'ana',
    speakerActorId: 'helena',
    mode: 'publicroll',
    whisper: [],
    content: '',
    rolls: [],
    fromBot: false,
    ...overrides,
  };
}

const targets = (overrides: Partial<ChatMessageData>) => chatTargets(message(overrides), USERS);

describe('chatTargets', () => {
  it('não devolve as mensagens do próprio bot', () => {
    expect(targets({ rolls: [ROLL], fromBot: true })).toEqual([]);
  });

  it('manda as rolagens conforme o modo', () => {
    expect(targets({ rolls: [ROLL] })).toEqual([{ kind: 'table' }]);
    expect(targets({ rolls: [ROLL], mode: 'gmroll', whisper: ['gm'] })).toEqual([
      { kind: 'thread', actorId: 'helena' },
      { kind: 'gm' },
    ]);
    expect(targets({ rolls: [ROLL], mode: 'blindroll', whisper: ['gm'] })).toEqual([
      { kind: 'gm' },
    ]);
  });

  it('não leva ao Discord a rolagem própria de um jogador, mas leva a do mestre', () => {
    expect(targets({ rolls: [ROLL], mode: 'selfroll', whisper: ['ana'] })).toEqual([]);
    expect(
      targets({
        rolls: [ROLL],
        mode: 'selfroll',
        authorId: 'gm',
        speakerActorId: 'goblin',
        whisper: ['gm'],
      }),
    ).toEqual([{ kind: 'gm' }]);
  });

  it('manda a rolagem privada de um NPC do mestre só para #mestre', () => {
    expect(
      targets({ rolls: [ROLL], mode: 'gmroll', authorId: 'gm', speakerActorId: 'goblin' }),
    ).toEqual([{ kind: 'gm' }]);
  });

  it('manda o sussurro aos tópicos de quem escreveu e de quem recebeu, e a #mestre', () => {
    expect(
      targets({
        authorId: 'gm',
        speakerActorId: undefined,
        mode: 'gmroll',
        whisper: ['ana', 'carla'],
      }),
    ).toEqual([{ kind: 'thread', actorId: 'helena' }, { kind: 'gm' }]);
    expect(targets({ mode: 'gmroll', whisper: ['gm', 'bruno'] })).toEqual([
      { kind: 'thread', actorId: 'helena' },
      { kind: 'thread', actorId: 'doran' },
      { kind: 'gm' },
    ]);
  });

  it('não publica a nota que um jogador mandou só para si', () => {
    expect(targets({ mode: 'selfroll', whisper: ['ana'] })).toEqual([]);
  });

  it('manda narração e cartões públicos para #mesa', () => {
    expect(targets({ authorId: 'gm', content: '<p>A porta range.</p>' })).toEqual([
      { kind: 'table' },
    ]);
  });
});
