import type { APIEmbed, APIActionRowComponent, APIComponentInActionRow } from 'discord.js';
import { describe, expect, it } from 'vitest';
import type { PanelData } from '../../application/characters/character.service.js';
import type { TableRow } from '../../persistence/schema.js';
import type { SheetView } from '../../systems/core/system-adapter.js';
import { bar, boxes, panelMessage, resourceLines, sheetMessage } from './panel.render.js';

const SHEET: SheetView = {
  actorId: 'helena',
  name: 'Helena',
  img: 'icons/helena.webp',
  resources: [
    { key: 'attributes.hp', label: 'HP', value: 7, max: 10 },
    { key: 'xp', label: 'XP', value: 120 },
  ],
  sections: [
    { label: 'Weapon', rows: [{ label: 'Espada longa', value: '' }] },
    { label: 'Consumable', rows: [{ label: 'Poção de cura', value: '2' }] },
  ],
};

function panel(overrides: Partial<PanelData> = {}): PanelData {
  return {
    table: { id: 3 } as TableRow,
    sheet: SHEET,
    online: true,
    capabilities: ['sheet', 'formulaRoll', 'resources', 'items'],
    ...overrides,
  };
}

function json(message: ReturnType<typeof panelMessage>) {
  const embed = (message.embeds?.[0] as { toJSON: () => APIEmbed }).toJSON();
  const rows = (message.components ?? []).map((c) =>
    (c as { toJSON: () => APIActionRowComponent<APIComponentInActionRow> }).toJSON(),
  );
  return { embed, components: rows.flatMap((r) => r.components) };
}

describe('bar', () => {
  it('preenche proporcionalmente em 10 partes', () => {
    expect(bar(7, 10)).toBe('▰▰▰▰▰▰▰▱▱▱');
    expect(bar(0, 10)).toBe('▱▱▱▱▱▱▱▱▱▱');
    expect(bar(15, 10)).toBe('▰▰▰▰▰▰▰▰▰▰');
    expect(bar(3, 0)).toBe('▱▱▱▱▱▱▱▱▱▱');
  });
});

describe('panelMessage', () => {
  it('mostra o mundo, os recursos com barra e a última rolagem', () => {
    const { embed } = json(panelMessage(panel({ lastRoll: { formula: '1d20 + 3', total: 17 } })));

    expect(embed.title).toBe('Helena');
    expect(embed.description).toContain('Mundo online');
    expect(embed.description).toContain('**HP** 7 / 10\n▰▰▰▰▰▰▰▱▱▱');
    expect(embed.description).toContain('**XP** 120');
    expect(embed.footer?.text).toBe('Última rolagem: 17 em 1d20 + 3');
  });

  it('não usa caminhos internos do Foundry como imagem', () => {
    expect(json(panelMessage(panel())).embed.thumbnail).toBeUndefined();
    const withUrl = panel({ sheet: { ...SHEET, img: 'https://exemplo.com/h.png' } });
    expect(json(panelMessage(withUrl)).embed.thumbnail?.url).toBe('https://exemplo.com/h.png');
  });

  it('leva a mesa e o personagem nos botões', () => {
    const ids = (p: PanelData) =>
      json(panelMessage(p)).components.map((c) => ('custom_id' in c ? c.custom_id : ''));

    expect(ids(panel())).toEqual([
      'panel/roll/3/helena',
      'panel/resources/3/helena',
      'panel/sheet/3/helena',
      'panel/items/3/helena',
      'panel/history/3/helena',
    ]);
    expect(ids(panel({ capabilities: ['sheet'] }))).toEqual([
      'panel/sheet/3/helena',
      'panel/history/3/helena',
    ]);
  });

  it('oferece repetir a última rolagem', () => {
    const { components } = json(
      panelMessage(panel({ lastRoll: { formula: '1d20 + 3', total: 17 } })),
    );

    expect(components[1]).toMatchObject({
      custom_id: 'panel/repeat/3/helena',
      label: 'Repetir 1d20 + 3',
    });
  });

  it('com o mundo fechado, mostra a idade da cópia e desliga rolar e recursos', () => {
    const savedAt = new Date('2026-12-25T20:00:00Z');
    const { embed, components } = json(
      panelMessage(
        panel({
          online: false,
          sheet: { ...SHEET, savedAt },
          lastRoll: { formula: '1d20', total: 4 },
        }),
      ),
    );
    const disabled = components
      .filter((c) => 'disabled' in c && c.disabled)
      .map((c) => ('custom_id' in c ? c.custom_id : ''));

    expect(embed.description).toContain('Mundo offline: dados da ficha salva <t:1798228800:R>');
    expect(disabled).toEqual([
      'panel/roll/3/helena',
      'panel/repeat/3/helena',
      'panel/resources/3/helena',
    ]);
  });
});

