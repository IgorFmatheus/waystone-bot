import type { DiceRoll } from '../../dice/formula.js';
import {
  applyDamage,
  bloodPotencyIndex,
  healDamage,
  MEND_AMOUNT,
  outcomeText,
  remaining,
  ROUSE_REROLL_LEVEL,
  splitPool,
  v5Outcome,
  type DamageTrack,
} from '../../dice/v5.js';
import type {
  ActorData,
  ChatMessageData,
  ItemData,
  RollMode,
  RollResult,
} from '../../foundry/foundry-client.js';
import { decodePool, type PoolChoice } from '../core/dice-pool.js';
import { UnsupportedError } from '../core/errors.js';
import { GenericAdapter, itemSections } from '../core/generic-adapter.js';
import type {
  Capability,
  ChatView,
  DicePoolOptions,
  PoolTrait,
  RollOption,
  RollRequest,
  SheetBlock,
  SheetResource,
  SheetSection,
  SheetTab,
  SheetView,
  SystemAction,
} from '../core/system-adapter.js';
import { ACTOR_TYPES, ATTRIBUTES, DISCIPLINES, dots, fallbackLabel, SKILLS } from './labels.js';

const GROUPS = {
  a: { path: 'attributes', labels: ATTRIBUTES },
  s: { path: 'skills', labels: SKILLS },
  d: { path: 'disciplines', labels: DISCIPLINES },
} as const;

type Group = keyof typeof GROUPS;

/** Vinho da ficha Everest, a cor de destaque do painel. */
const ACCENT = 0xa53851;

const TRACKS = { health: 'Vitalidade', willpower: 'Força de Vontade' } as const;

/** Itens que o painel mostra à parte (clã, poderes, rolagens salvas), e não na lista de itens. */
const HEADER_ITEMS = new Set(['power', 'clan', 'predatorType', 'customRoll']);

const SHEET_TABS: SheetTab[] = [
  { id: 'session', label: 'Em sessão' },
  { id: 'stats', label: 'Atributos' },
  { id: 'disciplines', label: 'Disciplinas' },
  { id: 'blood', label: 'Sangue' },
  { id: 'features', label: 'Vantagens' },
  { id: 'equipment', label: 'Equipamento' },
  { id: 'advancement', label: 'Evolução' },
];

/**
 * Vampiro: A Máscara 5ª edição, no sistema wod5e. Rola paradas de atributo + habilidade ou
 * Disciplina pela API do sistema, que aplica a Fome; mostra Fome, Vitalidade, Força de
 * Vontade e Humanidade; e oferece o Teste de sangue, a cura com sangue, o Remorso, o uso de
 * poderes e o dano agravado. Carniçais usam as mesmas regras, sem Fome.
 */
export class VampireAdapter extends GenericAdapter {
  static readonly SYSTEM_ID = 'wod5e';

  override capabilities(): Capability[] {
    return ['sheet', 'dicePool', 'namedRolls', 'resources', 'items', 'actions', 'sheetImage'];
  }

  /** Abas da ficha do wod5e; anotações, biografia, experiência e configurações ficam de fora. */
  override sheetTabs(): SheetTab[] {
    return SHEET_TABS;
  }

  override async getSheet(actorId: string): Promise<SheetView> {
    const actor = await this.foundry.getActor(actorId);
    return {
      actorId: actor.id,
      name: actor.name,
      ...(actor.img ? { img: actor.img } : {}),
      subtitle: subtitle(actor),
      color: ACCENT,
      resources: this.trackResources(actor),
      overview: overview(actor),
      sections: [
        traitSection('Atributos', actor, 'a', true),
        traitSection('Habilidades', actor, 's', false),
        disciplineSection(actor),
        ...itemSections({ items: actor.items.filter((i) => !HEADER_ITEMS.has(i.type)) }),
      ].filter((s) => s.rows.length > 0),
    };
  }

  override async dicePool(actorId: string): Promise<DicePoolOptions> {
    const actor = await this.foundry.getActor(actorId);
    const rated = (group: Group) => traits(actor, group).filter((t) => t.value > 0);
    return {
      first: traits(actor, 'a'),
      second: [
        ...rated('s').sort((a, b) => b.value - a.value),
        ...rated('d'),
        ...traits(actor, 'a'),
      ],
    };
  }

