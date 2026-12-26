import { parseFormula } from '../../dice/formula.js';
import type { ActorData, FoundryClient, RollResult } from '../../foundry/foundry-client.js';
import { UnsupportedError } from '../core/errors.js';
import { GenericAdapter } from '../core/generic-adapter.js';
import type {
  Capability,
  RollOption,
  RollRequest,
  SheetResource,
  SheetView,
} from '../core/system-adapter.js';
import { fillTemplate, readPath, type SystemProfile } from './profile.js';

/**
 * Adaptador de um sistema descrito em JSON: o genérico com os recursos, os campos e as
 * rolagens com nome do perfil. Uma rolagem com nome vira fórmula com os valores da ficha e
 * passa pela mesma validação das fórmulas livres.
 */
export class ProfileAdapter extends GenericAdapter {
  constructor(
    foundry: FoundryClient,
    readonly profile: SystemProfile,
  ) {
    super(foundry, profile.systemId);
  }

  override capabilities(): Capability[] {
    const base = super.capabilities().filter((c) => c !== 'items' || this.profile.items);
    return this.profile.rolls.length > 0 ? [...base, 'namedRolls'] : base;
  }

  override async getSheet(actorId: string): Promise<SheetView> {
    const sheet = await super.getSheet(actorId);
    const actor = await this.foundry.getActor(actorId);
    const sections = this.profile.sections.map((section) => ({
      label: section.label,
      rows: section.rows.map((row) => ({
        label: row.label,
        value: fillTemplate(row.value, actor.system, () => '—'),
        ...(row.roll ? { rollId: row.roll } : {}),
      })),
    }));
    return { ...sheet, sections: [...sections, ...(this.profile.items ? sheet.sections : [])] };
  }

  override listRolls(): Promise<RollOption[]> {
    return Promise.resolve(this.profile.rolls.map(({ id, label }) => ({ id, label })));
  }

  /** Rolagens que abrem a lista de favoritas, na ordem do perfil. */
  override favorites(): RollOption[] {
    return this.profile.favorites.flatMap((id) => {
      const roll = this.profile.rolls.find((r) => r.id === id);
      return roll ? [{ id: roll.id, label: roll.label }] : [];
    });
  }

  override async roll(actorId: string, req: RollRequest): Promise<RollResult> {
    if (req.rollId === undefined) return super.roll(actorId, req);
    const named = this.profile.rolls.find((r) => r.id === req.rollId);
    if (!named) throw new UnsupportedError('Esta rolagem não existe no perfil do sistema.');
    const actor = await this.foundry.getActor(actorId);
    const formula = fillTemplate(named.formula, actor.system, (path) => {
      throw new UnsupportedError(`A ficha não tem o valor ${path}, usado em ${named.label}.`);
    });
    return super.roll(actorId, {
      mode: req.mode,
      ...(req.bonus === undefined ? {} : { bonus: req.bonus }),
      formula: parseFormula(formula).formula,
      flavor: req.flavor ?? named.label,
    });
  }

  protected override async resources(actor: ActorData): Promise<SheetResource[]> {
    if (!this.profile.resources) return super.resources(actor);
    return this.profile.resources.flatMap(({ path, label }) => {
      const bar = readPath(actor.system, path) as { value?: unknown; max?: unknown } | undefined;
      if (typeof bar?.value !== 'number') return [];
      return [
        {
          key: path,
          label,
          value: bar.value,
          ...(typeof bar.max === 'number' ? { max: bar.max } : {}),
        },
      ];
    });
  }

  /** Recursos do perfil valem como os do sistema na hora de alterar. */
  protected override async trackedKeys(actor: ActorData): Promise<string[]> {
    return this.profile.resources
      ? this.profile.resources.map((r) => r.path)
      : super.trackedKeys(actor);
  }
}
