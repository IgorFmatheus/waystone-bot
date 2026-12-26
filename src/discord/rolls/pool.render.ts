import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
  type BaseMessageOptions,
} from 'discord.js';
import type { RollMode } from '../../foundry/foundry-client.js';
import { POOL_LIMITS, type PoolChoice } from '../../systems/core/dice-pool.js';
import type { DicePoolOptions } from '../../systems/core/system-adapter.js';
import { isRollMode, MODES } from './roll.render.js';

export const POOL_IDS = {
  first: 'pool/first',
  second: 'pool/second',
  set: 'pool/set',
  mode: 'pool/mode',
  go: 'pool/go',
} as const;

/** Vinho da ficha Everest, como o painel de Vampiro. */
const ACCENT = 0xa53851;
const NONE = '-';

/** Estado da tela Parada; vai inteiro nos IDs dos componentes, sem guardar nada. */
export interface PoolState extends PoolChoice {
  mode: RollMode;
}

export function defaultPool(options: DicePoolOptions, mode: RollMode): PoolState {
  return { first: options.first[0]?.key ?? 'a_strength', difficulty: 0, modifier: 0, mode };
}

/** Lê o estado dos parâmetros de um ID, corrigindo valores fora dos limites. */
export function parsePoolState(params: {
  first: string;
  second: string;
  difficulty: string;
  modifier: string;
  mode: string;
}): PoolState {
  const clamp = (n: number, min: number, max: number) =>
    Number.isInteger(n) ? Math.min(Math.max(n, min), max) : 0;
  return {
    first: params.first,
    ...(params.second && params.second !== NONE ? { second: params.second } : {}),
    difficulty: clamp(Number(params.difficulty), 0, POOL_LIMITS.maxDifficulty),
    modifier: clamp(Number(params.modifier), -POOL_LIMITS.maxModifier, POOL_LIMITS.maxModifier),
    mode: isRollMode(params.mode) ? params.mode : 'publicroll',
  };
}

/** Tamanho da parada antes de separar os dados de Fome. */
export function poolSize(options: DicePoolOptions, state: PoolChoice): number {
  const value = (key: string | undefined, list: DicePoolOptions['first']) =>
    key ? (list.find((t) => t.key === key)?.value ?? 0) : 0;
  return Math.max(
    value(state.first, options.first) + value(state.second, options.second) + state.modifier,
    1,
  );
}

/**
 * Tela Parada, só para quem tocou: a característica, o que se soma a ela, dificuldade,
 * modificador e quem vê o resultado. O sistema troca dados comuns pelos de Fome ao rolar.
 */
export function poolScreen(
  actorName: string,
  target: { tableId: number; actorId: string },
  options: DicePoolOptions,
  state: PoolState,
  notice?: string,
): BaseMessageOptions {
  const base = `${String(target.tableId)}/${target.actorId}`;
  const second = state.second ?? NONE;
  const tail = `${String(state.difficulty)}/${String(state.modifier)}`;
  const set = (next: Partial<PoolState>, slot: string) => {
    const s = { ...state, ...next };
    return `${POOL_IDS.set}/${base}/${s.first}/${s.second ?? NONE}/${String(s.difficulty)}/${String(s.modifier)}/${s.mode}/${slot}`;
  };
  const button = (id: string, label: string, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);

  const first = new StringSelectMenuBuilder()
    .setCustomId(`${POOL_IDS.first}/${base}/${second}/${tail}/${state.mode}`)
    .setPlaceholder('Atributo')
    .addOptions(
      options.first.slice(0, 25).map((t) => ({
        label: `${t.label} ${String(t.value)}`.slice(0, 100),
        value: t.key,
        default: t.key === state.first,
      })),
    );
  const secondOptions = [
    { label: 'Só o atributo', value: NONE, default: !state.second },
    ...options.second.slice(0, 24).map((t) => ({
      label: `${t.label} ${String(t.value)}`.slice(0, 100),
      value: t.key,
      default: t.key === state.second,
    })),
  ];
  const secondSelect = new StringSelectMenuBuilder()
    .setCustomId(`${POOL_IDS.second}/${base}/${state.first}/${tail}/${state.mode}`)
    .setPlaceholder('Habilidade, Disciplina ou outro atributo')
    .addOptions(secondOptions);
  const adjust = [
    button(set({ difficulty: state.difficulty - 1 }, 'd-'), 'Dificuldade −').setDisabled(
      state.difficulty <= 0,
    ),
    button(set({ difficulty: state.difficulty + 1 }, 'd+'), 'Dificuldade +').setDisabled(
      state.difficulty >= POOL_LIMITS.maxDifficulty,
    ),
    button(set({ modifier: state.modifier - 1 }, 'm-'), 'Dados −').setDisabled(
      state.modifier <= -POOL_LIMITS.maxModifier,
    ),
    button(set({ modifier: state.modifier + 1 }, 'm+'), 'Dados +').setDisabled(
      state.modifier >= POOL_LIMITS.maxModifier,
    ),
  ];
  const mode = new StringSelectMenuBuilder()
    .setCustomId(`${POOL_IDS.mode}/${base}/${state.first}/${second}/${tail}`)
    .setPlaceholder('Quem vê o resultado')
    .addOptions(
      Object.entries(MODES).map(([value, label]) => ({
        label,
        value,
        default: value === state.mode,
      })),
    );
  const size = poolSize(options, state);
  const go = button(
    `${POOL_IDS.go}/${base}/${state.first}/${second}/${tail}/${state.mode}`,
    `Rolar ${String(size)} ${size === 1 ? 'dado' : 'dados'}`,
    ButtonStyle.Primary,
  );

  const details = [
    `Dificuldade: ${state.difficulty > 0 ? String(state.difficulty) : 'não informada'}`,
    ...(state.modifier !== 0
      ? [`Dados extras: ${state.modifier > 0 ? '+' : '−'}${String(Math.abs(state.modifier))}`]
      : []),
  ];
  const embed = new EmbedBuilder()
    .setColor(ACCENT)
    .setTitle('Nova rolagem')
    .setDescription([actorName, details.join(' · '), ...(notice ? ['', notice] : [])].join('\n'));
  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(first),
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(secondSelect),
      new ActionRowBuilder<ButtonBuilder>().addComponents(adjust),
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(mode),
      new ActionRowBuilder<ButtonBuilder>().addComponents(go),
    ],
  };
}
