import { describe, expect, it } from 'vitest';
import { confirmId, previewMessage } from './world-add.messages.js';

describe('confirmId', () => {
  it('leva a instância e o mundo no ID do botão', () => {
    expect(confirmId('vampire', 'cronicas-do-norte')).toBe(
      'world-add/confirm/vampire/cronicas-do-norte',
    );
  });

  it('recusa mundos com ID longo demais ou com barras', () => {
    expect(() => confirmId('vampire', 'x'.repeat(90))).toThrow(/não é compatível/);
    expect(() => confirmId('vampire', 'a/b')).toThrow(/não é compatível/);
  });
});

describe('previewMessage', () => {
  it('mostra o sistema e o nível de suporte', () => {
    const message = previewMessage({
      instanceId: 'vampire',
      worldId: 'cronicas',
      worldTitle: 'Crônicas do Norte',
      systemId: 'wod5e',
      supportLevel: 'generic',
    });
    const embed = message.embeds?.[0];
    const fields = embed && 'toJSON' in embed ? (embed.toJSON().fields ?? []) : [];

    const value = (name: string) => fields.find((f) => f.name === name)?.value;

    expect(value('Sistema')).toBe('wod5e');
    expect(value('Suporte')).toMatch(/^Genérico/);
  });
});
