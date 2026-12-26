import type { DiceRoll } from '../../dice/formula.js';
import {
  applyDamage,
  BLOOD_SURGE,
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
import { itemDescription } from '../../common/html.js';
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
  WillpowerReroll,
} from '../core/system-adapter.js';
import {
  ACTOR_TYPES,
  ATTRIBUTE_COLUMNS,
  ATTRIBUTES,
  DISCIPLINES,
  dots,
  fallbackLabel,
  SKILL_COLUMNS,
  SKILLS,
} from './labels.js';

const GROUPS = {
  a: { path: 'attributes', labels: ATTRIBUTES },
  s: { path: 'skills', labels: SKILLS },
  d: { path: 'disciplines', labels: DISCIPLINES },
} as const;

type Group = keyof typeof GROUPS;

/** Vermelho-sangue da Opção 1, a cor de destaque do painel. */
const ACCENT = 0x8b1e2d;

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
    const tagline = subtitle(actor);
    return {
      actorId: actor.id,
      name: actor.name,
      ...(actor.img ? { img: actor.img } : {}),
      ...(tagline ? { subtitle: tagline } : {}),
      facts: [`Potência do Sangue ${String(num(actor.system, 'blood.potency'))}`],
      color: ACCENT,
      resources: this.trackResources(actor),
      overview: overview(actor),
      sections: [
        traitSection('Atributos', actor, 'a', true),
        traitSection('Habilidades', actor, 's', false),
        disciplineSection(actor),
        originSection(actor),
        ...itemSections({ items: actor.items.filter((i) => !HEADER_ITEMS.has(i.type)) }),
      ].filter((s) => s.rows.length > 0),
    };
  }

  override async dicePool(actorId: string): Promise<DicePoolOptions> {
    const actor = await this.foundry.getActor(actorId);
    const rated = (group: Group) => traits(actor, group).filter((t) => t.value > 0);
    const potency = bloodPotencyIndex(num(actor.system, 'blood.potency'));
    return {
      ...(hasHunger(actor) ? { surge: BLOOD_SURGE[potency] } : {}),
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
    const predator = huntingRoll(actor);
    if (predator) rolls.push(predator);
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
      if (saved) return this.rollItemPool(actor, saved, saved.name, req.mode);
    }
    if (req.rollId.startsWith('predator.')) {
      const predator = predatorOf(actor);
      if (predator && `predator.${predator.id}` === req.rollId) {
        if (poolPaths(predator).length === 0) {
          throw new UnsupportedError(
            `O predador ${predator.name} não tem parada de caçada na ficha.`,
          );
        }
        return this.rollItemPool(actor, predator, `Caçada: ${predator.name}`, req.mode);
      }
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
        v5: { basic, hunger, difficulty: 0, kind: 'rouse', rerollable: false },
      };
    }
    // o conteúdo é o cartão do sistema, que repete o que o resumo já diz
    return {
      ...view,
      text: undefined,
      summary: outcomeText(v5Outcome(basic, hunger, v5.difficulty ?? 0)),
      v5: { basic, hunger, difficulty: v5.difficulty ?? 0, kind: 'pool', rerollable: false },
    };
  }

  /** Na ordem da Opção 1, em duas colunas: Fome e Humanidade, Vitalidade e Força de Vontade. */
  private trackResources(actor: ActorData): SheetResource[] {
    const system = actor.system;
    const resources: SheetResource[] = [];
    if (hasHunger(actor)) {
      resources.push({
        key: 'hunger',
        label: 'Fome',
        value: num(system, 'hunger.value'),
        max: num(system, 'hunger.max', 5),
        track: { lead: num(system, 'hunger.value'), tone: 'blood' },
      });
    }
    const stains = num(system, 'humanity.stains');
    resources.push({
      key: 'humanity',
      label: 'Humanidade',
      value: num(system, 'humanity.value'),
      max: 10,
      showMax: false,
      track: { lead: num(system, 'humanity.value'), half: stains },
      ...(stains > 0 ? { detail: `${String(stains)} ${stains === 1 ? 'Mancha' : 'Manchas'}` } : {}),
    });
    for (const key of ['health', 'willpower'] as const) {
      const track = readTrack(system, key);
      resources.push({
        key,
        label: TRACKS[key],
        value: remaining(track),
        max: track.max,
        ...damageDetail(track),
        track: { half: track.superficial, tail: track.aggravated },
      });
    }
    return resources;
  }

  /**
   * Parada de atributo + habilidade. Com Blood Surge, o Teste de sangue vem antes, e a parada
   * ganha os dados da Potência do Sangue com a Fome que ele deixar.
   */
  private async rollPool(actor: ActorData, pool: PoolChoice, mode: RollMode): Promise<RollResult> {
    const first = traitValue(actor, pool.first);
    const second = pool.second ? traitValue(actor, pool.second) : 0;
    if (first === undefined || second === undefined) {
      throw new UnsupportedError('Esta característica não existe na ficha.');
    }
    let fresh = actor;
    let surge = 0;
    let note: string | undefined;
    if (pool.surge) {
      if (!hasHunger(actor)) throw new UnsupportedError('Só vampiros usam o Blood Surge.');
      const rouse = await this.rouse(actor, 1, false, 'Teste de sangue: Blood Surge', mode);
      surge = BLOOD_SURGE[bloodPotencyIndex(num(actor.system, 'blood.potency'))] ?? 1;
      note = `Blood Surge +${String(surge)} dados: ${rouse.summary ?? ''}`;
      fresh = await this.foundry.getActor(actor.id);
    }
    const size = first + second + pool.modifier + surge;
    const dice = splitPool(size, hasHunger(fresh) ? num(fresh.system, 'hunger.value') : 0);
    const result = await this.foundry.systemRoll({
      system: 'wod5e',
      actorId: actor.id,
      mode,
      title: poolLabel(actor, pool),
      basicDice: dice.basic,
      hungerDice: dice.hunger,
      difficulty: pool.difficulty,
    });
    return decorate(result, pool.difficulty, note);
  }

  /**
   * Força de Vontade: rerrola até 3 dados comuns, nunca os de Fome, e marca 1 dano
   * superficial na Força de Vontade, como nas regras de V5.
   */
  async willpowerReroll(actorId: string, req: WillpowerReroll): Promise<RollResult> {
    const { dice } = req;
    if (dice.kind !== 'pool' || !dice.rerollable || (dice.rerolled?.length ?? 0) > 0) {
      throw new UnsupportedError('Esta rolagem não pode ser rerrolada.');
    }
    const picks = [...new Set(req.indices)]
      .filter((i) => Number.isInteger(i) && i >= 0 && i < dice.basic.length)
      .slice(0, 3);
    if (picks.length === 0) throw new UnsupportedError('Escolha até 3 dados comuns para rerrolar.');
    const actor = await this.foundry.getActor(actorId);
    const rolled = await this.foundry.systemRoll({
      system: 'wod5e',
      actorId,
      mode: req.mode,
      title: `${req.title}: rerrolagem com Força de Vontade`,
      basicDice: picks.length,
      hungerDice: 0,
      difficulty: dice.difficulty,
    });
    const fresh = splitDice(rolled.dice).basic;
    const basic = dice.basic.map((v, i) => {
      const at = picks.indexOf(i);
      return at >= 0 ? (fresh[at] ?? v) : v;
    });
    const track = readTrack(actor.system, 'willpower');
    await this.set(actorId, trackChanges('willpower', applyDamage(track, 1, 'superficial')));
    const result = decorate(
      {
        formula: '',
        total: 0,
        dice: [toDiceRoll('dv', basic), toDiceRoll('dg', dice.hunger)].filter(
          (d) => d.results.length > 0,
        ),
        ...(rolled.chatMessageId ? { chatMessageId: rolled.chatMessageId } : {}),
      },
      dice.difficulty,
      dice.note,
    );
    return result.v5 ? { ...result, v5: { ...result.v5, rerolled: picks } } : result;
  }

  /**
   * Parada guardada num item, como uma rolagem salva ou a caçada do predador: as
   * características dela, mais o modificador, com Fome.
   */
  private async rollItemPool(
    actor: ActorData,
    roll: ItemData,
    title: string,
    mode: RollMode,
  ): Promise<RollResult> {
    const size = savedPool(actor, roll);
    const dice = splitPool(size, hasHunger(actor) ? num(actor.system, 'hunger.value') : 0);
    const result = await this.foundry.systemRoll({
      system: 'wod5e',
      actorId: actor.id,
      mode,
      title,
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
    return {
      ...result,
      formula: diceText(result.dice),
      summary,
      v5: { ...splitDice(result.dice), difficulty: 0, kind: 'rouse', rerollable: false },
    };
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
      v5: { ...splitDice(result.dice), difficulty: 0, kind: 'remorse', rerollable: false },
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
      rouse ? `Teste de sangue: ${rouse.summary ?? ''}` : undefined,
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

/** "Vampiro · Toreador · 12ª geração": o tipo, o clã e a geração, como na Opção 1. */
function subtitle(actor: ActorData): string | undefined {
  const parts: string[] = [];
  const type = ACTOR_TYPES[actor.type];
  if (type) parts.push(type);
  const clan = actor.items.find((i) => i.type === 'clan')?.name;
  if (clan) parts.push(clan);
  const generation =
    str(actor.system, 'headers.generation') || str(actor.system, 'blood.generation');
  if (generation) {
    parts.push(/^\d+$/.test(generation) ? `${generation}ª geração` : `Geração ${generation}`);
  }
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

function str(system: Record<string, unknown>, path: string): string {
  let node: unknown = system;
  for (const key of path.split('.')) {
    if (typeof node !== 'object' || node === null) return '';
    node = (node as Record<string, unknown>)[key];
  }
  return typeof node === 'string' ? node.trim() : '';
}

/** Rolagens salvas na ficha (itens `customRoll`), na ordem que a ficha guarda. */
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
function savedPool(actor: ActorData, roll: ItemData): number {
  const size = poolPaths(roll).reduce((sum, path) => sum + (pathTrait(actor, path)?.value ?? 0), 0);
  return Math.max(size + num(roll.system ?? {}, 'modifier'), 0);
}

/**
 * O resumo do painel, como a Opção 1: atributos e habilidades em colunas Físicos, Sociais e
 * Mentais, com pontos, e as Disciplinas com os poderes. O título da seção é o nome da primeira
 * coluna, e as outras ficam sem nome: um campo só para o título deixava uma linha em branco.
 */
function overview(actor: ActorData): SheetBlock[] {
  const line = (t: PoolTrait) => `${t.label} ${dots(t.value)}`;
  const inGroup = (keys: readonly string[]) => (t: PoolTrait) => keys.includes(t.key.slice(2));
  const section = (title: string, columns: { label: string; lines: string[]; empty: string }[]) =>
    columns.map((c, i) => ({
      label: i === 0 ? title : '',
      text: [`**${c.label}**`, ...(c.lines.length > 0 ? c.lines : [c.empty])].join('\n'),
      inline: true,
    }));
  const attributes = traits(actor, 'a');
  const skills = traits(actor, 's').filter((t) => t.value > 0);
  const known = new Set<string>(SKILL_COLUMNS.flatMap((c) => c.keys.map((k) => `s_${k}`)));
  const blocks: SheetBlock[] = [
    ...section(
      'ATRIBUTOS',
      ATTRIBUTE_COLUMNS.map((c) => ({
        label: c.label,
        lines: attributes.filter(inGroup(c.keys)).map(line),
        empty: '—',
      })),
    ),
    ...section(
      'HABILIDADES',
      SKILL_COLUMNS.map((c, i) => ({
        label: c.label,
        // habilidades criadas pelo mestre entram na última coluna
        lines: skills
          .filter(
            (t) => inGroup(c.keys)(t) || (i === SKILL_COLUMNS.length - 1 && !known.has(t.key)),
          )
          .map(line),
        empty: 'Nenhuma com pontos',
      })),
    ),
  ];
  const disciplines = traits(actor, 'd')
    .filter((t) => t.value > 0)
    .sort((x, y) => y.value - x.value);
  if (disciplines.length > 0) {
    blocks.push({
      label: 'DISCIPLINAS',
      text: disciplines
        .map((d) => {
          const names = powers(actor)
            .filter((p) => p.system?.discipline === d.key.slice(2))
            .map((p) => p.name);
          return names.length > 0 ? `${line(d)} · ${names.join(', ')}` : line(d);
        })
        .join('\n'),
    });
  }
  return blocks;
}

/** "1 superficial", "1 superficial, 2 agravado" ou nada, sem dano. */
function damageDetail(track: DamageTrack): { detail?: string } {
  const parts = [
    ...(track.superficial > 0 ? [`${String(track.superficial)} superficial`] : []),
    ...(track.aggravated > 0 ? [`${String(track.aggravated)} agravado`] : []),
  ];
  return parts.length > 0 ? { detail: parts.join(', ') } : {};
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
  if (pool.surge) parts.push('Blood Surge');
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

/** "Toque do Oblívio (Oblívio, nível 3)": o nível é o do poder, não o da Disciplina. */
function powerLabel(power: ItemData): string {
  return `${power.name} (${disciplineOf(power)}, nível ${String(num(power.system ?? {}, 'level'))})`;
}

function predatorOf(actor: ActorData): ItemData | undefined {
  return actor.items.find((i) => i.type === 'predatorType');
}

/** "Raciocínio + Manha": as características de uma parada guardada num item. */
function itemPoolLabel(actor: ActorData, item: ItemData): string {
  return poolPaths(item)
    .map((path) => pathTrait(actor, path)?.label ?? fallbackLabel(path.split('.').at(-1) ?? path))
    .join(' + ');
}

/** A caçada do tipo de predador, quando ele tem parada na ficha. */
function huntingRoll(actor: ActorData): RollOption | undefined {
  const predator = predatorOf(actor);
  if (!predator || poolPaths(predator).length === 0) return undefined;
  return { id: `predator.${predator.id}`, label: `Caçada: ${predator.name}` };
}

/** Clã e tipo de predador, com a descrição de cada um e a rolagem de caçada. */
function originSection(actor: ActorData): SheetSection {
  const rows: SheetSection['rows'] = [];
  for (const [type, title] of [
    ['clan', 'Clã'],
    ['predatorType', 'Predador'],
  ] as const) {
    const item = actor.items.find((i) => i.type === type);
    if (!item) continue;
    const description = itemDescription(item.description);
    const hunt = type === 'predatorType' && poolPaths(item).length > 0;
    rows.push({
      label: `${title}: ${item.name}`,
      value: hunt ? `caçada: ${itemPoolLabel(actor, item)}` : '',
      ...(hunt ? { rollId: `predator.${item.id}` } : {}),
      ...(description ? { description } : {}),
    });
  }
  return { label: 'Clã e predador', rows };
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
      const description = itemDescription(power.description);
      rows.push({
        label: `↳ ${power.name}`,
        value: `nível ${String(level)}${cost > 0 ? `, ${String(cost)} Teste de sangue` : ''}`,
        rollId: `power.${power.id}`,
        ...(description ? { description } : {}),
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

/** Dados já rolados no formato do wod5e, como na rerrolagem: `dv` comuns e `dg` de Fome. */
function toDiceRoll(kind: 'dv' | 'dg', values: number[]): DiceRoll {
  return {
    notation: `${String(values.length)}d${kind === 'dv' ? 'v' : 'g'}cs>5`,
    results: values.map((value) => ({ value, kept: true })),
  };
}

/** Resultado com o texto das regras de V5 e os dados com nome. */
function decorate(result: RollResult, difficulty: number, note?: string): RollResult {
  const { basic, hunger } = splitDice(result.dice);
  const outcome = v5Outcome(basic, hunger, difficulty);
  return {
    ...result,
    total: outcome.successes,
    formula: diceText(result.dice),
    summary: outcomeText(outcome),
    v5: {
      basic,
      hunger,
      difficulty,
      kind: 'pool',
      rerollable: basic.length > 0,
      ...(note ? { note } : {}),
    },
    dice: result.dice.map((d) => ({
      ...d,
      notation: kindOf(d) === 'hunger' ? 'Fome' : kindOf(d) === 'basic' ? 'Comuns' : d.notation,
    })),
  };
}
