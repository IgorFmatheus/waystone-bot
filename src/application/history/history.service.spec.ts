import { beforeEach, describe, expect, it } from 'vitest';
import type { ChatMessageData } from '../../foundry/foundry-client.js';
import { tableWithAna } from '../testing.js';
import { resourceChanges, resourceLine } from './history.service.js';

const INSTANCE = 'vampire';

function chat(overrides: Partial<ChatMessageData>): ChatMessageData {
  return {
    id: 'm1',
    authorId: 'user-ana',
    speakerActorId: 'helena',
    speakerAlias: 'Helena',
    mode: 'publicroll',
    whisper: [],
    content: '15',
    rolls: [{ formula: '1d20 + 3', total: 15, dice: [] }],
    fromBot: false,
    ...overrides,
  };
}

describe('resourceChanges', () => {
  it('descreve só os recursos que mudaram', () => {
    const before = {
      actorId: 'h',
      name: 'H',
      sections: [],
      resources: [
        { key: 'hp', label: 'HP', value: 12, max: 20 },
        { key: 'mp', label: 'Mana', value: 3 },
      ],
    };
    const after = {
      ...before,
      resources: [
        { key: 'hp', label: 'HP', value: 5, max: 20 },
        { key: 'mp', label: 'Mana', value: 3 },
      ],
    };

    expect(resourceChanges(before, after)).toEqual(['HP 12 → 5 (−7)']);
    expect(resourceChanges(undefined, after)).toEqual([]);
    expect(resourceLine('HP', 5, 9)).toBe('HP 5 → 9 (+4)');
  });
});

describe('HistoryService', () => {
  let setup: ReturnType<typeof tableWithAna>;

  const helena = () => {
    const actor = setup.world.actors.find((a) => a.id === 'helena');
    if (!actor) throw new Error('Helena sumiu do mundo simulado');
    return actor;
  };

  const entries = (visibility: ('all' | 'owner' | 'gm')[] = ['all', 'owner', 'gm']) =>
    setup.historyRows
      .list({ tableId: setup.table.id, actorId: 'helena', visibility, limit: 50, offset: 0 })
      .rows.map((r) => r.text)
      .reverse();

  beforeEach(async () => {
    setup = tableWithAna();
    // o bot já leu a ficha da Helena, então a conhece
    await setup.characters.sheet(setup.table, 'helena');
  });

  it('registra recursos alterados no Foundry e avisa o dono', async () => {
    helena().system = {
      attributes: { hp: { value: 2, max: 10 }, mana: { value: 3, max: 5 } },
    };

    const notices = await setup.history.handle(INSTANCE, {
      type: 'actorUpdated',
      actorId: 'helena',
      userId: 'gamemaster',
    });

    expect(entries()).toEqual(['HP 7 → 2 (−5), por Mestre']);
    expect(notices.map((n) => n.text)).toEqual(['HP 7 → 2 (−5), por Mestre']);
  });

  it('não avisa o dono do que ele mesmo mudou, nem repete o que o bot mudou', async () => {
    helena().system = {
      attributes: { hp: { value: 6, max: 10 }, mana: { value: 3, max: 5 } },
    };
    await expect(
      setup.history.handle(INSTANCE, {
        type: 'actorUpdated',
        actorId: 'helena',
        userId: 'user-ana',
      }),
    ).resolves.toEqual([]);

    helena().system = {
      attributes: { hp: { value: 4, max: 10 }, mana: { value: 3, max: 5 } },
    };
    await setup.history.handle(INSTANCE, {
      type: 'actorUpdated',
      actorId: 'helena',
      userId: 'waystone-bot',
    });

    expect(entries()).toEqual(['HP 7 → 6 (−1), por Ana']);
  });

  it('registra efeitos, itens e o combate, agrupados pela rodada', async () => {
    const combat = {
      type: 'combat' as const,
      combatId: 'c1',
      label: 'Combate em Taverna',
      actorIds: ['helena', 'goblin'],
    };

    await setup.history.handle(INSTANCE, {
      ...combat,
      action: 'started',
      round: 1,
      actorId: 'goblin',
    });
    const turn = await setup.history.handle(INSTANCE, {
      ...combat,
      action: 'turn',
      round: 2,
      actorId: 'helena',
    });
    const effect = await setup.history.handle(INSTANCE, {
      type: 'actorEffect',
      actorId: 'helena',
      name: 'Envenenado',
      action: 'added',
    });
    await setup.history.handle(INSTANCE, {
      type: 'actorItem',
      actorId: 'helena',
      name: 'Poção',
      action: 'added',
    });
    await setup.history.handle(INSTANCE, { ...combat, action: 'ended', round: 2 });
    await setup.history.handle(INSTANCE, {
      type: 'actorItem',
      actorId: 'goblin',
      name: 'Adaga',
      action: 'removed',
    });

    expect(entries()).toEqual([
      'Entrou em Combate em Taverna',
      'Início do turno de Helena, rodada 2',
      'Efeito Envenenado aplicado',
      'Recebeu Poção',
      'Fim de Combate em Taverna',
    ]);
    expect(turn.map((n) => n.text)).toEqual(['Início do turno de Helena, rodada 2']);
    expect(effect).toHaveLength(1);
    const rows = setup.historyRows.list({
      tableId: setup.table.id,
      actorId: 'helena',
      visibility: ['all'],
      combatId: 'c1',
      limit: 10,
      offset: 0,
    }).rows;
    expect(rows.map((r) => r.round)).toEqual([2, 2, 2, 2, 1]);
  });

  it('registra as ações do chat conforme o modo de rolagem', async () => {
    await setup.history.handle(INSTANCE, {
      type: 'chatMessage',
      message: chat({ flavor: 'Ataque' }),
    });
    await setup.history.handle(INSTANCE, {
      type: 'chatMessage',
      message: chat({ id: 'm2', mode: 'selfroll', whisper: ['user-ana'] }),
    });
    await setup.history.handle(INSTANCE, {
      type: 'chatMessage',
      message: chat({ id: 'm3', mode: 'blindroll', whisper: ['gamemaster'] }),
    });

    expect(entries(['all'])).toEqual(['Ataque: 1d20 + 3 = 15']);
    expect(entries(['all', 'owner'])).toEqual(['Ataque: 1d20 + 3 = 15', 'Rolagem: 1d20 + 3 = 15']);
    expect(entries(['all', 'gm'])).toEqual(['Ataque: 1d20 + 3 = 15']);
  });

  it('registra o que mudou enquanto o bot estava fora', async () => {
    helena().system = {
      attributes: { hp: { value: 10, max: 10 }, mana: { value: 3, max: 5 } },
    };

    await setup.history.handle(INSTANCE, { type: 'status', status: { online: true } });

    expect(entries()).toEqual(['HP 7 → 10 (+3), enquanto o bot estava fora']);
  });

  it('ignora personagens que o bot não conhece e mundos fechados', async () => {
    await setup.history.handle(INSTANCE, {
      type: 'actorEffect',
      actorId: 'doran',
      name: 'X',
      action: 'added',
    });
    setup.client.setOnline(false);
    await setup.history.handle(INSTANCE, {
      type: 'actorEffect',
      actorId: 'helena',
      name: 'X',
      action: 'added',
    });

    expect(entries()).toEqual([]);
  });

  it('apaga o que passou de 90 dias', () => {
    setup.history.record(setup.table, 'helena', 'item', 'Recebeu algo');
    const later = new Date(Date.now() + 91 * 24 * 60 * 60 * 1000);

    expect(setup.history.purge(later)).toBe(1);
  });
});