  override async listRolls(actorId: string): Promise<RollOption[]> {
    const actor = await this.foundry.getActor(actorId);
    const rolls: RollOption[] = savedRolls(actor).map((roll) => ({
      id: `saved.${roll.id}`,
      label: roll.name,
    }));
    if (hasHunger(actor)) {
      rolls.push({ id: 'rouse', label: 'Teste de sangue' });
      rolls.push({ id: 'mend', label: 'Curar com sangue' });
    }
    rolls.push({ id: 'remorse', label: 'Teste de Remorso' });
    for (const power of powers(actor))
      rolls.push({ id: `power.${power.id}`, label: powerLabel(power) });
    return rolls;
  }

  override favorites(): RollOption[] {
    return [{ id: 'rouse', label: 'Teste de sangue' }];
  }

  override async describeRoll(actorId: string, rollId: string): Promise<string | undefined> {
    const pool = decodePool(rollId);
    if (!pool) return super.describeRoll(actorId, rollId);
    const actor = await this.foundry.getActor(actorId);
    return poolLabel(actor, pool);
  }

  override async roll(actorId: string, req: RollRequest): Promise<RollResult> {
    if (req.rollId === undefined) {
      throw new UnsupportedError('Em Vampiro, role uma parada, como Força + Briga.');
    }
    const actor = await this.foundry.getActor(actorId);
    const pool = decodePool(req.rollId);
    if (pool) return this.rollPool(actor, pool, req.mode);
    if (req.rollId === 'rouse') return this.rouse(actor, 1, false, 'Teste de sangue', req.mode);
    if (req.rollId === 'mend') return this.mend(actor, req.mode);
    if (req.rollId === 'remorse') return this.remorse(actor, req.mode);
    if (req.rollId.startsWith('saved.')) {
      const saved = savedRolls(actor).find((r) => `saved.${r.id}` === req.rollId);
      if (saved) return this.rollSaved(actor, saved, req.mode);
    }
    if (req.rollId.startsWith('power.')) {
      const power = powers(actor).find((p) => `power.${p.id}` === req.rollId);
      if (power) return this.usePower(actor, power, req.mode);
    }
    throw new UnsupportedError('Esta rolagem não existe na ficha.');
  }

  override async updateResource(actorId: string, key: string, delta: number): Promise<void> {
    if (!Number.isInteger(delta)) throw new UnsupportedError('Use um valor inteiro.');
    const actor = await this.foundry.getActor(actorId);
    const system = actor.system;
    if (key === 'hunger' && hasHunger(actor)) {
      const hunger = num(system, 'hunger.value');
      const max = num(system, 'hunger.max', 5);
      await this.set(actorId, { 'system.hunger.value': clamp(hunger + delta, 0, max) });
    } else if (key === 'health' || key === 'willpower') {
      const track = readTrack(system, key);
      const next = delta < 0 ? applyDamage(track, -delta, 'superficial') : healDamage(track, delta);
      await this.set(actorId, trackChanges(key, next));
    } else if (key === 'humanity') {
      const humanity = num(system, 'humanity.value');
      await this.set(actorId, { 'system.humanity.value': clamp(humanity + delta, 0, 10) });
    } else {
      throw new UnsupportedError('Este recurso não existe na ficha.');
    }
  }

  override async actions(actorId: string): Promise<SystemAction[]> {
    const rolls = await this.listRolls(actorId);
    return [
      ...rolls.map((r) => ({ id: r.id, label: r.label, rollId: r.id })),
      { id: 'aggravated-health', label: 'Sofrer 1 dano agravado' },
      { id: 'aggravated-willpower', label: 'Sofrer 1 dano agravado na Força de Vontade' },
      { id: 'stain', label: 'Receber 1 Mancha' },
    ];
  }

