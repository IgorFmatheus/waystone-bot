import type { APIEmbed } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { resourceScreen, type ResourceScreen } from './resource.render.js';

/** Forma simples dos componentes, sem os tipos de união do Discord. */
interface Plain {
  custom_id?: string;
  label?: string;
  disabled?: boolean;
  options?: { value: string; default?: boolean }[];
}

const SCREEN: ResourceScreen = {
  actorName: 'Helena',
  tableId: 3,
  actorId: 'helena',
  resources: [
    { key: 'attributes.hp', label: 'HP', value: 7, max: 10 },
    { key: 'attributes.mana', label: 'Mana', value: 3, max: 5 },
  ],
  index: 0,
};

function render(screen: ResourceScreen) {
  const message = resourceScreen(screen);
  const embed = (message.embeds?.[0] as { toJSON: () => APIEmbed }).toJSON();
  const all = (message.components ?? []).flatMap(
    (row) => (row as { toJSON: () => { components: Plain[] } }).toJSON().components,
  );
  return { embed, all, ids: all.map((c) => c.custom_id ?? '') };
}

describe('resourceScreen', () => {
  it('mostra o recurso escolhido com a barra e os passos', () => {
    const { embed, ids } = render({ ...SCREEN, index: 1 });

    expect(embed.description).toContain('**Mana** 3 / 5\n▰▰▰▰▰▰▱▱▱▱');
    expect(ids).toEqual([
      'res/pick/3/helena',
      'res/step/3/helena/1/-5',
      'res/step/3/helena/1/-1',
      'res/step/3/helena/1/1',
      'res/step/3/helena/1/5',
      'res/type/3/helena/1',
      'res/undo/3/helena/1/0',
    ]);
  });

  it('só libera o Desfazer depois de uma alteração, com o valor contrário', () => {
    const before = render(SCREEN).all.find((c) => c.label === 'Desfazer');
    expect(before).toMatchObject({ disabled: true });

    const after = render({ ...SCREEN, lastApplied: -2, notice: 'HP: 9 → 7 (−2).' });
    expect(after.ids).toContain('res/undo/3/helena/0/2');
    expect(after.embed.description).toContain('HP: 9 → 7 (−2).');
  });
});
