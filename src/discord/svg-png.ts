import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const FONTS = ['NotoSans-Regular.ttf', 'NotoSans-Bold.ttf'].map((name) =>
  fileURLToPath(new URL(`../../assets/fonts/${name}`, import.meta.url)),
);

/** Nitidez em telas de alta densidade: o Discord reduz a imagem para a largura lógica. */
const SCALE = 2;

/** Cores do tema escuro do Discord, para as imagens se misturarem ao cartão. */
export const DISCORD_DARK = { card: '#2b2d31', text: '#ffffff', muted: '#949ba4' } as const;

/** Desenha um SVG em PNG com a fonte do projeto (Noto Sans), sem navegador. */
export function svgToPng(svg: string): Buffer {
  const resvg = new Resvg(svg, {
    font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: 'Noto Sans' },
    fitTo: { mode: 'zoom', value: SCALE },
  });
  return resvg.render().asPng();
}

/** Texto seguro dentro do SVG. */
export function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
