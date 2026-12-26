import { describe, expect, it } from 'vitest';
import { firstHeading, htmlToText, truncate } from './html.js';

describe('htmlToText', () => {
  it('vira texto com linhas, sem tags e com as entidades', () => {
    const html =
      '<div class="card"><h3>Bola de Fogo</h3><p>Causa 8d6 de dano &amp; queima.<br>Raio: 6&nbsp;m</p>' +
      '<ul><li>Destreza</li><li>Metade</li></ul><script>x()</script>&#233;&#x00E9;</div>';

    expect(htmlToText(html)).toBe(
      'Bola de Fogo\nCausa 8d6 de dano & queima.\nRaio: 6 m\n• Destreza\n• Metade\néé',
    );
  });

  it('junta linhas em branco seguidas', () => {
    expect(htmlToText('<p>a</p><p></p><p></p><p>b</p>')).toBe('a\n\nb');
  });
});

describe('firstHeading', () => {
  it('acha o título do cartão', () => {
    expect(firstHeading('<div><h4 class="x"><i></i> Espada </h4></div>')).toBe('Espada');
    expect(firstHeading('<p>sem título</p>')).toBeUndefined();
  });
});

describe('truncate', () => {
  it('corta avisando', () => {
    expect(truncate('abc', 10)).toBe('abc');
    expect(truncate('a'.repeat(50), 40)).toMatch(/^a+… \(texto cortado; veja no Foundry\)$/);
    expect(truncate('a'.repeat(50), 40)).toHaveLength(40);
  });
});
