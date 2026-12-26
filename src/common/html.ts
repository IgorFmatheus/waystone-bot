const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/**
 * Texto simples a partir do HTML do chat do Foundry: quebras de bloco viram linhas, as tags
 * somem e as entidades voltam a ser caracteres. Não interpreta o HTML, só limpa o que o
 * Discord mostraria como lixo.
 */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|header|footer)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
      if (code.startsWith('#x') || code.startsWith('#X')) {
        return String.fromCodePoint(parseInt(code.slice(2), 16));
      }
      if (code.startsWith('#')) return String.fromCodePoint(Number(code.slice(1)));
      return ENTITIES[code.toLowerCase()] ?? match;
    })
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line, i, lines) => line !== '' || (i > 0 && lines[i - 1] !== ''))
    .join('\n')
    .trim();
}

/** Primeiro título (h1 a h4) do HTML, como o nome de um item num cartão. */
export function firstHeading(html: string): string | undefined {
  const match = /<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i.exec(html);
  const text = match?.[1] ? htmlToText(match[1]) : '';
  return text || undefined;
}

/** Corta o texto no limite, avisando que há mais. */
export function truncate(
  text: string,
  max: number,
  notice = '… (texto cortado; veja no Foundry)',
): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - notice.length).trimEnd()}${notice}`;
}

/** Tamanho máximo de uma descrição de item no Discord, com folga para o título do embed. */
export const MAX_ITEM_DESCRIPTION = 3500;

/**
 * Descrição de um item da ficha: o texto simples de `htmlToText`, com negrito e itálico em
 * Markdown e os links do Foundry, como @UUID[...]{Fascínio}, só com o nome.
 */
export function itemDescription(html: string | undefined, max = MAX_ITEM_DESCRIPTION): string {
  if (!html) return '';
  const marked = html
    .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, '$1')
    .replace(/\[\[\/\w+\s+([^\]]*)\]\]/g, '$1')
    .replace(/<\/?(strong|b)(\s[^>]*)?>/gi, '**')
    .replace(/<\/?(em|i)(\s[^>]*)?>/gi, '*');
  const text = htmlToText(marked)
    .replace(/\*\*\s*\*\*/g, '')
    .replace(/\n{3,}/g, '\n\n');
  return truncate(text, max);
}
