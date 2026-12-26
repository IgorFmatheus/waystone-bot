import { describe, expect, it } from 'vitest';
import { FakeFoundryClient } from '../../foundry/fake/fake-foundry-client.js';
import type { ChatMessageData } from '../../foundry/foundry-client.js';
import { GenericAdapter } from './generic-adapter.js';

const adapter = new GenericAdapter(new FakeFoundryClient(), 'qualquer');

function message(overrides: Partial<ChatMessageData>): ChatMessageData {
  return {
    id: 'm',
    mode: 'publicroll',
    whisper: [],
    content: '',
    rolls: [],
    fromBot: false,
    ...overrides,
  };
}

describe('GenericAdapter.describeChatMessage', () => {
  it('usa o título do cartão e o texto sem HTML', () => {
    expect(
      adapter.describeChatMessage(
        message({
          speakerAlias: 'Helena',
          content: '<div class="card"><h3>Poção de cura</h3><p>Recupera 2d4 + 2.</p></div>',
        }),
      ),
    ).toEqual({ author: 'Helena', title: 'Poção de cura', text: 'Recupera 2d4 + 2.', rolls: [] });
  });

  it('prefere o flavor como título e esconde o total repetido das rolagens', () => {
    const roll = { formula: '1d20 + 5', total: 17, dice: [] };

    expect(
      adapter.describeChatMessage(
        message({ speakerAlias: 'Goblin', flavor: '<b>Ataque</b>', content: '17', rolls: [roll] }),
      ),
    ).toEqual({ author: 'Goblin', title: 'Ataque', rolls: [roll] });
  });

  it('mostra o cartão de item dos flags quando o conteúdo vem vazio, como no wod5e', () => {
    expect(
      adapter.describeChatMessage(
        message({
          authorName: 'Minex',
          itemCard: {
            name: 'Touch of Oblivion',
            description:
              '<p>Ao <strong>tocar</strong> a vítima, a carne apodrece.</p><p>Custo: 1 Teste.</p>',
          },
        }),
      ),
    ).toEqual({
      author: 'Minex',
      title: 'Touch of Oblivion',
      text: 'Ao **tocar** a vítima, a carne apodrece.\nCusto: 1 Teste.',
      rolls: [],
    });
  });

  it('usa Foundry como autor quando a mensagem não tem um', () => {
    expect(adapter.describeChatMessage(message({ content: 'Oi' }))).toMatchObject({
      author: 'Foundry',
      text: 'Oi',
    });
  });
});
