import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { parseInstances } from './instances.js';

const instance = (id: string) => `
  - id: ${id}
    url: http://${id}:30000
    usuario: Waystone
    senhaEnv: FOUNDRY_SENHA
    servidores: ['123']
    mestres: ['456']`;

describe('parseInstances', () => {
  it('lê o arquivo de exemplo do repositório', async () => {
    const example = await readFile(
      new URL('../../instances.example.yaml', import.meta.url),
      'utf8',
    );
    const filled = example.replace('ID_DO_SERVIDOR', '1').replace('ID_DO_MESTRE', '2');

    expect(parseInstances(filled)).toEqual([expect.objectContaining({ id: 'vampire' })]);
  });

  it('recusa ids repetidos', () => {
    expect(() => parseInstances(`instancias:${instance('a')}${instance('a')}`)).toThrow(/mesmo id/);
  });

  it('recusa IDs do Discord que não são numéricos', () => {
    expect(() => parseInstances(`instancias:${instance('a').replace("'123'", "'abc'")}`)).toThrow(
      /ID numérico/,
    );
  });
});
