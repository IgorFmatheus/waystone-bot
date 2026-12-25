import { parseFormula } from '../../dice/formula.js';
import type { ActorData, FoundryClient, RollResult } from '../../foundry/foundry-client.js';
import { UnsupportedError } from './errors.js';
import type {
  Capability,
  RollOption,
  RollRequest,
  SheetResource,
  SheetSection,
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
    return ['sheet', 'formulaRoll', 'resources', 'items'];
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

  listRolls(): Promise<RollOption[]> {
    return Promise.resolve([]);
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
    const tracked = await this.foundry.getTrackedAttributes(actor.type);
    const bar = tracked.includes(key) ? readBar(actor.system, key) : undefined;
    if (!bar) throw new UnsupportedError('Este recurso não existe na ficha.');
    const next = Math.min(Math.max(bar.value + delta, 0), bar.max ?? Number.POSITIVE_INFINITY);
    if (next === bar.value) return;
    await this.foundry.updateActor(actorId, { [`system.${key}.value`]: next });
  }

  actions(): SystemAction[] {
    return [];
  }

  protected async resources(actor: ActorData): Promise<SheetResource[]> {
    const tracked = await this.foundry.getTrackedAttributes(actor.type);
    return tracked.flatMap((key) => {
      const bar = readBar(actor.system, key);
      return bar ? [{ key, label: labelFromPath(key), ...bar }] : [];
    });
  }
}

function itemSections(actor: ActorData): SheetSection[] {
  const byType = Map.groupBy(actor.items, (item) => item.type);
  return [...byType].map(([type, items]) => ({
    label: capitalize(type),
    rows: items.map((item) => ({ label: item.name, value: '' })),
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
