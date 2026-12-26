import type { APIEmbed, APIActionRowComponent, APIComponentInActionRow } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { foundrySheetMessage } from './foundry-sheet.render.js';

const TABS = [
  { id: 'stats', label: 'Atributos' },
  { id: 'disciplines', label: 'Disciplinas' },
];

function json(message: ReturnType<typeof foundrySheetMessage>) {
  const embed = (message.embeds?.[0] as { toJSON: () => APIEmbed }).toJSON();
  const components = (message.components ?? []).flatMap(
    (c) =>
      (c as { toJSON: () => APIActionRowComponent<APIComponentInActionRow> }).toJSON().components,
  );
  return { embed, components: components as { custom_id?: string; style?: number }[] };
}

describe('foundrySheetMessage', () => {
  it('anexa o print, troca o anterior e oferece as abas e o Atualizar', () => {
    const message = foundrySheetMessage(
      { actorName: 'Lúcia', png: Buffer.from('png'), tabs: TABS, tab: TABS[1] },
      { tableId: 3, actorId: 'lucia' },
    );
    const { embed, components } = json(message);

    expect(embed.title).toBe('Ficha de Lúcia no Foundry');
    expect(embed.image?.url).toBe('attachment://ficha.png');
    expect(embed.description).toMatch(/^Aba Disciplinas, desenhada pelo Foundry/);
    expect(message.attachments).toEqual([]);
    expect(message.files).toHaveLength(1);
    expect(components.map((c) => c.custom_id)).toEqual([
      'fsheet/tab/3/lucia/stats',
      'fsheet/tab/3/lucia/disciplines',
      'fsheet/refresh/3/lucia/disciplines',
    ]);
    // a aba atual fica destacada
    expect(components.map((c) => c.style)).toEqual([2, 1, 2]);
  });

  it('sem abas, mostra só o Atualizar', () => {
    const { components } = json(
      foundrySheetMessage(
        { actorName: 'Helena', png: Buffer.from('png'), tabs: [] },
        { tableId: 3, actorId: 'helena' },
      ),
    );

    expect(components.map((c) => c.custom_id)).toEqual(['fsheet/refresh/3/helena/-']);
  });
});
