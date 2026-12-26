import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  closeSheetInPage,
  installHooks,
  openSheetInPage,
  isHealthy,
  readActor,
  readStatus,
  readTrackedAttributes,
  readUsers,
  rollInPage,
  updateActorInPage,
  wod5eRollInPage,
  type FoundryWindow,
  type PageEvent,
} from './page-scripts.js';

const KEYS = [
  'game',
  'Roll',
  'ChatMessage',
  'TokenDocument',
  'Hooks',
  'WOD5E',
  '__waystoneEmit',
  '__waystoneHooks',
];

/** Pedaço do Foundry v13 que os scripts usam, em memória. */
function foundry() {
  const hooks = new Map<string, ((...args: unknown[]) => void)[]>();
  const users = [
    { id: 'gm', name: 'Mestre', isGM: true, character: null },
    { id: 'u-ana', name: 'Ana', isGM: false, character: { id: 'helena' } },
    { id: 'u-bruno', name: 'Bruno', isGM: false },
  ];
  const system: Record<string, unknown> = {
    attributes: { hp: { value: 7, max: 10 } },
    tags: new Set(['elfa']),
    _cache: 'interno',
    fn: () => 1,
  };
  system.self = system;
  const helena = {
    id: 'helena',
    name: 'Helena',
    type: 'character',
    img: 'icons/helena.webp',
    ownership: { default: 0, 'u-ana': 3, 'u-bruno': 2 } as Record<string, number>,
    system,
    items: { contents: [{ id: 'i1', name: 'Espada', type: 'weapon', img: null }] },
    update: vi.fn(() => Promise.resolve()),
    getRollData: () => ({ str: 3 }),
  };
  const toMessage = vi.fn(() => Promise.resolve({ id: 'msg-1' }));
  const window: FoundryWindow = {
    game: {
      ready: true,
      version: '13.351',
      world: { id: 'cronicas', title: 'Crônicas do Norte' },
      system: { id: 'dnd5e', version: '5.1.0' },
      socket: { connected: true, on: (event, fn) => hooks.set(`socket:${event}`, [fn]) },
      actors: {
        get: (id: string) => (id === 'helena' ? helena : undefined),
        contents: [
          helena,
          {
            id: 'grupo',
            type: 'group',
            ownership: { 'u-bruno': 3 } as Record<string, number>,
          } as unknown as typeof helena,
        ],
      },
      users: { contents: users },
    },
    Roll: class {
      formula: string;
      total = 17;
      dice = [
        {
          expression: '2d20kh',
          results: [
            { result: 14, active: true },
            { result: 5, active: false, discarded: true },
          ],
        },
      ];
      constructor(formula: string) {
        this.formula = formula;
      }
      evaluate() {
        return Promise.resolve(this);
      }
      toMessage = toMessage;
    },
    ChatMessage: { getSpeaker: () => ({ actor: 'helena' }) },
    TokenDocument: {
      implementation: {
        getTrackedAttributes: () => ({
          bar: [['attributes', 'hp']],
          value: [['attributes', 'ac']],
        }),
      },
    },
    Hooks: {
      on: (name, fn) => {
        hooks.set(name, [...(hooks.get(name) ?? []), fn as (...args: unknown[]) => void]);
        return (hooks.get(name) ?? []).length;
      },
      off: (name, id) => {
        const list = [...(hooks.get(name) ?? [])];
        list.splice(id - 1, 1, () => undefined);
        hooks.set(name, list);
      },
    },
  };
  const fire = (name: string, ...args: unknown[]) => {
    for (const fn of hooks.get(name) ?? []) fn(...args);
  };
  return { window, helena, toMessage, fire };
}

