import type { APIEmbed } from 'discord.js';
import { describe, expect, it } from 'vitest';
import type { HistoryRow } from '../../persistence/schema.js';
import { historyLines, historyMessage } from './history.render.js';

const AT = new Date('2026-12-25T20:00:00Z');
const T = Math.floor(AT.getTime() / 1000);

let id = 0;
function row(text: string, overrides: Partial<HistoryRow> = {}): HistoryRow {
  return {
    id: ++id,
    tableId: 1,
    actorId: 'helena',
    kind: 'action',
    text,
    visibility: 'all',
    combatId: null,
    combatLabel: null,
    round: null,
    createdAt: AT,
    ...overrides,
  };
}

interface Plain {
  custom_id?: string;
  disabled?: boolean;
}

describe('historyLines', () => {
  it('põe em ordem de acontecimento, com um título por combate e rodada', () => {
    const combat = { combatId: 'c1', combatLabel: 'Combate na taverna' };
    // a consulta devolve das mais novas para as mais antigas
    const rows = [
      row('HP 12 → 5 (−7)', { ...combat, round: 2 }),
      row('Ataque: 1d20 + 5 = 17', { ...combat, round: 2 }),
      row('Entrou em Combate na taverna', { ...combat, round: 1 }),
      row('Recebeu Poção'),
    ];

    expect(historyLines(rows)).toEqual([
      `**<t:${String(T)}:D>**`,
      `<t:${String(T)}:t> Recebeu Poção`,
      '',
      '**Combate na taverna · rodada 1**',
      `<t:${String(T)}:t> Entrou em Combate na taverna`,
      '',
      '**Combate na taverna · rodada 2**',
      `<t:${String(T)}:t> Ataque: 1d20 + 5 = 17`,
      `<t:${String(T)}:t> HP 12 → 5 (−7)`,
    ]);
  });
});

describe('historyMessage', () => {
  function render(page: number, total: number, filter: 'combat' | 'all' = 'all') {
    const message = historyMessage({ tableId: 3, actorId: 'helena' }, filter, {
      actorName: 'Helena',
      rows: total > 0 ? [row('Recebeu Poção')] : [],
      total,
      page,
      pageSize: 12,
    });
    const embed = (message.embeds?.[0] as { toJSON: () => APIEmbed }).toJSON();
    const buttons = (message.components ?? []).flatMap(
      (r) => (r as { toJSON: () => { components: Plain[] } }).toJSON().components,
    );
    return { embed, buttons };
  }

  it('pagina das mais novas para as mais antigas', () => {
    const { embed, buttons } = render(0, 30);

    expect(embed.footer?.text).toBe('Página 1 de 3');
    expect(buttons).toEqual([
      expect.objectContaining({ custom_id: 'hist/3/helena/combat/0', disabled: false }),
      expect.objectContaining({ custom_id: 'hist/3/helena/all/0', disabled: true }),
      expect.objectContaining({ custom_id: 'hist/3/helena/all/1', disabled: false }),
      expect.objectContaining({ custom_id: 'hist/3/helena/all/0/novos', disabled: true }),
    ]);
    expect(render(2, 30).buttons[2]).toMatchObject({ disabled: true });
  });

  it('explica quando não há nada', () => {
    expect(render(0, 0, 'combat').embed.description).toBe('Nenhum combate registrado ainda.');
    expect(render(0, 0).embed.description).toBe('Nada registrado ainda.');
  });
});
