import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installHooks,
  isHealthy,
  readActor,
  readStatus,
  readTrackedAttributes,
  readUsers,
  rollInPage,
  updateActorInPage,
  type FoundryWindow,
  type PageEvent,
} from './page-scripts.js';

const KEYS = [
  'game',
  'Roll',
  'ChatMessage',
  'TokenDocument',
  'Hooks',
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
      actors: { get: (id: string) => (id === 'helena' ? helena : undefined) },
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
        return 1;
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

  it('lê usuários com o personagem selecionado', () => {
    expect(readUsers()).toEqual([
      { id: 'gm', name: 'Mestre', isGM: true },
      { id: 'u-ana', name: 'Ana', isGM: false, characterId: 'helena' },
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
      items: [{ id: 'i1', name: 'Espada', type: 'weapon' }],
    });
    expect(readActor('nada')).toEqual({ notFound: true });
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

  it('altera a ficha pelo Actor#update', async () => {
    await expect(
      updateActorInPage({ actorId: 'helena', changes: { 'system.attributes.hp.value': 5 } }),
    ).resolves.toEqual({ ok: true });
    expect(world.helena.update).toHaveBeenCalledWith({ 'system.attributes.hp.value': 5 });
    await expect(updateActorInPage({ actorId: 'x', changes: {} })).resolves.toEqual({
      notFound: true,
    });
  });

  it('avisa de mudanças no ator, nos itens e efeitos dele, e no chat', () => {
    const events: PageEvent[] = [];
    Reflect.set(globalThis, '__waystoneEmit', (e: PageEvent) => events.push(e));

    expect(installHooks()).toBe(true);
    expect(installHooks()).toBe(true);
    world.fire('updateActor', { id: 'helena' });
    world.fire('createActiveEffect', { id: 'e1', parent: { id: 'helena', documentName: 'Actor' } });
    world.fire('updateItem', { id: 'i9', parent: null });
    world.fire('createChatMessage', {
      id: 'm1',
      blind: true,
      speaker: { actor: 'helena' },
      flags: {},
    });
    world.fire('createChatMessage', {
      id: 'm2',
      whisper: ['u-ana'],
      author: { id: 'u-ana' },
      speaker: {},
      flags: { waystone: { bot: true } },
    });
    world.fire('createChatMessage', {
      id: 'm3',
      whisper: ['gm', 'u-ana'],
      author: { id: 'u-ana' },
    });
    world.fire('socket:disconnect');

    expect(events).toEqual([
      { type: 'actorUpdated', actorId: 'helena' },
      { type: 'actorUpdated', actorId: 'helena' },
      {
        type: 'chatMessage',
        messageId: 'm1',
        actorId: 'helena',
        mode: 'blindroll',
        fromBot: false,
      },
      { type: 'chatMessage', messageId: 'm2', mode: 'selfroll', fromBot: true },
      { type: 'chatMessage', messageId: 'm3', mode: 'gmroll', fromBot: false },
      { type: 'disconnected' },
    ]);
  });

  it('não liga os ganchos sem a ponte com o Node', () => {
    expect(installHooks()).toBe(false);
  });
});