  override async runAction(actorId: string, actionId: string): Promise<string> {
    const actor = await this.foundry.getActor(actorId);
    if (actionId === 'aggravated-health' || actionId === 'aggravated-willpower') {
      const key = actionId === 'aggravated-health' ? 'health' : 'willpower';
      const before = readTrack(actor.system, key);
      const after = applyDamage(before, 1, 'aggravated');
      await this.set(actorId, trackChanges(key, after));
      return `${TRACKS[key]} ${String(remaining(before))} → ${String(remaining(after))}, dano agravado`;
    }
    if (actionId === 'stain') {
      const humanity = num(actor.system, 'humanity.value');
      const stains = num(actor.system, 'humanity.stains');
      const next = clamp(stains + 1, 0, 10 - humanity);
      await this.set(actorId, { 'system.humanity.stains': next });
      return `Recebeu uma Mancha (${String(next)} no total)`;
    }
    throw new UnsupportedError('Esta ação não existe no sistema.');
  }

  /** Rolagens do wod5e ganham o resultado em sucessos e as complicações da Fome. */
  override describeChatMessage(message: ChatMessageData): ChatView {
    const view = super.describeChatMessage(message);
    const v5 = message.rolls.find((r) => r.dice.some((d) => kindOf(d) !== undefined));
    if (!v5) return view;
    const { basic, hunger } = splitDice(v5.dice);
    if (basic.length === 0 && hunger.length > 0) {
      // só dados de Fome: um Teste de sangue, que vale pela Fome que sobe
      const failures = hunger.filter((v) => v < 6).length;
      return {
        ...view,
        text: undefined,
        summary: failures > 0 ? `Fome +${String(failures)}` : 'Fome não subiu',
      };
    }
    // o conteúdo é o cartão do sistema, que repete o que o resumo já diz
    return {
      ...view,
      text: undefined,
      summary: outcomeText(v5Outcome(basic, hunger, v5.difficulty ?? 0)),
    };
  }

  private trackResources(actor: ActorData): SheetResource[] {
    const system = actor.system;
    const resources: SheetResource[] = [];
    for (const key of ['health', 'willpower'] as const) {
      const track = readTrack(system, key);
      resources.push({
        key,
        label: TRACKS[key],
        value: remaining(track),
        max: track.max,
        detail: `${String(track.superficial)} superficial, ${String(track.aggravated)} agravado`,
        track: { half: track.superficial, tail: track.aggravated },
      });
    }
    if (hasHunger(actor)) {
      resources.push({
        key: 'hunger',
        label: 'Fome',
        value: num(system, 'hunger.value'),
        max: num(system, 'hunger.max', 5),
        track: { lead: num(system, 'hunger.value') },
      });
    }
    const stains = num(system, 'humanity.stains');
    resources.push({
      key: 'humanity',
      label: 'Humanidade',
      value: num(system, 'humanity.value'),
      max: 10,
      track: { lead: num(system, 'humanity.value'), half: stains },
      ...(stains > 0 ? { detail: `${String(stains)} ${stains === 1 ? 'Mancha' : 'Manchas'}` } : {}),
    });
    return resources;
  }

  private async rollPool(actor: ActorData, pool: PoolChoice, mode: RollMode): Promise<RollResult> {
    const first = traitValue(actor, pool.first);
    const second = pool.second ? traitValue(actor, pool.second) : 0;
    if (first === undefined || second === undefined) {
      throw new UnsupportedError('Esta característica não existe na ficha.');
    }
    const size = first + second + pool.modifier;
    const dice = splitPool(size, hasHunger(actor) ? num(actor.system, 'hunger.value') : 0);
    const result = await this.foundry.systemRoll({
      system: 'wod5e',
      actorId: actor.id,
      mode,
      title: poolLabel(actor, pool),
      basicDice: dice.basic,
      hungerDice: dice.hunger,
      difficulty: pool.difficulty,
    });
    return decorate(result, pool.difficulty);
  }

  /** Rolagem salva na ficha: as características dela, mais o modificador, com Fome. */
  private async rollSaved(actor: ActorData, roll: ItemData, mode: RollMode): Promise<RollResult> {
    const pool = savedPool(actor, roll);
    const dice = splitPool(pool.size, hasHunger(actor) ? num(actor.system, 'hunger.value') : 0);
    const result = await this.foundry.systemRoll({
      system: 'wod5e',
      actorId: actor.id,
      mode,
      title: roll.name,
      basicDice: dice.basic,
      hungerDice: dice.hunger,
      difficulty: 0,
    });
    return decorate(result, 0);
  }