describe('scripts da página do Foundry', () => {
  let world: ReturnType<typeof foundry>;

  beforeEach(() => {
    world = foundry();
    Object.assign(globalThis, world.window);
  });

  afterEach(() => {
    for (const key of KEYS) Reflect.deleteProperty(globalThis, key);
  });

  it('abre a ficha na aba pedida, no canto, e fecha depois do print', async () => {
    const image = { complete: false };
    const element = { id: 'VampireActorSheet-lucia', querySelectorAll: () => [image] };
    const sheet = {
      id: 'VampireActorSheet-lucia',
      rendered: false,
      element: null as typeof element | null,
      render: vi.fn(() => {
        sheet.rendered = true;
        sheet.element = element;
        setTimeout(() => (image.complete = true), 60);
      }),
      tabs: { session: {}, stats: {}, disciplines: {} },
      tabGroups: { primary: 'session' } as Record<string, string>,
      changeTab: vi.fn((tab: string) => (sheet.tabGroups.primary = tab)),
      setPosition: vi.fn(),
      close: vi.fn(() => Promise.resolve()),
    };
    Object.assign(world.helena, { sheet });

    await expect(openSheetInPage({ actorId: 'helena', tab: 'disciplines' })).resolves.toEqual({
      elementId: 'VampireActorSheet-lucia',
      tabs: ['session', 'stats', 'disciplines'],
      active: 'disciplines',
    });
    expect(sheet.changeTab).toHaveBeenCalledWith('disciplines', 'primary', { force: true });
    expect(sheet.setPosition).toHaveBeenCalledWith({ left: 0, top: 0 });
    expect(image.complete).toBe(true);

    // aba que esta ficha não tem: abre como sempre, sem erro
    sheet.changeTab.mockClear();
    await expect(openSheetInPage({ actorId: 'helena', tab: 'advancement' })).resolves.toMatchObject(
      { active: 'disciplines' },
    );
    expect(sheet.changeTab).not.toHaveBeenCalled();

    await closeSheetInPage('helena');
    expect(sheet.close).toHaveBeenCalledWith({ animate: false });
    await expect(openSheetInPage({ actorId: 'ninguem' })).resolves.toEqual({ notFound: true });
  });

  it('lê o mundo e a saúde da sessão', () => {
    expect(readStatus()).toEqual({
      online: true,
      worldId: 'cronicas',
      worldTitle: 'Crônicas do Norte',
      systemId: 'dnd5e',
      foundryVersion: '13.351',
      systemVersion: '5.1.0',
    });
    expect(isHealthy()).toBe(true);

    Reflect.set(world.window.game?.socket ?? {}, 'connected', false);
    expect(isHealthy()).toBe(false);
  });

  it('lê usuários com o personagem selecionado e as fichas de que são donos', () => {
    // Bruno só tem permissão de observador na Helena, e fichas de grupo não contam
    expect(readUsers()).toEqual([
      { id: 'gm', name: 'Mestre', isGM: true },
      {
        id: 'u-ana',
        name: 'Ana',
        isGM: false,
        characterId: 'helena',
        ownedActorIds: ['helena'],
      },
      { id: 'u-bruno', name: 'Bruno', isGM: false },
    ]);
  });

  it('copia a ficha sem ciclos, funções nem campos internos, e só donos de verdade', () => {
    expect(readActor('helena')).toEqual({
      id: 'helena',
      name: 'Helena',
      type: 'character',
      img: 'icons/helena.webp',
      ownerUserIds: ['u-ana'],
      system: { attributes: { hp: { value: 7, max: 10 } }, tags: ['elfa'] },
      items: [{ id: 'i1', name: 'Espada', type: 'weapon', system: {} }],
    });
    expect(readActor('nada')).toEqual({ notFound: true });
  });

  it('copia o item mesmo quando a ficha já aponta para ele, como os poderes do wod5e', () => {
    const power = { discipline: 'oblivion', level: 1 };
    const helena = world.helena as unknown as {
      system: Record<string, unknown>;
      items: { contents: Record<string, unknown>[] };
    };
    helena.system = { disciplines: { oblivion: { value: 4, powers: [{ system: power }] } } };
    helena.items.contents = [{ id: 'p1', name: 'Touch of Oblivion', type: 'power', system: power }];

    expect(readActor('helena')).toMatchObject({
      system: { disciplines: { oblivion: { powers: [{ system: power }] } } },
      items: [{ id: 'p1', type: 'power', system: power }],
    });
  });

  it('considera dono todo jogador quando o padrão é Proprietário', () => {
    world.helena.ownership = { default: 3 };

    expect(readActor('helena')).toMatchObject({ ownerUserIds: ['u-ana', 'u-bruno'] });
  });

  it('lê os recursos em barra do tipo de ator', () => {
    expect(readTrackedAttributes('character')).toEqual(['attributes.hp']);
  });

  it('rola pelo Foundry com a marca do bot e o modo pedido', async () => {
    const result = await rollInPage({
      actorId: 'helena',
      formula: '2d20kh + 3',
      mode: 'gmroll',
      flavor: 'Ataque',
    });

    expect(result).toEqual({
      formula: '2d20kh + 3',
      total: 17,
      dice: [
        {
          notation: '2d20kh',
          results: [
            { value: 14, kept: true },
            { value: 5, kept: false },
          ],
        },
      ],
      chatMessageId: 'msg-1',
    });
    expect(world.toMessage).toHaveBeenCalledWith(
      { speaker: { actor: 'helena' }, flavor: 'Ataque', flags: { waystone: { bot: true } } },
      { rollMode: 'gmroll' },
    );
  });

  it('rola pela API do wod5e e marca a mensagem como do bot', async () => {
    const roll = {
      formula: '3dvcs>5 + 2dgcs>5',
      total: 4,
      options: { difficulty: 3 },
      dice: [
        { expression: '3dvcs>5', results: [{ result: 10 }, { result: 10 }, { result: 2 }] },
        { expression: '2dgcs>5', results: [{ result: 1 }, { result: 6 }] },
      ],
    };
    const api = {
      Roll: vi.fn((options: Record<string, unknown>) => {
        const message: Record<string, unknown> = {
          id: 'msg-9',
          speaker: { actor: 'helena' },
          rolls: [roll],
          flags: {},
          updateSource: (changes: Record<string, unknown>) => {
            if (changes['flags.waystone.bot']) message.flags = { waystone: { bot: true } };
          },
        };
        world.fire('preCreateChatMessage', message);
        world.fire('createChatMessage', message);
        return Promise.resolve(options);
      }),
    };
    Object.assign(globalThis, { WOD5E: { api } });

    const result = await wod5eRollInPage({
      actorId: 'helena',
      mode: 'gmroll',
      title: 'Força + Briga',
      basicDice: 3,
      hungerDice: 2,
      difficulty: 3,
      increaseHunger: false,
      rerollHunger: false,
    });

    expect(result).toEqual({
      formula: '3dvcs>5 + 2dgcs>5',
      total: 4,
      difficulty: 3,
      dice: [
        {
          notation: '3dvcs>5',
          results: [
            { value: 10, kept: true },
            { value: 10, kept: true },
            { value: 2, kept: true },
          ],
        },
        {
          notation: '2dgcs>5',
          results: [
            { value: 1, kept: true },
            { value: 6, kept: true },
          ],
        },
      ],
      chatMessageId: 'msg-9',
    });
    expect(api.Roll).toHaveBeenCalledWith(
      expect.objectContaining({
        basicDice: 3,
        advancedDice: 2,
        quickRoll: true,
        rollMode: 'gmroll',
        difficulty: 3,
      }),
    );
  });

  it('avisa quando o mundo não tem a API do wod5e', async () => {
    await expect(
      wod5eRollInPage({
        actorId: 'helena',
        mode: 'publicroll',
        title: 'X',
        basicDice: 1,
        hungerDice: 0,
        difficulty: 0,
        increaseHunger: false,
        rerollHunger: false,
      }),
    ).resolves.toEqual({ unsupported: true });
  });

  it('altera a ficha pelo Actor#update', async () => {
    await expect(
      updateActorInPage({ actorId: 'helena', changes: { 'system.attributes.hp.value': 5 } }),
    ).resolves.toEqual({ ok: true });
    expect(world.helena.update).toHaveBeenCalledWith({ 'system.attributes.hp.value': 5 });
    await expect(updateActorInPage({ actorId: 'x', changes: {} })).resolves.toEqual({
      notFound: true,
    });
  });

  it('avisa de mudanças no ator e nos itens e efeitos dele, com quem mudou', () => {
    const events: PageEvent[] = [];
    Reflect.set(globalThis, '__waystoneEmit', (e: PageEvent) => events.push(e));

    expect(installHooks()).toBe(true);
    expect(installHooks()).toBe(true);
    world.fire('updateActor', { id: 'helena' }, {}, {}, 'gm');
    world.fire('createActiveEffect', {
      id: 'e1',
      name: 'Envenenado',
      parent: { id: 'helena', documentName: 'Actor' },
    });
    world.fire('updateItem', {
      id: 'i1',
      name: 'Espada',
      parent: { id: 'helena', documentName: 'Actor' },
    });
    world.fire('deleteItem', { id: 'i9', name: 'Solto', parent: null });
    world.fire('socket:disconnect');

    expect(events).toEqual([
      { type: 'actorUpdated', actorId: 'helena', userId: 'gm' },
      { type: 'actorUpdated', actorId: 'helena' },
      { type: 'actorEffect', actorId: 'helena', name: 'Envenenado', action: 'added' },
      { type: 'actorUpdated', actorId: 'helena' },
      { type: 'disconnected' },
    ]);
  });

  it('manda as mensagens do chat inteiras, com o modo deduzido dos destinatários', () => {
    const events: PageEvent[] = [];
    Reflect.set(globalThis, '__waystoneEmit', (e: PageEvent) => events.push(e));
    installHooks();

    world.fire('createChatMessage', {
      id: 'm1',
      blind: true,
      whisper: ['gm'],
      author: { id: 'gm' },
      speaker: { actor: 'goblin', alias: 'Goblin' },
      flavor: 'Ataque',
      content: '<p>Corta!</p>',
      rolls: [
        {
          formula: '1d20 + 3',
          total: 15,
          dice: [{ expression: '1d20', results: [{ result: 12 }] }],
        },
      ],
      flags: {},
    });
    world.fire('updateChatMessage', {
      id: 'm2',
      whisper: ['u-ana'],
      author: { id: 'u-ana' },
      flags: { waystone: { bot: true } },
    });
    world.fire('createChatMessage', {
      id: 'm3',
      whisper: ['gm', 'u-ana'],
      author: { id: 'u-ana', name: 'Ana' },
      // cartão de item do sistema do mundo, sem conteúdo, como o wod5e manda um poder
      flags: { dnd5e: { name: 'Fascínio', description: '<p>Atrai</p>', img: 'x.webp' } },
    });
    world.fire('deleteChatMessage', { id: 'm3' });

    expect(events).toEqual([
      {
        type: 'chatMessage',
        message: {
          id: 'm1',
          authorId: 'gm',
          speakerActorId: 'goblin',
          speakerAlias: 'Goblin',
          mode: 'blindroll',
          whisper: ['gm'],
          flavor: 'Ataque',
          content: '<p>Corta!</p>',
          rolls: [
            {
              formula: '1d20 + 3',
              total: 15,
              dice: [{ notation: '1d20', results: [{ value: 12, kept: true }] }],
            },
          ],
          fromBot: false,
        },
      },
      {
        type: 'chatMessageUpdated',
        message: expect.objectContaining({ id: 'm2', mode: 'selfroll', fromBot: true }) as unknown,
      },
      {
        type: 'chatMessage',
        message: expect.objectContaining({
          id: 'm3',
          mode: 'gmroll',
          content: '',
          authorName: 'Ana',
          itemCard: { name: 'Fascínio', description: '<p>Atrai</p>' },
        }) as unknown,
      },
      { type: 'chatMessageDeleted', messageId: 'm3' },
    ]);
  });

  it('avisa do combate: início, cada turno e fim', () => {
    const events: PageEvent[] = [];
    Reflect.set(globalThis, '__waystoneEmit', (e: PageEvent) => events.push(e));
    installHooks();
    const combat = {
      id: 'c1',
      round: 1,
      scene: { name: 'Taverna' },
      combatant: { actorId: 'helena' },
      combatants: { contents: [{ actorId: 'helena' }, { actorId: 'goblin' }, { actorId: null }] },
    };

    world.fire('combatStart', combat);
    world.fire('updateCombat', { ...combat, combatant: { actorId: 'goblin' } }, { turn: 1 });
    world.fire('updateCombat', combat, { flags: {} });
    world.fire('deleteCombat', combat);

    const base = {
      combatId: 'c1',
      label: 'Combate em Taverna',
      round: 1,
      actorIds: ['helena', 'goblin'],
    };
    expect(events).toEqual([
      { type: 'combat', action: 'started', actorId: 'helena', ...base },
      { type: 'combat', action: 'turn', actorId: 'goblin', ...base },
      { type: 'combat', action: 'ended', actorId: 'helena', ...base },
    ]);
  });

  it('não liga os ganchos sem a ponte com o Node', () => {
    expect(installHooks()).toBe(false);
  });
});
