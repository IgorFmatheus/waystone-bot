import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildProject, parseEnv, quoteEnv } from './deploy-hostinger.js';

const template = readFileSync(new URL('../deploy/compose.yaml', import.meta.url), 'utf8');

describe('deploy na Hostinger', () => {
  it('lê o .env com aspas, export e comentários', () => {
    expect(
      parseEnv('# token\nexport DISCORD_TOKEN="abc"\n\nFOUNDRY_VAMPIRE_SENHA=s3$nha\nX=\'a b\''),
    ).toEqual(
      new Map([
        ['DISCORD_TOKEN', 'abc'],
        ['FOUNDRY_VAMPIRE_SENHA', 's3$nha'],
        ['X', 'a b'],
      ]),
    );
    expect(() => parseEnv('sem igual')).toThrow(/linha 1/);
  });

  it('guarda os valores entre aspas simples, para o Compose não ler $ como variável', () => {
    expect(quoteEnv('A', 's3$nha')).toBe("'s3$nha'");
    expect(() => quoteEnv('A', "it's")).toThrow(/aspas simples/);
  });

  it('monta o Compose com as chaves do WAYSTONE_ENV e o .env com imagem e instâncias', () => {
    const project = buildProject({
      template,
      image: 'ghcr.io/dono/waystone-bot:abc123',
      env: 'DISCORD_TOKEN=t\nFOUNDRY_VAMPIRE_SENHA=p$\nFOUNDRY_CLIENT=fake',
      instancesYaml: 'instancias: []\n',
    });

    expect(project.content).toContain(
      '      DISCORD_TOKEN: ${DISCORD_TOKEN}\n      FOUNDRY_VAMPIRE_SENHA: ${FOUNDRY_VAMPIRE_SENHA}',
    );
    expect(project.content).not.toContain('FOUNDRY_CLIENT: ${FOUNDRY_CLIENT}');
    expect(project.environment.split('\n')).toEqual([
      "WAYSTONE_IMAGE='ghcr.io/dono/waystone-bot:abc123'",
      `INSTANCES_BASE64='${Buffer.from('instancias: []\n').toString('base64')}'`,
      "DISCORD_TOKEN='t'",
      "FOUNDRY_VAMPIRE_SENHA='p$'",
    ]);
    expect(project.skipped).toEqual(['FOUNDRY_CLIENT']);
  });
});
