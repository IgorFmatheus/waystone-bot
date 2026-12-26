import type { V5Dice } from '../../foundry/foundry-client.js';
import { DISCORD_DARK, svgToPng } from '../svg-png.js';

/** Nome do anexo que o cartão da rolagem usa como imagem. */
export const DICE_FILE = 'dados.png';

/**
 * Face de um dado de V5: sucesso (6 a 9), crítico (10 comum), falha, sucesso bestial (10 na
 * Fome, que torna o crítico confuso) e falha bestial (1 na Fome).
 */
export type DieFace = 'success' | 'critical' | 'failure' | 'bestialSuccess' | 'bestialFailure';

export function dieFace(value: number, hunger: boolean, kind: V5Dice['kind'] = 'pool'): DieFace {
  // no Teste de sangue e no Remorso só importa passar ou não
  if (kind !== 'pool') return value >= 6 ? 'success' : 'failure';
  if (hunger && value === 10) return 'bestialSuccess';
  if (hunger && value === 1) return 'bestialFailure';
  if (value === 10) return 'critical';
  return value >= 6 ? 'success' : 'failure';
}

const TILE = 44;
const GAP = 8;
const PER_ROW = 10;
const PAD = 2;

const COLOR = {
  basic: { fill: '#1e1f22', stroke: '#4e5058' },
  hunger: { fill: '#5c1320', stroke: '#d4485b' },
  icon: '#f2f3f5',
  gold: '#f0c674',
  dim: '#6d6f78',
  dimHunger: '#b5606e',
  rerolled: '#f0c674',
} as const;

/** Anj, o símbolo de sucesso das fichas de Vampiro. */
function ankh(color: string): string {
  return (
    `<ellipse cx="22" cy="13" rx="5" ry="6" fill="none" stroke="${color}" stroke-width="3"/>` +
    `<line x1="22" y1="19" x2="22" y2="36" stroke="${color}" stroke-width="3.2" stroke-linecap="round"/>` +
    `<line x1="13" y1="22.5" x2="31" y2="22.5" stroke="${color}" stroke-width="3.2" stroke-linecap="round"/>`
  );
}

/** Presas: o 10 na Fome, sucesso bestial. */
function fangs(): string {
  return (
    `<path d="M9 14 Q22 22 35 14" fill="none" stroke="${COLOR.gold}" stroke-width="2.6" stroke-linecap="round"/>` +
    `<path d="M13.5 16.8 L19 18.6 L15.6 32 Z" fill="${COLOR.icon}"/>` +
    `<path d="M30.5 16.8 L25 18.6 L28.4 32 Z" fill="${COLOR.icon}"/>`
  );
}

/** Caveira: o 1 na Fome, falha bestial. */
function skull(tile: string): string {
  return (
    `<circle cx="22" cy="19" r="10.5" fill="${COLOR.icon}"/>` +
    `<rect x="15.5" y="25" width="13" height="9" rx="2" fill="${COLOR.icon}"/>` +
    `<circle cx="18" cy="19" r="3" fill="${tile}"/>` +
    `<circle cx="26" cy="19" r="3" fill="${tile}"/>` +
    `<path d="M22 22.5 L20.4 25.5 L23.6 25.5 Z" fill="${tile}"/>` +
    `<line x1="19.5" y1="29" x2="19.5" y2="34" stroke="${tile}" stroke-width="1.4"/>` +
    `<line x1="24.5" y1="29" x2="24.5" y2="34" stroke="${tile}" stroke-width="1.4"/>`
  );
}

function icon(face: DieFace, hunger: boolean): string {
  const tile = hunger ? COLOR.hunger.fill : COLOR.basic.fill;
  switch (face) {
    case 'success':
      return ankh(COLOR.icon);
    case 'critical':
      return ankh(COLOR.gold);
    case 'bestialSuccess':
      return fangs();
    case 'bestialFailure':
      return skull(tile);
    case 'failure':
      return `<line x1="15" y1="22" x2="29" y2="22" stroke="${hunger ? COLOR.dimHunger : COLOR.dim}" stroke-width="3" stroke-linecap="round"/>`;
  }
}

interface Die {
  value: number;
  hunger: boolean;
  rerolled: boolean;
}

function dieSvg(die: Die, kind: V5Dice['kind'], x: number, y: number): string {
  const colors = die.hunger ? COLOR.hunger : COLOR.basic;
  const face = dieFace(die.value, die.hunger, kind);
  const stroke = die.rerolled ? COLOR.rerolled : colors.stroke;
  return (
    `<g transform="translate(${String(x)} ${String(y)})">` +
    `<rect x="1" y="1" width="${String(TILE - 2)}" height="${String(TILE - 2)}" rx="7" fill="${colors.fill}" stroke="${stroke}" stroke-width="${die.rerolled ? '2.5' : '1.5'}"/>` +
    icon(face, die.hunger) +
    // o valor no canto, para conferir e escolher o que rerrolar
    `<text x="${String(TILE - 5)}" y="${String(TILE - 5)}" text-anchor="end" font-size="9" fill="${DISCORD_DARK.muted}">${String(die.value)}</text>` +
    '</g>'
  );
}

/** Os dados em fila, os comuns primeiro e os de Fome depois, até 10 por linha. */
export function diceSvg(dice: V5Dice): string {
  const all: Die[] = [
    ...dice.basic.map((value, i) => ({
      value,
      hunger: false,
      rerolled: dice.rerolled?.includes(i) ?? false,
    })),
    ...dice.hunger.map((value) => ({ value, hunger: true, rerolled: false })),
  ];
  const cols = Math.min(Math.max(all.length, 1), PER_ROW);
  const rows = Math.max(Math.ceil(all.length / PER_ROW), 1);
  const width = PAD * 2 + cols * TILE + (cols - 1) * GAP;
  const height = PAD * 2 + rows * TILE + (rows - 1) * GAP;
  const tiles = all.map((die, i) =>
    dieSvg(
      die,
      dice.kind,
      PAD + (i % PER_ROW) * (TILE + GAP),
      PAD + Math.floor(i / PER_ROW) * (TILE + GAP),
    ),
  );
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}" viewBox="0 0 ${String(width)} ${String(height)}" font-family="Noto Sans">` +
    `<rect width="100%" height="100%" fill="${DISCORD_DARK.card}"/>${tiles.join('')}</svg>`
  );
}

export function diceImage(dice: V5Dice): Buffer {
  return svgToPng(diceSvg(dice));
}
