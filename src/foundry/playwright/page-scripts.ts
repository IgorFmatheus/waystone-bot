/**
 * Funções que rodam dentro da página do Foundry, via `page.evaluate`. O Playwright envia só o
 * código de cada função, então cada uma precisa ser autossuficiente: nada de imports, de
 * variáveis de fora ou de funções auxiliares deste arquivo. Os tipos abaixo descrevem o
 * pedaço da API do Foundry v13 que elas usam.
 */
import type {
  ActorData,
  ChatMessageData,
  FoundryEvent,
  FoundryUser,
  RollMode,
  WorldStatus,
} from '../foundry-client.js';

interface FoundryDocument {
  id: string;
  name: string;
  documentName?: string;
  parent?: FoundryDocument | null;
}

interface FoundryActor extends FoundryDocument {
  type: string;
  img?: string | null;
  ownership: Record<string, number>;
  system: unknown;
  items: {
    contents: (FoundryDocument & {
      type: string;
      img?: string | null;
      system?: unknown;
      sort?: number;
    })[];
  };
  update(changes: Record<string, unknown>): Promise<unknown>;
  getRollData(): Record<string, unknown>;
  sheet?: FoundrySheet | null;
}

/** O pouco do DOM que os scripts usam; o projeto não inclui os tipos do navegador. */
interface PageElement {
  id: string;
  querySelectorAll(selector: string): ArrayLike<{ complete: boolean }>;
}

/** Ficha do ator: ApplicationV2 no Foundry 13, ou a Application antiga em sistemas legados. */
interface FoundrySheet {
  id: string;
  rendered?: boolean;
  element?: PageElement | { 0?: PageElement } | null;
  render(force: boolean): unknown;
  close(options?: { animate?: boolean }): Promise<unknown>;
  setPosition?(position: { left?: number; top?: number }): unknown;
  changeTab?(tab: string, group: string, options?: { force?: boolean }): void;
  /** Abas da ficha no wod5e, por id; fichas como a Everest acrescentam outras. */
  tabs?: Record<string, unknown>;
  tabGroups?: Record<string, string | undefined>;
  _tabs?: { activate(tab: string): void }[];
}

interface DiceTerm {
  expression?: string;
  formula?: string;
  results: { result: number; active?: boolean; discarded?: boolean }[];
}

interface FoundryRoll {
  formula: string;
  total?: number;
  options?: { difficulty?: unknown };
  dice: DiceTerm[];
  evaluate(): Promise<FoundryRoll>;
  toMessage(
    data: Record<string, unknown>,
    options: { rollMode: string },
  ): Promise<{ id: string } | undefined>;
}

interface FoundryChatMessage {
  id: string;
  updateSource?(changes: Record<string, unknown>): void;
  blind?: boolean;
  whisper?: string[];
  author?: { id: string; name?: string } | null;
  speaker?: { actor?: string | null; alias?: string | null };
  flavor?: string | null;
  content?: string | null;
  rolls?: FoundryRoll[];
  flags?: Record<string, Record<string, unknown> | undefined>;
}

interface FoundryCombat {
  id: string;
  round: number;
  scene?: { name: string } | null;
  combatant?: { actorId?: string | null } | null;
  combatants?: { contents: { actorId?: string | null }[] };
}

export interface FoundryWindow {
  game?: {
    ready?: boolean;
    version?: string;
    world: { id: string; title: string };
    system: { id: string; version?: string };
    user?: { id: string } | null;
    socket?: { connected?: boolean; on?(event: string, fn: () => void): void };
    actors: { get(id: string): FoundryActor | undefined; contents?: FoundryActor[] };
    users: {
      contents: { id: string; name: string; isGM: boolean; character?: { id: string } | null }[];
    };
  };
  Roll?: new (formula: string, data?: Record<string, unknown>) => FoundryRoll;
  ChatMessage?: { getSpeaker(options: { actor: FoundryActor }): Record<string, unknown> };
  TokenDocument?: {
    implementation: { getTrackedAttributes(type: string): { bar: string[][] } };
  };
  Hooks?: {
    on(hook: string, fn: (...args: never[]) => void): number;
    off?(hook: string, id: number): void;
  };
  WOD5E?: { api?: { Roll(options: Record<string, unknown>): Promise<unknown> } };
  __waystoneEmit?: (event: PageEvent) => void;
  __waystoneHooks?: boolean;
}

