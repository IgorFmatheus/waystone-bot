import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  LabelBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type BaseMessageOptions,
} from 'discord.js';
import type { RollOutcome } from '../../application/rolls/roll.service.js';
import type { DiceRoll } from '../../dice/formula.js';
import type { RollMode } from '../../foundry/foundry-client.js';
import type { RollOption } from '../../systems/core/system-adapter.js';
import { SHEET_ROLL_ID } from '../characters/panel.render.js';

export const ROLL_IDS = {
  set: 'roll/set',
  mode: 'roll/mode',
  go: 'roll/go',
  write: 'roll/write',
  formula: 'roll/formula',
  favorite: 'roll/fav',
  fromSheet: SHEET_ROLL_ID,
} as const;

export const FORMULA_FIELD = 'formula';

const ACCENT = 0xd9682b;
export const DICE = [6, 8, 10, 20, 100] as const;
export const LIMITS = { minDice: 1, maxDice: 20, maxBonus: 30 } as const;

export const MODES: Record<RollMode, string> = {
  publicroll: 'Pública: toda a mesa',
  gmroll: 'Privada: você e o mestre',
  blindroll: 'Cega: só o mestre',
  selfroll: 'Própria: só você',
};

export function isRollMode(value: string): value is RollMode {
  return value in MODES;
}

/** Estado da tela Nova rolagem; vai inteiro nos IDs dos componentes, sem guardar nada. */
export interface RollState {
  dice: number;
  faces: number;
  bonus: number;
  mode: RollMode;
}

export const DEFAULT_ROLL: Omit<RollState, 'mode'> = { dice: 1, faces: 20, bonus: 0 };

export function formulaOf(state: Omit<RollState, 'mode'>): string {
  const base = `${state.dice}d${state.faces}`;
  if (state.bonus === 0) return base;
  return `${base} ${state.bonus > 0 ? '+' : '-'} ${Math.abs(state.bonus)}`;
}

/** Lê o estado dos parâmetros de um ID, corrigindo valores fora dos limites. */
export function parseState(params: {
  dice: string;
  faces: string;
  bonus: string;
  mode: string;
}): RollState {
  const clamp = (n: number, min: number, max: number) =>
    Number.isInteger(n) ? Math.min(Math.max(n, min), max) : min;
  const faces = Number(params.faces);
  return {
    dice: clamp(Number(params.dice), LIMITS.minDice, LIMITS.maxDice),
    faces: (DICE as readonly number[]).includes(faces) ? faces : DEFAULT_ROLL.faces,
    bonus: clamp(Number(params.bonus), -LIMITS.maxBonus, LIMITS.maxBonus),
    mode: isRollMode(params.mode) ? params.mode : 'publicroll',
  };
}

