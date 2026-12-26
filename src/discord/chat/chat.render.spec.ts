import { describe, expect, it } from 'vitest';
import { chatCard } from './chat.render.js';

describe('chatCard', () => {
  it('mostra uma rolagem de V5 do Foundry com os sucessos em destaque e os dados desenhados', () => {
    const card = chatCard(
      {
        author: 'Lúcia',
        title: 'Força + Briga',
        rolls: [],
        summary: '2 sucessos · falha bestial',
        v5: { basic: [7, 2], hunger: [8, 1], difficulty: 3, kind: 'pool', rerollable: false },
      },
      'gmroll',
    );
    const embed = card.embeds[0]?.toJSON();

    expect(embed?.author?.name).toBe('Lúcia');
    expect(embed?.description).toBe('# 2 sucessos\n**Dificuldade 3: falha por 1 · falha bestial**');
    expect(embed?.image?.url).toBe('attachment://dados.png');
    expect(embed?.footer?.text).toBe('Privada');
    expect(card.files).toHaveLength(1);
  });

  it('mantém o cartão em texto para as outras rolagens', () => {
    const card = chatCard(
      {
        author: 'Helena',
        rolls: [{ formula: '1d20 + 3', total: 17, dice: [] }],
      },
      'publicroll',
    );

    expect(card.files).toBeUndefined();
    expect(card.embeds[0]?.toJSON().description).toBe('**1d20 + 3** = **17**');
  });
});