/** Eventos que a página manda para o Node pelo `__waystoneEmit`. */
export type PageEvent = Exclude<FoundryEvent, { type: 'status' }> | { type: 'disconnected' };

export interface NotFound {
  notFound: true;
}

/** Mundo pronto e socket conectado: o health check usa isto. */
export function isHealthy(): boolean {
  const { game } = globalThis as unknown as FoundryWindow;
  return game?.ready === true && game.socket?.connected !== false;
}

export function readStatus(): WorldStatus & { foundryVersion?: string; systemVersion?: string } {
  const { game } = globalThis as unknown as FoundryWindow;
  if (!game?.ready) return { online: false };
  return {
    online: true,
    worldId: game.world.id,
    worldTitle: game.world.title,
    systemId: game.system.id,
    ...(game.user?.id ? { userId: game.user.id } : {}),
    ...(game.version ? { foundryVersion: game.version } : {}),
    ...(game.system.version ? { systemVersion: game.system.version } : {}),
  };
}

export function readUsers(): FoundryUser[] {
  const { game } = globalThis as unknown as FoundryWindow;
  const OWNER = 3;
  // fichas de grupo, como a coterie ou o grupo de aventureiros, não são o personagem de ninguém
  const GROUP_TYPES = new Set(['group', 'party', 'coterie', 'cell', 'pack']);
  const actors = (game?.actors.contents ?? []).filter((a) => !GROUP_TYPES.has(a.type));
  return (game?.users.contents ?? []).map((u) => {
    const owned = u.isGM ? [] : actors.filter((a) => a.ownership[u.id] === OWNER);
    return {
      id: u.id,
      name: u.name,
      isGM: u.isGM,
      ...(u.character?.id ? { characterId: u.character.id } : {}),
      ...(owned.length > 0 ? { ownedActorIds: owned.map((a) => a.id) } : {}),
    };
  });
}

/**
 * Ficha como o Foundry a tem em memória, com os dados derivados que o sistema calculou (a
 * vida máxima, por exemplo). A cópia evita ciclos e funções, e para em uma profundidade
 * segura, porque `toObject` entregaria só os dados salvos.
 */
export function readActor(actorId: string): ActorData | NotFound {
  const { game } = globalThis as unknown as FoundryWindow;
  const actor = game?.actors.get(actorId);
  if (!actor) return { notFound: true };

  // só os objetos do caminho atual contam como laço: o wod5e põe os poderes dentro da ficha
  // (disciplines.<id>.powers), e marcar tudo o que já foi visto esvaziava o item depois
  const path = new WeakSet<object>();
  const copy = (value: unknown, depth: number): unknown => {
    if (value === null || typeof value !== 'object') {
      return typeof value === 'function' || typeof value === 'symbol' ? undefined : value;
    }
    if (depth > 8 || path.has(value)) return undefined;
    path.add(value);
    try {
      if (value instanceof Set) return [...value].map((v) => copy(v, depth + 1));
      if (Array.isArray(value)) return value.map((v) => copy(v, depth + 1));
      const out: Record<string, unknown> = {};
      for (const [key, v] of Object.entries(value)) {
        if (key === 'parent' || key.startsWith('_')) continue;
        const c = copy(v, depth + 1);
        if (c !== undefined) out[key] = c;
      }
      return out;
    } finally {
      path.delete(value);
    }
  };

  const OWNER = 3;
  const everyone = (actor.ownership.default ?? 0) >= OWNER;
  const ownerUserIds = everyone
    ? (game?.users.contents ?? []).filter((u) => !u.isGM).map((u) => u.id)
    : Object.entries(actor.ownership)
        .filter(([id, level]) => id !== 'default' && level >= OWNER)
        .map(([id]) => id);

  return {
    id: actor.id,
    name: actor.name,
    type: actor.type,
    ...(actor.img ? { img: actor.img } : {}),
    ownerUserIds,
    system: (copy(actor.system, 0) ?? {}) as Record<string, unknown>,
    items: actor.items.contents.map((i) => {
      // a descrição vai à parte, cortada: imagens embutidas no HTML podem pesar muito
      const system = (copy(i.system, 0) ?? {}) as Record<string, unknown>;
      const html = system.description;
      delete system.description;
      const description = typeof html === 'string' ? html.slice(0, 20000) : '';
      return {
        id: i.id,
        name: i.name,
        type: i.type,
        ...(i.img ? { img: i.img } : {}),
        ...(description ? { description } : {}),
        ...(typeof i.sort === 'number' ? { sort: i.sort } : {}),
        system,
      };
    }),
  };
}

