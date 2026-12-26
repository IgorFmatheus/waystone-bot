import { describe, expect, it, vi } from 'vitest';
import { FakeFoundryClient } from '../../foundry/fake/fake-foundry-client.js';
import { vampireWorld } from '../../foundry/fake/sample-world.js';
import type { ChatMessageData } from '../../foundry/foundry-client.js';
import { encodePool } from '../core/dice-pool.js';
import { VampireAdapter } from './vampire-adapter.js';

/** Dados em sequência; depois do fim, repete o último. */
function sequence(values: number[]) {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)] ?? 1;
}

function setup(values: number[] = [6]) {
  const foundry = new FakeFoundryClient(vampireWorld(), sequence(values));
  return { foundry, adapter: new VampireAdapter(foundry, 'wod5e') };
}

const system = async (foundry: FakeFoundryClient, id = 'lucia') =>
  (await foundry.getActor(id)).system;

describe('VampireAdapter', () => {
  it('mostra Fome, Humanidade, Vitalidade e Força de Vontade, como na Opção 1', async () => {
    const sheet = await setup().adapter.getSheet('lucia');

    expect(sheet.resources).toEqual([
      { key: 'hunger', label: 'Fome', value: 2, max: 5, track: { lead: 2, tone: 'blood' } },
      {
        key: 'humanity',
        label: 'Humanidade',
        value: 7,
        max: 10,
        showMax: false,
        detail: '1 Mancha',
        track: { lead: 7, half: 1 },
      },
      {
        key: 'health',
        label: 'Vitalidade',
        value: 4,
        max: 5,
        detail: '1 superficial',
        track: { half: 1, tail: 0 },
      },
      {
        key: 'willpower',
        label: 'Força de Vontade',
        value: 6,
        max: 6,
        track: { half: 0, tail: 0 },
      },
    ]);
    expect(sheet.sections.map((s) => s.label)).toEqual([
      'Atributos',
      'Habilidades',
      'Disciplinas',
      'Clã e predador',
      'Gear',
    ]);
    expect(sheet.sections[0]?.rows[0]).toEqual({ label: 'Força', value: '●●○○○' });
    expect(sheet.sections[2]?.rows).toContainEqual({
      label: '↳ Olhar Aterrorizante',
      value: 'nível 2, 1 Teste de sangue',
      rollId: 'power.lucia-olhar',
    });
  });

  it('resume a ficha como a Opção 1: clã, geração e colunas com pontos', async () => {
    const sheet = await setup().adapter.getSheet('lucia');

    expect(sheet.subtitle).toBe('Vampiro · Toreador · 12ª geração');
    expect(sheet.facts).toEqual(['Potência do Sangue 1']);
    expect(sheet.color).toBe(0x8b1e2d);
    expect(sheet.overview?.map((b) => [b.label, b.text.split('\n'), b.inline ?? false])).toEqual([
      ['ATRIBUTOS', ['**Físicos**', 'Força ●●○○○', 'Destreza ●●●○○', 'Vigor ●●○○○'], true],
      ['', ['**Sociais**', 'Carisma ●●●●○', 'Manipulação ●●●○○', 'Autocontrole ●●●○○'], true],
      ['', ['**Mentais**', 'Inteligência ●●○○○', 'Raciocínio ●●●○○', 'Determinação ●●○○○'], true],
      ['HABILIDADES', ['**Físicas**', 'Atletismo ●○○○○', 'Briga ●○○○○'], true],
      ['', ['**Sociais**', 'Etiqueta ●●○○○', 'Intuição ●●○○○', 'Persuasão ●●●○○'], true],
      ['', ['**Mentais**', 'Nenhuma com pontos'], true],
      [
        'DISCIPLINAS',
        ['Presença ●●●○○ · Fascínio, Olhar Aterrorizante', 'Auspícios ●●○○○', 'Rapidez ●○○○○'],
        false,
      ],
    ]);
    expect(
      setup()
        .adapter.sheetTabs()
        .map((t) => t.id),
    ).toEqual(['session', 'stats', 'disciplines', 'blood', 'features', 'equipment', 'advancement']);
  });

  it('rola as rolagens salvas na ficha, na ordem dela', async () => {
    const { adapter, foundry } = setup();
    const systemRoll = vi.spyOn(foundry, 'systemRoll');

    expect((await adapter.listRolls('lucia')).slice(0, 2)).toEqual([
      { id: 'saved.lucia-seduzir', label: 'Seduzir na galeria' },
      { id: 'saved.lucia-ouvir', label: 'Ouvir a conversa' },
    ]);
    // Carisma 4 + Persuasão 3 + 1, com 2 dados de Fome
    const result = await adapter.roll('lucia', {
      rollId: 'saved.lucia-seduzir',
      mode: 'publicroll',
    });
    expect(result.formula).toBe('6 comuns + 2 de Fome');
    expect(systemRoll).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Seduzir na galeria', basicDice: 6, hungerDice: 2 }),
    );
  });

  it('rola a caçada do tipo de predador, com a parada dele', async () => {
    const { adapter, foundry } = setup();
    const systemRoll = vi.spyOn(foundry, 'systemRoll');

    expect(await adapter.listRolls('lucia')).toContainEqual({
      id: 'predator.lucia-predador',
      label: 'Caçada: Sereia',
    });
    // Carisma 4 + Persuasão 3, com 2 dados de Fome
    await adapter.roll('lucia', { rollId: 'predator.lucia-predador', mode: 'publicroll' });
    expect(systemRoll).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Caçada: Sereia', basicDice: 5, hungerDice: 2 }),
    );
  });

  it('mostra clã e predador com descrição, e o poder com o nível dele', async () => {
    const { adapter } = setup();
    const sheet = await adapter.getSheet('lucia');

    expect(sheet.sections.find((s) => s.label === 'Clã e predador')?.rows).toEqual([
      { label: 'Clã: Toreador', value: '', description: 'Artistas e estetas, presos à beleza.' },
      {
        label: 'Predador: Sereia',
        value: 'caçada: Carisma + Persuasão',
        rollId: 'predator.lucia-predador',
        description: 'Caça seduzindo as vítimas.',
      },
    ]);
    expect(sheet.sections.find((s) => s.label === 'Disciplinas')?.rows).toContainEqual({
      label: '↳ Fascínio',
      value: 'nível 1',
      rollId: 'power.lucia-fascinio',
      description: 'Os mortais ao redor sentem **atração** pelo vampiro.\nDura uma cena.',
    });
    expect(await adapter.listRolls('lucia')).toContainEqual({
      id: 'power.lucia-olhar',
      label: 'Olhar Aterrorizante (Presença, nível 2)',
    });
  });

  it('usa o Blood Surge: Teste de sangue antes e dados pela Potência do Sangue', async () => {
    // o Teste de sangue falha (3) e a Fome sobe para 3; Potência 1 soma 2 dados
    const { adapter, foundry } = setup([3, 6]);
    const systemRoll = vi.spyOn(foundry, 'systemRoll');
    expect((await adapter.dicePool('lucia')).surge).toBe(2);

    const result = await adapter.roll('lucia', {
      rollId: encodePool({
        first: 'a_strength',
        second: 's_brawl',
        difficulty: 0,
        modifier: 0,
        surge: true,
      }),
      mode: 'publicroll',
    });

    expect(systemRoll).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ title: 'Teste de sangue: Blood Surge', hungerDice: 1 }),
    );
    // Força 2 + Briga 1 + 2 do Blood Surge = 5 dados, 3 deles de Fome
    expect(systemRoll).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ basicDice: 2, hungerDice: 3 }),
    );
    expect(result.v5).toMatchObject({
      kind: 'pool',
      rerollable: true,
      note: 'Blood Surge +2 dados: Fome 2 → 3',
    });
    expect(
      await adapter.describeRoll(
        'lucia',
        encodePool({ first: 'a_strength', difficulty: 0, modifier: 0, surge: true }),
      ),
    ).toBe('Força, Blood Surge');
  });

  it('rerrola até 3 dados comuns com Força de Vontade, marcando 1 dano superficial', async () => {
    const { adapter, foundry } = setup([9]);
    const systemRoll = vi.spyOn(foundry, 'systemRoll');

    const result = await adapter.willpowerReroll('lucia', {
      title: 'Força + Briga',
      dice: { basic: [2, 7, 3], hunger: [1], difficulty: 2, kind: 'pool', rerollable: true },
      indices: [0, 2, 2, 9],
      mode: 'gmroll',
    });

    expect(systemRoll).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Força + Briga: rerrolagem com Força de Vontade',
        basicDice: 2,
        hungerDice: 0,
      }),
    );
    expect(result.v5).toMatchObject({ basic: [9, 7, 9], hunger: [1], rerolled: [0, 2] });
    expect(result.total).toBe(3);
    expect((await system(foundry)).willpower).toMatchObject({ superficial: 1 });
    await expect(
      adapter.willpowerReroll('lucia', {
        title: 'x',
        dice: {
          basic: [2],
          hunger: [],
          difficulty: 0,
          kind: 'pool',
          rerollable: true,
          rerolled: [0],
        },
        indices: [0],
        mode: 'gmroll',
      }),
    ).rejects.toThrow(/não pode ser rerrolada/);
  });

  it('carniçais não têm Fome nem Teste de sangue', async () => {
    const { adapter } = setup();

    expect((await adapter.getSheet('marcos')).resources.map((r) => r.key)).toEqual([
      'humanity',
      'health',
      'willpower',
    ]);
    expect((await adapter.listRolls('marcos')).map((r) => r.id)).toEqual(['remorse']);
    await expect(adapter.roll('marcos', { rollId: 'rouse', mode: 'publicroll' })).rejects.toThrow(
      /Só vampiros/,
    );
  });

  it('monta a parada com Fome no lugar de dados comuns', async () => {
    // Força 2 + Briga 1 + 1 = 4 dados, 2 deles de Fome
    const { adapter } = setup([10, 10, 3, 1]);
    const rollId = encodePool({
      first: 'a_strength',
      second: 's_brawl',
      difficulty: 3,
      modifier: 1,
    });

    const result = await adapter.roll('lucia', { rollId, mode: 'publicroll' });

    expect(result).toMatchObject({
      formula: '2 comuns + 2 de Fome',
      total: 4,
      summary: '4 sucessos · dificuldade 3: sucesso por 1 · crítico',
    });
    expect(result.dice.map((d) => d.notation)).toEqual(['Comuns', 'Fome']);
    await expect(adapter.describeRoll('lucia', rollId)).resolves.toBe(
      'Força + Briga, dificuldade 3, +1',
    );
  });

  it('oferece atributos, habilidades e Disciplinas com pontos para a parada', async () => {
    const options = await setup().adapter.dicePool('lucia');

    expect(options.first).toHaveLength(9);
    expect(options.second.slice(0, 3)).toEqual([
      { key: 's_persuasion', label: 'Persuasão', value: 3 },
      { key: 's_etiquette', label: 'Etiqueta', value: 2 },
      { key: 's_insight', label: 'Intuição', value: 2 },
    ]);
    expect(options.second.map((t) => t.key)).toContain('d_presence');
  });

  it('faz o Teste de sangue e conta a Fome que subiu', async () => {
    const { foundry, adapter } = setup([3]);

    await expect(adapter.roll('lucia', { rollId: 'rouse', mode: 'gmroll' })).resolves.toMatchObject(
      { formula: '1 de Fome', summary: 'Fome 2 → 3' },
    );
    expect(await system(foundry)).toMatchObject({ hunger: { value: 3 } });
  });

  it('cura com sangue pela Potência do Sangue', async () => {
    const { foundry, adapter } = setup([7]);

    await expect(adapter.roll('lucia', { rollId: 'mend', mode: 'gmroll' })).resolves.toMatchObject({
      summary: 'Fome não subiu · curou 1 de dano superficial',
    });
    expect(await system(foundry)).toMatchObject({
      hunger: { value: 2 },
      health: { superficial: 0, value: 5 },
    });
  });

  it('aplica o Remorso: sem sucesso, a Humanidade cai e as Manchas somem', async () => {
    const { foundry, adapter } = setup([2]);

    await expect(
      adapter.roll('lucia', { rollId: 'remorse', mode: 'publicroll' }),
    ).resolves.toMatchObject({ formula: '2 comuns', summary: 'Sem remorso: Humanidade 7 → 6' });
    expect(await system(foundry)).toMatchObject({ humanity: { value: 6, stains: 0 } });
  });

  it('usa um poder: Teste de sangue do custo e a parada do poder', async () => {
    // Potência 1 só rerrola poderes de nível 1; a parada é Carisma 4 + Presença 3, com Fome 2
    const { foundry, adapter } = setup([8]);

    const result = await adapter.roll('lucia', { rollId: 'power.lucia-olhar', mode: 'publicroll' });

    expect(result.summary).toBe('Fome não subiu · 7 sucessos');
    expect(result.formula).toBe('5 comuns + 2 de Fome');
    expect(await system(foundry)).toMatchObject({ hunger: { value: 2 } });
  });

  it('aplica dano superficial, cura e dano agravado pelas regras das trilhas', async () => {
    const { foundry, adapter } = setup();

    await adapter.updateResource('lucia', 'health', -5);
    expect(await system(foundry)).toMatchObject({
      health: { superficial: 4, aggravated: 1, value: 0 },
    });
    await adapter.updateResource('lucia', 'health', 2);
    await expect(adapter.runAction('lucia', 'aggravated-health')).resolves.toBe(
      'Vitalidade 2 → 1, dano agravado',
    );
    await adapter.updateResource('lucia', 'hunger', 9);
    await expect(adapter.runAction('lucia', 'stain')).resolves.toBe(
      'Recebeu uma Mancha (2 no total)',
    );
    expect(await system(foundry)).toMatchObject({
      hunger: { value: 5 },
      health: { superficial: 2, aggravated: 2 },
    });
  });

  it('descreve o Teste de sangue do chat pela Fome que subiu', () => {
    const view = setup().adapter.describeChatMessage({
      id: 'r',
      mode: 'publicroll',
      whisper: [],
      content: '',
      rolls: [
        {
          formula: '2dgcs>5',
          total: 1,
          dice: [
            {
              notation: '2dgcs>5',
              results: [
                { value: 3, kept: true },
                { value: 7, kept: true },
              ],
            },
          ],
        },
      ],
      fromBot: true,
    });

    expect(view.summary).toBe('Fome +1');
  });

  it('recusa fórmulas livres, que não existem em V5', async () => {
    await expect(
      setup().adapter.roll('lucia', { formula: '1d20', mode: 'publicroll' }),
    ).rejects.toThrow(/role uma parada/);
  });

  it('descreve rolagens do chat em sucessos e complicações', () => {
    const message: ChatMessageData = {
      id: 'm',
      speakerAlias: 'Lúcia',
      mode: 'publicroll',
      whisper: [],
      flavor: 'Força + Briga',
      content: '<div class="roll-card">4 sucessos</div>',
      rolls: [
        {
          formula: '2dvcs>5 + 1dgcs>5',
          total: 4,
          difficulty: 2,
          dice: [
            {
              notation: '2dvcs>5',
              results: [
                { value: 10, kept: true },
                { value: 4, kept: true },
              ],
            },
            { notation: '1dgcs>5', results: [{ value: 10, kept: true }] },
          ],
        },
      ],
      fromBot: false,
    };

    expect(setup().adapter.describeChatMessage(message)).toMatchObject({
      author: 'Lúcia',
      title: 'Força + Briga',
      summary: '4 sucessos · dificuldade 2: sucesso por 2 · crítico confuso',
    });
  });
});