  /** Teste de sangue: cada dado de Fome que falha sobe a Fome em 1, pelo próprio sistema. */
  private async rouse(
    actor: ActorData,
    dice: number,
    reroll: boolean,
    title: string,
    mode: RollMode,
  ): Promise<RollResult> {
    if (!hasHunger(actor)) throw new UnsupportedError('Só vampiros fazem Teste de sangue.');
    const hunger = num(actor.system, 'hunger.value');
    const max = num(actor.system, 'hunger.max', 5);
    const result = await this.foundry.systemRoll({
      system: 'wod5e',
      actorId: actor.id,
      mode,
      title,
      basicDice: 0,
      hungerDice: dice,
      difficulty: 0,
      increaseHunger: true,
      rerollHunger: reroll,
    });
    const failures = splitDice(result.dice).hunger.filter((v) => v < 6).length;
    let summary = 'Fome não subiu';
    if (failures > 0) {
      const next = Math.min(hunger + failures, max);
      summary =
        next === hunger
          ? `Fome já no máximo (${String(max)})`
          : `Fome ${String(hunger)} → ${String(next)}`;
    }
    return { ...result, formula: diceText(result.dice), summary };
  }

  /** Cura com sangue: um Teste de sangue que cura dano superficial pela Potência do Sangue. */
  private async mend(actor: ActorData, mode: RollMode): Promise<RollResult> {
    const result = await this.rouse(actor, 1, false, 'Curar com sangue', mode);
    const fresh = await this.foundry.getActor(actor.id);
    const before = readTrack(fresh.system, 'health');
    const amount = MEND_AMOUNT[bloodPotencyIndex(num(fresh.system, 'blood.potency'))] ?? 1;
    const superficial = Math.max(before.superficial - amount, 0);
    const healed = before.superficial - superficial;
    if (healed > 0) {
      await this.set(actor.id, trackChanges('health', { ...before, superficial }));
    }
    const cure =
      healed > 0
        ? `curou ${String(healed)} de dano superficial`
        : 'nenhum dano superficial a curar';
    return { ...result, summary: `${result.summary ?? ''} · ${cure}` };
  }

  /** Remorso: a parada é 10 − Humanidade − Manchas; sem sucesso, a Humanidade cai. */
  private async remorse(actor: ActorData, mode: RollMode): Promise<RollResult> {
    const humanity = num(actor.system, 'humanity.value');
    const stains = num(actor.system, 'humanity.stains');
    const result = await this.foundry.systemRoll({
      system: 'wod5e',
      actorId: actor.id,
      mode,
      title: 'Teste de Remorso',
      basicDice: Math.max(10 - humanity - stains, 1),
      hungerDice: 0,
      difficulty: 0,
    });
    const passed = splitDice(result.dice).basic.some((v) => v >= 6);
    await this.set(actor.id, {
      'system.humanity.stains': 0,
      ...(passed ? {} : { 'system.humanity.value': Math.max(humanity - 1, 0) }),
    });
    return {
      ...result,
      formula: diceText(result.dice),
      summary: passed
        ? 'Remorso sentido: as Manchas somem'
        : `Sem remorso: Humanidade ${String(humanity)} → ${String(Math.max(humanity - 1, 0))}`,
    };
  }

  /**
   * Usar um poder: o Teste de sangue do custo, rerrolado se a Potência do Sangue permitir, e
   * a parada do poder, se ele tiver uma.
   */
  private async usePower(actor: ActorData, power: ItemData, mode: RollMode): Promise<RollResult> {
    const cost = num(power.system ?? {}, 'cost');
    const level = num(power.system ?? {}, 'level');
    const paths = poolPaths(power);
    let rouse: RollResult | undefined;
    if (cost > 0 && hasHunger(actor)) {
      const potency = bloodPotencyIndex(num(actor.system, 'blood.potency'));
      const reroll = level > 0 && level <= (ROUSE_REROLL_LEVEL[potency] ?? 0);
      rouse = await this.rouse(actor, cost, reroll, `Teste de sangue: ${power.name}`, mode);
    }
    if (paths.length === 0) {
      if (rouse) return rouse;
      return {
        formula: '',
        total: 0,
        dice: [],
        summary: `${power.name} não pede rolagem nem Teste de sangue`,
      };
    }
    const fresh = rouse ? await this.foundry.getActor(actor.id) : actor;
    const size = paths.reduce((sum, path) => sum + num(fresh.system, `${path}.value`), 0);
    const dice = splitPool(size, hasHunger(fresh) ? num(fresh.system, 'hunger.value') : 0);
    const result = decorate(
      await this.foundry.systemRoll({
        system: 'wod5e',
        actorId: actor.id,
        mode,
        title: power.name,
        basicDice: dice.basic,
        hungerDice: dice.hunger,
        difficulty: 0,
      }),
      0,
    );
    return rouse
      ? { ...result, summary: `${rouse.summary ?? ''} · ${result.summary ?? ''}` }
      : result;
  }