/** Tela Nova rolagem, só para quem tocou: dado, quantidade, bônus e quem vê o resultado. */
export function rollScreen(
  actorName: string,
  target: { tableId: number; actorId: string },
  state: RollState,
  notice?: string,
  favorites: RollOption[] = [],
): BaseMessageOptions {
  const base = `${target.tableId}/${target.actorId}`;
  const set = (next: Partial<RollState>, slot: string) => {
    const s = { ...state, ...next };
    return `${ROLL_IDS.set}/${base}/${s.dice}/${s.faces}/${s.bonus}/${s.mode}/${slot}`;
  };
  const button = (id: string, label: string, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);

  const dice = DICE.map((faces) =>
    button(
      set({ faces }, `d${faces}`),
      `d${faces}`,
      faces === state.faces ? ButtonStyle.Primary : ButtonStyle.Secondary,
    ),
  );
  const amounts = [
    button(set({ dice: state.dice - 1 }, 'q-'), 'Dados −').setDisabled(
      state.dice <= LIMITS.minDice,
    ),
    button(set({ dice: state.dice + 1 }, 'q+'), 'Dados +').setDisabled(
      state.dice >= LIMITS.maxDice,
    ),
    button(set({ bonus: state.bonus - 1 }, 'b-'), 'Bônus −').setDisabled(
      state.bonus <= -LIMITS.maxBonus,
    ),
    button(set({ bonus: state.bonus + 1 }, 'b+'), 'Bônus +').setDisabled(
      state.bonus >= LIMITS.maxBonus,
    ),
  ];
  const mode = new StringSelectMenuBuilder()
    .setCustomId(`${ROLL_IDS.mode}/${base}/${state.dice}/${state.faces}/${state.bonus}`)
    .setPlaceholder('Quem vê o resultado')
    .addOptions(
      Object.entries(MODES).map(([value, label]) => ({
        label,
        value,
        default: value === state.mode,
      })),
    );
  const actions = [
    button(
      `${ROLL_IDS.go}/${base}/${state.dice}/${state.faces}/${state.bonus}/${state.mode}`,
      `Rolar ${formulaOf(state)}`,
      ButtonStyle.Primary,
    ),
    button(`${ROLL_IDS.write}/${base}/${state.mode}`, 'Escrever fórmula'),
  ];

  const favoriteRow =
    favorites.length > 0
      ? [
          new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
            new StringSelectMenuBuilder()
              .setCustomId(`${ROLL_IDS.favorite}/${base}/${state.mode}`)
              .setPlaceholder('Favoritas: escolha para rolar')
              .addOptions(
                favorites.slice(0, 25).map((f) => ({
                  label: f.label.slice(0, 100),
                  value: f.id.slice(0, 100),
                })),
              ),
          ),
        ]
      : [];

  const embed = new EmbedBuilder()
    .setColor(ACCENT)
    .setTitle('Nova rolagem')
    .setDescription(notice ? `${actorName}\n\n${notice}` : actorName);
  return {
    embeds: [embed],
    components: [
      ...favoriteRow,
      new ActionRowBuilder<ButtonBuilder>().addComponents(dice),
      new ActionRowBuilder<ButtonBuilder>().addComponents(amounts),
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(mode),
      new ActionRowBuilder<ButtonBuilder>().addComponents(actions),
    ],
  };
}

/** Janela para digitar uma fórmula livre, como 2d6 + 1d4 + 2. */
export function formulaModal(target: { tableId: number; actorId: string }, mode: RollMode) {
  return new ModalBuilder()
    .setCustomId(`${ROLL_IDS.formula}/${target.tableId}/${target.actorId}/${mode}`)
    .setTitle('Escrever fórmula')
    .addLabelComponents(
      new LabelBuilder()
        .setLabel('Fórmula')
        .setTextInputComponent(
          new TextInputBuilder()
            .setCustomId(FORMULA_FIELD)
            .setPlaceholder('2d6 + 1d4 + 2')
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(120),
        ),
    );
}

/** Dados de cada termo, com os descartados riscados: 2d20kh: 14, ~~5~~. */
export function diceLine(dice: DiceRoll[]): string {
  return dice
    .map((d) => {
      const values = d.results.map((r) => (r.kept ? String(r.value) : `~~${String(r.value)}~~`));
      return `${d.notation}: ${values.join(', ')}`;
    })
    .join(' · ');
}

/** Cartão do resultado, como o do chat do Foundry. */
export function rollResult(outcome: RollOutcome): EmbedBuilder {
  const lines = [
    ...(outcome.label ? [`**${outcome.label}**`] : []),
    `**Fórmula** ${outcome.result.formula}`,
  ];
  const dice = diceLine(outcome.result.dice);
  if (dice) lines.push(`**Dados** ${dice}`);
  return new EmbedBuilder()
    .setColor(ACCENT)
    .setTitle(
      `${outcome.actorName}: ${outcome.result.summary ?? String(outcome.result.total)}`.slice(
        0,
        256,
      ),
    )
    .setDescription(lines.join('\n'))
    .setFooter({ text: MODES[outcome.mode].split(':')[0] ?? '' });
}
