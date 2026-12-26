import type { APIEmbed } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { instancesMessage } from './world-instances.messages.js';

const json = (embed: unknown) => (embed as { toJSON(): APIEmbed }).toJSON();

describe('instancesMessage', () => {
  it('mostra o servidor de cada instância, a mesa e onde o bot não está', () => {
    const message = instancesMessage(
      [
        {
          instanceId: 'vampire',
          servers: [
            { guildId: '1', tables: [{ worldTitle: 'Crônicas', status: 'active' }] },
            { guildId: '2', tables: [{ worldTitle: 'Antiga', status: 'suspended' }] },
          ],
        },
        { instanceId: 'wildlands', servers: [{ guildId: '3', tables: [] }] },
      ],
      (id) => ({ '1': 'Mesa de Sábado', '2': 'Outro' })[id],
      '1',
    );
    const fields = json(message.embeds?.[0]).fields ?? [];

    expect(fields.map((f) => f.name)).toEqual(['vampire', 'wildlands']);
    expect(fields[0]?.value).toBe(
      '• **Mesa de Sábado** (`1`) · este servidor\n  mesa Crônicas\n' +
        '• **Outro** (`2`)\n  mesa Antiga (suspensa)',
    );
    expect(fields[1]?.value).toBe('• `3` · o bot não está neste servidor\n  sem mesa cadastrada');
  });

  it('avisa quem não é mestre de nenhuma instância', () => {
    expect(instancesMessage([], () => undefined, '1').content).toMatch(/não é mestre/);
  });
});