  private set(actorId: string, changes: Record<string, unknown>): Promise<void> {
    return this.foundry.updateActor(actorId, changes);
  }
}

function num(system: Record<string, unknown>, path: string, fallback = 0): number {
  let node: unknown = system;
  for (const key of path.split('.')) {
    if (typeof node !== 'object' || node === null) return fallback;
    node = (node as Record<string, unknown>)[key];
  }
  return typeof node === 'number' && Number.isFinite(node) ? node : fallback;
}

/**
 * Linha sob o nome, como o cabeçalho da ficha Everest: o clã e o XP disponível, como
 * "Toreador · 35 XP disponível". Carniçais e mortais mostram o tipo no lugar do clã.
 */
function subtitle(actor: ActorData): string {
  const clan = actor.items.find((i) => i.type === 'clan')?.name;
  const who =
    actor.type === 'vampire' ? (clan ?? 'Clã não definido') : (ACTOR_TYPES[actor.type] ?? clan);
  const xp = `${String(availableXP(actor.system))} XP disponível`;
  return who ? `${who} · ${xp}` : xp;
}

/** XP disponível como a ficha Everest calcula: o campo antigo somado aos lançamentos. */
export function availableXP(system: Record<string, unknown>): number {
  const integer = (value: unknown) =>
    typeof value === 'number' || typeof value === 'string'
      ? Number.parseInt(String(value), 10) || 0
      : 0;
  const legacy = integer((system.exp as { value?: unknown } | undefined)?.value);
  const entries = Array.isArray(system.experiences) ? (system.experiences as unknown[]) : [];
  return entries.reduce<number>(
    (sum, entry) => sum + integer((entry as { value?: unknown } | null)?.value),
    legacy,
  );
}

