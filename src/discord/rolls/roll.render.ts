import {
  ActionRowBuilder,
  AttachmentBuilder,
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
import { outcomeDetails, successCount, v5Outcome } from '../../dice/v5.js';
import type { RollMode, V5Dice } from '../../foundry/foundry-client.js';
import type { RollOption } from '../../systems/core/system-adapter.js';
import { SHEET_ROLL_ID } from '../characters/panel.render.js';
import { DICE_FILE, diceImage } from './dice.image.js';

export const ROLL_IDS = {
  set: 'roll/set',
  mode: 'roll/mode',
  go: 'roll/go',
  write: 'roll/write',
  formula: 'roll/formula',
  favorite: 'roll/fav',
  willpower: 'roll/wp',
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

/** Mensagem do resultado: o cartão, a imagem dos dados e o menu de rerrolagem, se houver. */
export interface RollCard {
  embeds: EmbedBuilder[];
  files?: AttachmentBuilder[];
  components?: ActionRowBuilder<StringSelectMenuBuilder>[];
}

const V5_ACCENT = 0x8b1e2d;
const NO_DICE = '-';

/** Valores de 1 a 10 em um caractere cada, com 0 no lugar do 10, para caber no ID. */
export function encodeDice(values: number[]): string {
  return values.length > 0 ? values.map((v) => String(v % 10)).join('') : NO_DICE;
}

export function decodeDice(text: string): number[] {
  if (text === NO_DICE) return [];
  // só dígitos de 0 a 9, um por dado
  return Array.from(text.matchAll(/\d/g), ([c]) => (c === '0' ? 10 : Number(c)));
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Linhas do resultado de V5: os sucessos em destaque, como título grande, e o resultado contra
 * a dificuldade; no Teste de sangue e no Remorso, o resumo do sistema no lugar dos sucessos.
 */
export function v5Headline(v5: V5Dice, summary?: string): string[] {
  const result = v5Outcome(v5.basic, v5.hunger, v5.difficulty);
  const details = outcomeDetails(result);
  const lines =
    v5.kind === 'pool'
      ? [
          `# ${successCount(result.successes)}`,
          ...(details.length > 0 ? [`**${capitalize(details.join(' · '))}**`] : []),
        ]
      : [`# ${summary ?? successCount(result.successes)}`];
  if (v5.note) lines.push(`*${v5.note}*`);
  return lines;
}

/**
 * Cartão de uma rolagem de V5: o nome da rolagem, os sucessos em destaque, o resultado contra
 * a dificuldade e os dados desenhados um a um. Rolagens de parada ganham o menu para
 * rerrolar até 3 dados comuns com Força de Vontade; `target` diz de quem é a rolagem.
 */
export function rollCard(
  outcome: RollOutcome,
  target?: { tableId: number; actorId: string },
): RollCard {
  const v5 = outcome.result.v5;
  if (!v5) return { embeds: [rollResult(outcome)] };
  const lines = v5Headline(v5, outcome.result.summary);
  const footer = [
    MODES[outcome.mode].split(':')[0] ?? '',
    ...(v5.rerolled?.length ? ['rerrolada com Força de Vontade'] : []),
  ];
  const embed = new EmbedBuilder()
    .setColor(V5_ACCENT)
    .setAuthor({ name: outcome.actorName.slice(0, 256) })
    .setTitle((outcome.label ?? 'Rolagem').slice(0, 256))
    .setDescription(lines.join('\n'))
    .setImage(`attachment://${DICE_FILE}`)
    .setFooter({ text: footer.join(' · ') });
  const canReroll =
    target && v5.kind === 'pool' && v5.rerollable && !v5.rerolled?.length && v5.basic.length > 0;
  const components = canReroll
    ? [
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(
              [
                ROLL_IDS.willpower,
                String(target.tableId),
                target.actorId,
                outcome.mode,
                String(v5.difficulty),
                encodeDice(v5.basic),
                encodeDice(v5.hunger),
              ].join('/'),
            )
            .setPlaceholder('Rerrolar com Força de Vontade (até 3 dados comuns)')
            .setMinValues(1)
            .setMaxValues(Math.min(3, v5.basic.length))
            .addOptions(
              v5.basic.slice(0, 25).map((value, i) => ({
                label: `Dado ${String(i + 1)}: ${String(value)}`,
                value: String(i),
                description: value >= 6 ? (value === 10 ? 'crítico' : 'sucesso') : 'falha',
              })),
            ),
        ),
      ]
    : [];
  return {
    embeds: [embed],
    files: [new AttachmentBuilder(diceImage(v5), { name: DICE_FILE })],
    ...(components.length > 0 ? { components } : {}),
  };
}
