import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import type { SheetResource } from '../../systems/core/system-adapter.js';

/** Nome do anexo que o embed do painel usa como imagem. */
export const RESOURCES_FILE = 'recursos.png';

const FONTS = ['NotoSans-Regular.ttf', 'NotoSans-Bold.ttf'].map((name) =>
  fileURLToPath(new URL(`../../../assets/fonts/${name}`, import.meta.url)),
);

/** Cores do tema escuro do Discord e as do desenho da Opção 1. */
const COLOR = {
  background: '#2b2d31',
  title: '#ffffff',
  detail: '#949ba4',
  blood: '#d4485b',
  active: '#dbdee1',
  half: '#f0a332',
  empty: '#80848e',
} as const;

const WIDTH = 440;
const COLUMN = 220;
const PAD = 2;
const TITLE = 14;
const DETAIL = 12;
const BOX = 14;
const GAP = 4;
const ROW_GAP = 14;
/** Largura média de um caractere no título, em negrito e normal, para saber se o detalhe cabe. */
const CHAR = { bold: 7.9, regular: 6.1 } as const;
/** Nitidez em telas de alta densidade: o Discord reduz a imagem para a largura lógica. */
const SCALE = 2;

type Box = 'blood' | 'active' | 'half' | 'empty';

/** Caixinhas de um recurso, como na ficha: marcadas, vazias, meio marcadas e agravadas. */
export function trackBoxes(max: number, track: NonNullable<SheetResource['track']>): Box[] {
  const size = Math.min(Math.max(max, 0), 20);
  const fit = (n: number | undefined, room: number) => Math.min(Math.max(n ?? 0, 0), room);
  const lead = fit(track.lead, size);
  const tail = fit(track.tail, size - lead);
  const half = fit(track.half, size - lead - tail);
  return [
    ...Array<Box>(lead).fill(track.tone === 'blood' ? 'blood' : 'active'),
    ...Array<Box>(size - lead - half - tail).fill('empty'),
    ...Array<Box>(half).fill('half'),
    ...Array<Box>(tail).fill('blood'),
  ];
}

function escape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function amount(r: SheetResource): string {
  return r.max === undefined || r.showMax === false
    ? String(r.value)
    : `${String(r.value)}/${String(r.max)}`;
}

function boxSvg(kind: Box, x: number, y: number, size: number): string {
  const at = `x="${String(x)}" y="${String(y)}" width="${String(size)}" height="${String(size)}" rx="2"`;
  if (kind === 'blood') return `<rect ${at} fill="${COLOR.blood}"/>`;
  if (kind === 'active') return `<rect ${at} fill="${COLOR.active}"/>`;
  const inset = `x="${String(x + 0.75)}" y="${String(y + 0.75)}" width="${String(size - 1.5)}" height="${String(size - 1.5)}" rx="2" fill="none"`;
  if (kind === 'empty') return `<rect ${inset} stroke="${COLOR.empty}" stroke-width="1.5"/>`;
  // meio marcada: contorno laranja com a barra, como o dano superficial na ficha
  return (
    `<rect ${inset} stroke="${COLOR.half}" stroke-width="1.5"/>` +
    `<line x1="${String(x + 3)}" y1="${String(y + size - 3)}" x2="${String(x + size - 3)}" y2="${String(y + 3)}" stroke="${COLOR.half}" stroke-width="1.5" stroke-linecap="round"/>`
  );
}

/** Um recurso: título, o detalhe ao lado (ou embaixo, se não couber) e as caixinhas. */
function resourceSvg(r: SheetResource, x: number, y: number): { svg: string; height: number } {
  const title = `${r.label} ${amount(r)}`;
  const detail = r.detail ? ` · ${r.detail}` : '';
  const inline = title.length * CHAR.bold + detail.length * CHAR.regular <= COLUMN - 6;
  const parts = [
    `<text x="${String(x)}" y="${String(y + TITLE)}" font-size="${String(TITLE)}" font-weight="700" fill="${COLOR.title}">${escape(title)}` +
      (inline && detail
        ? `<tspan font-weight="400" fill="${COLOR.detail}" xml:space="preserve">${escape(detail)}</tspan>`
        : '') +
      '</text>',
  ];
  let top = y + TITLE + 8;
  const boxes = r.max !== undefined && r.track ? trackBoxes(r.max, r.track) : [];
  if (boxes.length > 0) {
    const size = Math.min(BOX, (COLUMN - 12 - GAP * (boxes.length - 1)) / boxes.length);
    boxes.forEach((kind, i) => parts.push(boxSvg(kind, x + i * (size + GAP), top, size)));
    top += size;
  }
  if (!inline && r.detail) {
    top += 6 + DETAIL;
    parts.push(
      `<text x="${String(x)}" y="${String(top)}" font-size="${String(DETAIL)}" fill="${COLOR.detail}">${escape(r.detail)}</text>`,
    );
  }
  return { svg: parts.join(''), height: top - y };
}

/** O SVG dos recursos em duas colunas, na ordem recebida: 1º e 2º lado a lado, e assim por diante. */
export function resourcesSvg(resources: SheetResource[]): string {
  const parts: string[] = [];
  let y = PAD;
  for (let i = 0; i < resources.length; i += 2) {
    const row = resources.slice(i, i + 2).map((r, col) => resourceSvg(r, PAD + col * COLUMN, y));
    parts.push(...row.map((p) => p.svg));
    y += Math.max(...row.map((p) => p.height)) + ROW_GAP;
  }
  const height = Math.max(y - ROW_GAP + PAD, 1);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(WIDTH)}" height="${String(height)}" viewBox="0 0 ${String(WIDTH)} ${String(height)}" font-family="Noto Sans">` +
    `<rect width="100%" height="100%" fill="${COLOR.background}"/>${parts.join('')}</svg>`
  );
}

/** PNG dos recursos com caixinhas coloridas, como no desenho, já que texto no Discord não tem cor. */
export function resourcesImage(resources: SheetResource[]): Buffer {
  const resvg = new Resvg(resourcesSvg(resources), {
    font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: 'Noto Sans' },
    fitTo: { mode: 'zoom', value: SCALE },
  });
  return resvg.render().asPng();
}