export function readTrackedAttributes(actorType: string): string[] {
  const { TokenDocument } = globalThis as unknown as FoundryWindow;
  const tracked = TokenDocument?.implementation.getTrackedAttributes(actorType);
  return (tracked?.bar ?? []).map((path) => path.join('.'));
}

export async function updateActorInPage(args: {
  actorId: string;
  changes: Record<string, unknown>;
}): Promise<NotFound | { ok: true }> {
  const { game } = globalThis as unknown as FoundryWindow;
  const actor = game?.actors.get(args.actorId);
  if (!actor) return { notFound: true };
  await actor.update(args.changes);
  return { ok: true };
}

/**
 * Rola pelo próprio Foundry, com os dados do ator, e cria a mensagem no chat com o modo
 * pedido e a marca do bot, para ela não voltar ao Discord. Não abre janela nenhuma.
 */
export async function rollInPage(args: {
  actorId: string;
  formula: string;
  mode: string;
  flavor?: string;
}): Promise<
  | NotFound
  | {
      formula: string;
      total: number;
      dice: { notation: string; results: { value: number; kept: boolean }[] }[];
      chatMessageId?: string;
    }
> {
  const { game, Roll, ChatMessage } = globalThis as unknown as FoundryWindow;
  const actor = game?.actors.get(args.actorId);
  if (!actor || !Roll || !ChatMessage) return { notFound: true };
  const roll = await new Roll(args.formula, actor.getRollData()).evaluate();
  const message = await roll.toMessage(
    {
      speaker: ChatMessage.getSpeaker({ actor }),
      ...(args.flavor ? { flavor: args.flavor } : {}),
      flags: { waystone: { bot: true } },
    },
    { rollMode: args.mode },
  );
  return {
    formula: roll.formula,
    total: roll.total ?? 0,
    dice: roll.dice.map((d) => ({
      notation: d.expression ?? d.formula ?? '',
      results: d.results.map((r) => ({
        value: r.result,
        kept: r.active !== false && r.discarded !== true,
      })),
    })),
    ...(message?.id ? { chatMessageId: message.id } : {}),
  };
}

/**
 * Rola uma parada de World of Darkness 5e pela API do sistema, sem abrir a janela de rolagem.
 * A API não devolve a rolagem, então a mensagem criada é marcada como do bot no
 * `preCreateChatMessage` e lida no `createChatMessage`.
 */
export async function wod5eRollInPage(args: {
  actorId: string;
  mode: string;
  title: string;
  basicDice: number;
  hungerDice: number;
  difficulty: number;
  increaseHunger: boolean;
  rerollHunger: boolean;
}): Promise<
  | NotFound
  | { unsupported: true }
  | {
      formula: string;
      total: number;
      difficulty: number;
      dice: { notation: string; results: { value: number; kept: boolean }[] }[];
      chatMessageId?: string;
    }
