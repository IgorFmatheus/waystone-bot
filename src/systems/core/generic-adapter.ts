import { parseFormula } from '../../dice/formula.js';
import { firstHeading, htmlToText, itemDescription } from '../../common/html.js';
import type {
  ActorData,
  ChatMessageData,
  FoundryClient,
  RollResult,
} from '../../foundry/foundry-client.js';
import { UnsupportedError } from './errors.js';
import type {
  Capability,
  ChatView,
  DicePoolOptions,
  RollOption,
  RollRequest,
  SheetResource,
  SheetSection,
  SheetTab,
  SheetView,
  SystemAdapter,
  SystemAction,
} from './system-adapter.js';

interface Bar {
  value: number;
  max?: number;
}

/**
 * Funciona em qualquer sistema: nome, imagem, itens, recursos em barra declarados pelo
 * sistema e rolagem por fórmula. Perfis e especializações estendem esta classe.
 */
export class GenericAdapter implements SystemAdapter {
  constructor(
    protected readonly foundry: FoundryClient,
    readonly systemId: string,
  ) {}

  capabilities(): Capability[] {
    return ['sheet', 'formulaRoll', 'resources', 'items', 'sheetImage'];
  }

  sheetTabs(): SheetTab[] {
    return [];
  }

  async getSheet(actorId: string): Promise<SheetView> {
    const actor = await this.foundry.getActor(actorId);
    return {
      actorId: actor.id,
      name: actor.name,
      ...(actor.img ? { img: actor.img } : {}),
      resources: await this.resources(actor),
      sections: itemSections(actor),
    };
  }

  listRolls(_actorId?: string): Promise<RollOption[]> {
    return Promise.resolve([]);
  }

  favorites(): RollOption[] {
    return [];
  }

  async roll(actorId: string, req: RollRequest): Promise<RollResult> {
    if (req.rollId !== undefined) {
      throw new UnsupportedError('Rolagens com nome dependem do perfil do sistema.');
    }
    if (req.formula === undefined) throw new UnsupportedError('Informe uma fórmula.');
    const bonus = req.bonus ?? 0;
    const formula =
      bonus === 0 ? req.formula : `${req.formula} ${bonus > 0 ? '+' : '-'} ${Math.abs(bonus)}`;
    const parsed = parseFormula(formula);
    return this.foundry.roll({
      actorId,
      formula: parsed.formula,
      mode: req.mode,
      ...(req.flavor ? { flavor: req.flavor } : {}),
    });
  }

  async updateResource(actorId: string, key: string, delta: number): Promise<void> {
    if (!Number.isInteger(delta)) throw new UnsupportedError('Use um valor inteiro.');
    const actor = await this.foundry.getActor(actorId);
    const tracked = await this.trackedKeys(actor);
    const bar = tracked.includes(key) ? readBar(actor.system, key) : undefined;
    if (!bar) throw new UnsupportedError('Este recurso não existe na ficha.');
    const next = Math.min(Math.max(bar.value + delta, 0), bar.max ?? Number.POSITIVE_INFINITY);
    if (next === bar.value) return;
    await this.foundry.updateActor(actorId, { [`system.${key}.value`]: next });
  }

  async describeRoll(actorId: string, rollId: string): Promise<string | undefined> {
    return (await this.listRolls(actorId)).find((o) => o.id === rollId)?.label;
  }

  dicePool(_actorId: string): Promise<DicePoolOptions> {
    return Promise.reject(new UnsupportedError('Este sistema não rola paradas de dados.'));
  }

  actions(_actorId: string): Promise<SystemAction[]> {
    return Promise.resolve([]);
  }

  runAction(_actorId: string, _actionId: string): Promise<string> {
    return Promise.reject(new UnsupportedError('Esta ação não existe no sistema.'));
  }

  /** Autor, título do cartão, texto sem HTML e as rolagens com fórmula e total. */
  describeChatMessage(message: ChatMessageData): ChatView {
    const heading = firstHeading(message.content);
    let title = message.flavor ? htmlToText(message.flavor) : heading;
    let text = htmlToText(message.content);
    if (heading && title === heading) text = text.replace(heading, '').trim();
    // nas rolagens, o conteúdo costuma ser só o total, que já aparece no cartão
    if (message.rolls.length > 0 && /^[-+]?[0-9.,]*$/.test(text)) text = '';
    // cartão de item guardado nos flags do sistema, como um poder mandado ao chat no wod5e
    if (!text && message.itemCard) {
      title ??= message.itemCard.name;
      text = itemDescription(message.itemCard.description);
    }
    return {
      author: message.speakerAlias ?? message.authorName ?? 'Foundry',
      ...(title ? { title } : {}),
      ...(text ? { text } : {}),
      rolls: message.rolls,
    };
  }

  /** Caminhos dos recursos em barra que o bot pode mostrar e alterar. */
  protected trackedKeys(actor: ActorData): Promise<string[]> {
    return this.foundry.getTrackedAttributes(actor.type);
  }

  protected async resources(actor: ActorData): Promise<SheetResource[]> {
    const tracked = await this.trackedKeys(actor);
    return tracked.flatMap((key) => {
      const bar = readBar(actor.system, key);
      return bar ? [{ key, label: labelFromPath(key), ...bar }] : [];
    });
  }
}

/** Itens agrupados por tipo, uma seção por tipo. */
export function itemSections(actor: Pick<ActorData, 'items'>): SheetSection[] {
  const byType = Map.groupBy(actor.items, (item) => item.type);
  return [...byType].map(([type, items]) => ({
    label: capitalize(type),
    rows: items.map((item) => {
      const description = itemDescription(item.description);
      return { label: item.name, value: '', ...(description ? { description } : {}) };
    }),
  }));
}

function readBar(system: Record<string, unknown>, path: string): Bar | undefined {
  let node: unknown = system;
  for (const key of path.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  if (typeof node !== 'object' || node === null) return undefined;
  const { value, max } = node as Record<string, unknown>;
  if (typeof value !== 'number') return undefined;
  return typeof max === 'number' ? { value, max } : { value };
}

/** `attributes.hp` vira "HP"; `resources.stamina` vira "Stamina". */
function labelFromPath(path: string): string {
  const last = path.split('.').at(-1) ?? path;
  return last.length <= 3 ? last.toUpperCase() : capitalize(last);
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