/** Rolagens salvas na ficha (itens `customRoll`), na ordem que a ficha Everest guarda. */
function savedRolls(actor: ActorData): ItemData[] {
  return actor.items
    .filter((i) => i.type === 'customRoll')
    .sort(
      (a, b) =>
        (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
    );
}

const PATH_GROUPS: Record<string, Group> = { attributes: 'a', skills: 's', disciplines: 'd' };

/** "attributes.dexterity" vira o nome e o valor da característica na ficha. */
function pathTrait(actor: ActorData, path: string): PoolTrait | undefined {
  const [category = '', id = ''] = path.split('.');
  const group = PATH_GROUPS[category];
  return group ? traits(actor, group).find((t) => t.key === `${group}_${id}`) : undefined;
}

/** Os dados de uma rolagem salva: características somadas ao modificador. */
function savedPool(actor: ActorData, roll: ItemData): { label: string; size: number } {
  const picked = poolPaths(roll).map((path) => pathTrait(actor, path));
  const modifier = num(roll.system ?? {}, 'modifier');
  const size = picked.reduce((sum, t) => sum + (t?.value ?? 0), 0) + modifier;
  const names = poolPaths(roll).map((path, i) => picked[i]?.label ?? path);
  const extra = modifier === 0 ? '' : ` ${modifier > 0 ? '+' : '−'} ${String(Math.abs(modifier))}`;
  return { label: `${names.join(' + ')}${extra}`, size: Math.max(size, 0) };
}

/** Linhas até caber no campo do Discord, com o que sobrou contado no fim. */
function fit(lines: string[], limit = 1000): string {
  const out: string[] = [];
  let used = 0;
  for (const [i, line] of lines.entries()) {
    const rest = lines.length - i;
    if (used + line.length + 1 > limit - 20) {
      out.push(`… e mais ${String(rest)}`);
      break;
    }
    out.push(line);
    used += line.length + 1;
  }
  return out.join('\n');
}

/**
 * O resumo do painel, como a aba Em sessão da ficha Everest: rolagens salvas, poderes de
 * disciplina e as características em três colunas, com o valor de cada uma.
 */
function overview(actor: ActorData): SheetBlock[] {
  const blocks: SheetBlock[] = [];
  const saved = savedRolls(actor);
  if (saved.length > 0) {
    blocks.push({
      label: 'Rolagens salvas',
      text: fit(
        saved.map((roll) => {
          const pool = savedPool(actor, roll);
          return `**${roll.name}** · ${pool.label} · ${String(pool.size)} dados`;
        }),
      ),
    });
  }
  const list = [...powers(actor)].sort((a, b) => a.name.localeCompare(b.name));
  if (list.length > 0) {
    blocks.push({
      label: 'Poderes de disciplina',
      text: fit(
        list.map((power) => {
          const cost = num(power.system ?? {}, 'cost');
          const level = num(power.system ?? {}, 'level');
          return `**${power.name}** · ${disciplineOf(power)} · nível ${String(level)}${cost > 0 ? ` · custo ${String(cost)}` : ''}`;
        }),
      ),
    });
  }
  const byName = (a: PoolTrait, b: PoolTrait) => a.label.localeCompare(b.label, 'pt-BR');
  const column = (label: string, list: PoolTrait[]) => ({
    label,
    text:
      list.length > 0
        ? fit(list.sort(byName).map((t) => `${t.label} **${String(t.value)}**`))
        : '—',
    inline: true,
  });
  blocks.push(
    column('Atributos', traits(actor, 'a')),
    column(
      'Habilidades',
      traits(actor, 's').filter((t) => t.value > 0),
    ),
    column(
      'Disciplinas',
      traits(actor, 'd').filter((t) => t.value > 0),
    ),
  );
  return blocks;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Vampiros têm Fome; carniçais e mortais, não. */
function hasHunger(actor: ActorData): boolean {
  return (
    actor.type === 'vampire' || (actor.type === 'spc' && actor.system.gamesystem === 'vampire')
  );
}

function readTrack(system: Record<string, unknown>, key: 'health' | 'willpower'): DamageTrack {
  return {
    max: num(system, `${key}.max`, 5),
    superficial: num(system, `${key}.superficial`),
    aggravated: num(system, `${key}.aggravated`),
  };
}

/** O sistema recalcula o valor ao preparar a ficha; mandar junto mantém o simulado igual. */
function trackChanges(key: 'health' | 'willpower', track: DamageTrack): Record<string, number> {
  return {
    [`system.${key}.superficial`]: track.superficial,
    [`system.${key}.aggravated`]: track.aggravated,
    [`system.${key}.value`]: remaining(track),
  };
}

function traits(actor: ActorData, group: Group): PoolTrait[] {
  const { path, labels } = GROUPS[group];
  const values = actor.system[path];
  const keys = new Set([
    ...(group === 'd' ? [] : Object.keys(labels)),
    ...Object.keys(typeof values === 'object' && values !== null ? values : {}),
  ]);
  return [...keys].map((key) => ({
    key: `${group}_${key}`,
    label: labels[key] ?? fallbackLabel(key),
    value: num(actor.system, `${path}.${key}.value`),
  }));
}

function traitValue(actor: ActorData, key: string): number | undefined {
  const group = key.charAt(0);
  if (!(group in GROUPS) || key.charAt(1) !== '_') return undefined;
  return traits(actor, group as Group).find((t) => t.key === key)?.value;
}

function traitLabel(actor: ActorData, key: string): string {
  const group = key.charAt(0);
  if (!(group in GROUPS)) return key;
  return traits(actor, group as Group).find((t) => t.key === key)?.label ?? key;
}

/** "Força + Briga, dificuldade 3, +1" */
export function poolLabel(actor: ActorData, pool: PoolChoice): string {
  const parts = [
    [pool.first, ...(pool.second ? [pool.second] : [])]
      .map((k) => traitLabel(actor, k))
      .join(' + '),
  ];
  if (pool.difficulty > 0) parts.push(`dificuldade ${String(pool.difficulty)}`);
  if (pool.modifier !== 0)
    parts.push(`${pool.modifier > 0 ? '+' : '−'}${String(Math.abs(pool.modifier))}`);
  return parts.join(', ');
}

function traitSection(label: string, actor: ActorData, group: Group, all: boolean): SheetSection {
  const list = traits(actor, group).filter((t) => all || t.value > 0);
  return { label, rows: list.map((t) => ({ label: t.label, value: dots(t.value) })) };
}

function powers(actor: ActorData): ItemData[] {
  return actor.items
    .filter((i) => i.type === 'power')
    .sort((a, b) => num(a.system ?? {}, 'level') - num(b.system ?? {}, 'level'));
}

function disciplineOf(power: ItemData): string {
  const id = power.system?.discipline;
  return typeof id === 'string' ? (DISCIPLINES[id] ?? fallbackLabel(id)) : 'Disciplina';
}

function powerLabel(power: ItemData): string {
  return `${power.name} (${disciplineOf(power)} ${String(num(power.system ?? {}, 'level'))})`;
}

/** Disciplinas com os poderes de cada uma; poderes com parada ou custo podem ser rolados. */
function disciplineSection(actor: ActorData): SheetSection {
  const rows: SheetSection['rows'] = [];
  for (const discipline of traits(actor, 'd').filter((t) => t.value > 0)) {
    rows.push({ label: discipline.label, value: dots(discipline.value) });
    const id = discipline.key.slice(2);
    for (const power of powers(actor).filter((p) => p.system?.discipline === id)) {
      const level = num(power.system ?? {}, 'level');
      const cost = num(power.system ?? {}, 'cost');
      rows.push({
        label: `↳ ${power.name}`,
        value: `nível ${String(level)}${cost > 0 ? `, ${String(cost)} Teste de sangue` : ''}`,
        rollId: `power.${power.id}`,
      });
    }
  }
  return { label: 'Disciplinas', rows };
}

function poolPaths(power: ItemData): string[] {
  const dicepool = power.system?.dicepool;
  if (typeof dicepool !== 'object' || dicepool === null) return [];
  return Object.values(dicepool as Record<string, unknown>).flatMap((entry) => {
    const path = (entry as { path?: unknown } | null)?.path;
    return typeof path === 'string' && path.length > 0 ? [path] : [];
  });
}

/** `dv` são os dados comuns de vampiro e `dg`, os de Fome, como no wod5e. */
function kindOf(dice: DiceRoll): 'basic' | 'hunger' | undefined {
  if (/\d*dv/.test(dice.notation)) return 'basic';
  if (/\d*dg/.test(dice.notation)) return 'hunger';
  return undefined;
}

function splitDice(dice: DiceRoll[]): { basic: number[]; hunger: number[] } {
  const kept = (kind: 'basic' | 'hunger') =>
    dice
      .filter((d) => kindOf(d) === kind)
      .flatMap((d) => d.results.filter((r) => r.kept).map((r) => r.value));
  return { basic: kept('basic'), hunger: kept('hunger') };
}

/** "4 comuns + 2 de Fome" no lugar da fórmula do Foundry. */
function diceText(dice: DiceRoll[]): string {
  const { basic, hunger } = splitDice(dice);
  const parts = [];
  if (basic.length > 0)
    parts.push(`${String(basic.length)} ${basic.length === 1 ? 'comum' : 'comuns'}`);
  if (hunger.length > 0) parts.push(`${String(hunger.length)} de Fome`);
  return parts.join(' + ');
}

/** Resultado com o texto das regras de V5 e os dados com nome. */
function decorate(result: RollResult, difficulty: number): RollResult {
  const { basic, hunger } = splitDice(result.dice);
  const outcome = v5Outcome(basic, hunger, difficulty);
  return {
    ...result,
    total: outcome.successes,
    formula: diceText(result.dice),
    summary: outcomeText(outcome),
    dice: result.dice.map((d) => ({
      ...d,
      notation: kindOf(d) === 'hunger' ? 'Fome' : kindOf(d) === 'basic' ? 'Comuns' : d.notation,
    })),
  };
}