> {
  const { game, Hooks, WOD5E } = globalThis as unknown as FoundryWindow;
  const actor = game?.actors.get(args.actorId);
  if (!actor) return { notFound: true };
  if (!Hooks?.off || !WOD5E?.api) return { unsupported: true };
  const mine = (message: FoundryChatMessage) =>
    message.speaker?.actor === actor.id && (message.rolls?.length ?? 0) > 0;
  let created: FoundryChatMessage | undefined;
  const marking = Hooks.on('preCreateChatMessage', (message: FoundryChatMessage) => {
    if (mine(message)) message.updateSource?.({ 'flags.waystone.bot': true });
  });
  const reading = Hooks.on('createChatMessage', (message: FoundryChatMessage) => {
    if (!created && mine(message) && message.flags?.waystone?.bot === true) created = message;
  });
  try {
    await WOD5E.api.Roll({
      actor,
      data: actor.system,
      basicDice: args.basicDice,
      advancedDice: args.hungerDice,
      disableBasicDice: args.basicDice === 0,
      title: args.title,
      difficulty: args.difficulty,
      increaseHunger: args.increaseHunger,
      rerollHunger: args.rerollHunger,
      rollMode: args.mode,
      quickRoll: true,
    });
  } finally {
    Hooks.off('preCreateChatMessage', marking);
    Hooks.off('createChatMessage', reading);
  }
  const roll = created?.rolls?.[0];
  if (!roll) return { unsupported: true };
  return {
    formula: roll.formula,
    total: roll.total ?? 0,
    difficulty: args.difficulty,
    dice: roll.dice.map((d) => ({
      notation: d.expression ?? d.formula ?? '',
      results: d.results.map((r) => ({
        value: r.result,
        kept: r.active !== false && r.discarded !== true,
      })),
    })),
    ...(created?.id ? { chatMessageId: created.id } : {}),
  };
}

/**
 * Liga os ganchos do Foundry ao Node. Qualquer mudança na ficha conta, venha de onde vier:
 * o próprio ator, seus itens e efeitos, uma macro ou um módulo de automação. O chat vai
 * inteiro, para o espelhamento e o histórico, e o combate, para organizar o histórico.
 */
/**
 * Abre a ficha do ator na sessão do bot, no canto da tela e na aba pedida, e espera as
 * imagens carregarem; devolve o id do elemento para o print.
 */
