import { describe, expect, it } from 'vitest';
import { resourcesImage, resourcesSvg, trackBoxes } from './resources.image.js';

const HUNGER = {
  key: 'hunger',
  label: 'Fome',
  value: 2,
  max: 5,
  track: { lead: 2, tone: 'blood' as const },
};
const HEALTH = {
  key: 'health',
  label: 'Vitalidade',
  value: 2,
  max: 6,
  detail: '4 superficial',
  track: { half: 4, tail: 0 },
};

describe('recursos desenhados', () => {
  it('ordena as caixinhas como a ficha: marcadas, vazias, superficiais e agravadas', () => {
    expect(trackBoxes(5, { lead: 2, tone: 'blood' })).toEqual([
      'blood',
      'blood',
      'empty',
      'empty',
      'empty',
    ]);
    expect(trackBoxes(5, { half: 1, tail: 1 })).toEqual([
      'empty',
      'empty',
      'empty',
      'half',
      'blood',
    ]);
    expect(trackBoxes(10, { lead: 7, half: 1 }).filter((b) => b === 'active')).toHaveLength(7);
  });

  it('põe dois recursos por linha, com o detalhe ao lado e o texto escapado', () => {
    const svg = resourcesSvg([HUNGER, HEALTH, { ...HUNGER, key: 'x', label: 'A<b>' }]);

    expect(svg).toContain('>Fome 2/5</text>');
    expect(svg).toContain('Vitalidade 2/6<tspan');
    expect(svg).toContain('A&lt;b&gt; 2/5');
    expect(svg.match(/<rect [^>]*fill="#d4485b"/g)).toHaveLength(4);
  });

  it('gera um PNG com a fonte do projeto', () => {
    const png = resourcesImage([HUNGER, HEALTH]);

    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(880);
  });
});