describe('sheetMessage', () => {
  it('abre a aba pedida e marca a escolhida no seletor', () => {
    const { embed, components } = json(sheetMessage(SHEET, 3, 2));
    const select = components[0] as {
      custom_id: string;
      options: { label: string; default?: boolean }[];
    };

    expect(embed.description).toBe('**Poção de cura** 2');
    expect(select.custom_id).toBe('sheet/section/3/helena');
    expect(select.options.map((o) => o.label)).toEqual(['Recursos', 'Weapon', 'Consumable']);
    expect(select.options.find((o) => o.default)?.label).toBe('Consumable');
  });

  it('avisa na ficha quando ela é a cópia salva', () => {
    const savedAt = new Date('2026-12-25T20:00:00Z');

    expect(json(sheetMessage({ ...SHEET, savedAt }, 3, 0)).embed.description).toMatch(
      /^Mundo offline: dados da ficha salva <t:1798228800:R>\n\n\*\*HP\*\*/,
    );
  });

  it('cai na aba de recursos com um índice inválido', () => {
    expect(json(sheetMessage(SHEET, 3, -4)).embed.description).toContain('**HP** 7 / 10');
    expect(json(sheetMessage({ ...SHEET, sections: [] }, 3, 9)).embed.description).toContain('HP');
  });

  it('oferece as rolagens da aba aberta, só com o mundo aberto', () => {
    const sheet: SheetView = {
      ...SHEET,
      sections: [
        {
          label: 'Atributos',
          rows: [
            { label: 'Força', value: '14 (+2)', rollId: 'teste-str' },
            { label: 'Nível', value: '3' },
          ],
        },
      ],
    };

    expect(json(sheetMessage(sheet, 3, 1)).components[1]).toMatchObject({
      custom_id: 'roll/sheet/3/helena',
      options: [{ label: 'Força', value: 'teste-str', description: '14 (+2)' }],
    });
    expect(json(sheetMessage({ ...sheet, savedAt: new Date() }, 3, 1)).components).toHaveLength(1);
    expect(json(sheetMessage(sheet, 3, 0)).components).toHaveLength(1);
  });
});

describe('resourceLines', () => {
  it('mostra o complemento depois da barra, como o dano de Vampiro', () => {
    expect(
      resourceLines([
        {
          key: 'health',
          label: 'Vitalidade',
          value: 4,
          max: 5,
          detail: '1 superficial, 0 agravado',
        },
      ]),
    ).toEqual(['**Vitalidade** 4 / 5\n▰▰▰▰▰▰▰▰▱▱ 1 superficial, 0 agravado']);
  });
});

describe('painel de sistemas com parada e ações', () => {
  it('mostra Rolar e Ações para Vampiro', () => {
    const message = panelMessage(
      panel({ capabilities: ['sheet', 'dicePool', 'resources', 'actions'] }),
    );
    const ids = json(message).components.map((c) => (c as { custom_id?: string }).custom_id);

    expect(ids).toEqual([
      'panel/roll/3/helena',
      'panel/actions/3/helena',
      'panel/resources/3/helena',
      'panel/sheet/3/helena',
      'panel/history/3/helena',
    ]);
  });
});

describe('ficha no formato do sistema', () => {
  it('desenha caixinhas: marcadas, vazias e meio marcadas', () => {
    expect(boxes(5, { lead: 2 })).toBe('■■□□□');
    expect(boxes(5, { half: 1, tail: 1 })).toBe('□□□◪■');
    expect(boxes(10, { lead: 7, half: 1 })).toBe('■■■■■■■□□◪');
    expect(boxes(3, { lead: 5, half: 2 })).toBe('■■■');
  });

  it('mostra a linha do clã, as colunas e o Ver no Foundry', () => {
    const vampire: SheetView = {
      ...SHEET,
      subtitle: 'Vampiro · Toreador',
      resources: [{ key: 'hunger', label: 'Fome', value: 2, max: 5, track: { lead: 2 } }],
      overview: [
        { label: 'Atributos físicos', text: 'Força ●●○○○', inline: true },
        { label: 'Disciplinas', text: 'Presença ●●●○○' },
      ],
    };
    const { embed, components } = json(
      panelMessage(
        panel({ sheet: vampire, capabilities: ['sheet', 'dicePool', 'resources', 'sheetImage'] }),
      ),
    );

    expect(embed.description).toBe('Vampiro · Toreador\nMundo online\n\n**Fome** 2 / 5\n■■□□□');
    expect(embed.fields).toEqual([
      { name: 'Atributos físicos', value: 'Força ●●○○○', inline: true },
      { name: 'Disciplinas', value: 'Presença ●●●○○', inline: false },
    ]);
    expect(components.at(-1)).toMatchObject({
      custom_id: 'panel/foundry/3/helena',
      label: 'Ver no Foundry',
      disabled: false,
    });
  });
});