export async function openSheetInPage(args: {
  actorId: string;
  tab?: string;
}): Promise<{ elementId: string; tabs: string[]; active?: string } | NotFound> {
  const { game } = globalThis as unknown as FoundryWindow;
  const sheet = game?.actors.get(args.actorId)?.sheet;
  if (!sheet) return { notFound: true };
  await sheet.render(true);
  const deadline = Date.now() + 5000;
  const element = () => {
    const el = sheet.element;
    if (!el) return null;
    return 'querySelectorAll' in el ? el : (el[0] ?? null);
  };
  while (!element() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const tabs = Object.keys(sheet.tabs ?? {});
  // uma aba que esta ficha não tem fica de fora, e a ficha abre como sempre
  if (args.tab && (tabs.length === 0 || tabs.includes(args.tab))) {
    try {
      if (sheet.changeTab) sheet.changeTab(args.tab, 'primary', { force: true });
      else sheet._tabs?.[0]?.activate(args.tab);
    } catch {
      // segue com a aba que estiver aberta
    }
  }
  sheet.setPosition?.({ left: 0, top: 0 });
  const root = element();
  if (!root) return { notFound: true };
  const images = Array.from(root.querySelectorAll('img'));
  while (images.some((img) => !img.complete) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (!root.id) root.id = `waystone-sheet-${args.actorId}`;
  const active = sheet.tabGroups?.primary;
  return { elementId: root.id, tabs, ...(active ? { active } : {}) };
}

export async function closeSheetInPage(actorId: string): Promise<void> {
  const { game } = globalThis as unknown as FoundryWindow;
  const sheet = game?.actors.get(actorId)?.sheet;
  if (sheet?.rendered) await sheet.close({ animate: false });
}

export function installHooks(): boolean {
  const w = globalThis as unknown as FoundryWindow;
  const { Hooks, game } = w;
  if (!Hooks || !w.__waystoneEmit) return false;
  if (w.__waystoneHooks) return true;
  w.__waystoneHooks = true;
  const emit = (event: PageEvent) => w.__waystoneEmit?.(event);

  Hooks.on(
    'updateActor',
    (actor: FoundryDocument, _changes: unknown, _options: unknown, userId: string) => {
      emit({ type: 'actorUpdated', actorId: actor.id, ...(userId ? { userId } : {}) });
    },
  );
  const actorOf = (doc: FoundryDocument) =>
    doc.parent?.documentName === 'Actor' ? doc.parent.id : undefined;
  for (const kind of ['Item', 'ActiveEffect'] as const) {
    for (const action of ['create', 'update', 'delete'] as const) {
      Hooks.on(`${action}${kind}`, (doc: FoundryDocument) => {
        const actorId = actorOf(doc);
        if (!actorId) return;
        emit({ type: 'actorUpdated', actorId });
        if (action === 'update') return;
        emit({
          type: kind === 'Item' ? 'actorItem' : 'actorEffect',
          actorId,
          name: doc.name,
          action: action === 'create' ? 'added' : 'removed',
        });
      });
    }
  }

  const systemId = (globalThis as unknown as FoundryWindow).game?.system.id ?? '';
  const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);
  const describe = (message: FoundryChatMessage): ChatMessageData => {
    const whisper = message.whisper ?? [];
    const flags = message.flags?.[systemId];
    const card = { name: text(flags?.name), description: text(flags?.description) };
    let mode: RollMode = 'publicroll';
    if (message.blind) mode = 'blindroll';
    else if (whisper.length === 1 && whisper[0] === message.author?.id) mode = 'selfroll';
    else if (whisper.length > 0) mode = 'gmroll';
    return {
      id: message.id,
      ...(message.author?.id ? { authorId: message.author.id } : {}),
      ...(message.author?.name ? { authorName: message.author.name } : {}),
      ...(message.speaker?.actor ? { speakerActorId: message.speaker.actor } : {}),
      ...(message.speaker?.alias ? { speakerAlias: message.speaker.alias } : {}),
      mode,
      whisper,
      ...(message.flavor ? { flavor: message.flavor } : {}),
      content: message.content ?? '',
      ...((card.name ?? card.description)
        ? {
            itemCard: {
              ...(card.name ? { name: card.name } : {}),
              ...(card.description ? { description: card.description.slice(0, 20000) } : {}),
            },
          }
        : {}),
      rolls: (message.rolls ?? []).map((roll) => ({
        formula: roll.formula,
        total: roll.total ?? 0,
        ...(typeof roll.options?.difficulty === 'number'
          ? { difficulty: roll.options.difficulty }
          : {}),
        dice: roll.dice.map((d) => ({
          notation: d.expression ?? d.formula ?? '',
          results: d.results.map((r) => ({
            value: r.result,
            kept: r.active !== false && r.discarded !== true,
          })),
        })),
      })),
      fromBot: message.flags?.waystone?.bot === true,
    };
  };
  Hooks.on('createChatMessage', (message: FoundryChatMessage) => {
    emit({ type: 'chatMessage', message: describe(message) });
  });
  Hooks.on('updateChatMessage', (message: FoundryChatMessage) => {
    emit({ type: 'chatMessageUpdated', message: describe(message) });
  });
  Hooks.on('deleteChatMessage', (message: FoundryChatMessage) => {
    emit({ type: 'chatMessageDeleted', messageId: message.id });
  });

  const combatEvent = (combat: FoundryCombat, action: 'started' | 'turn' | 'ended') => {
    const current = combat.combatant?.actorId;
    emit({
      type: 'combat',
      action,
      combatId: combat.id,
      label: combat.scene?.name ? `Combate em ${combat.scene.name}` : 'Combate',
      round: combat.round,
      ...(current ? { actorId: current } : {}),
      actorIds: (combat.combatants?.contents ?? [])
        .map((c) => c.actorId)
        .filter((id): id is string => Boolean(id)),
    });
  };
  Hooks.on('combatStart', (combat: FoundryCombat) => {
    combatEvent(combat, 'started');
  });
  Hooks.on('updateCombat', (combat: FoundryCombat, changes: { round?: number; turn?: number }) => {
    if (combat.round > 0 && ('round' in changes || 'turn' in changes)) combatEvent(combat, 'turn');
  });
  Hooks.on('deleteCombat', (combat: FoundryCombat) => {
    combatEvent(combat, 'ended');
  });

  game?.socket?.on?.('disconnect', () => {
    emit({ type: 'disconnected' });
  });
  return true;
}
