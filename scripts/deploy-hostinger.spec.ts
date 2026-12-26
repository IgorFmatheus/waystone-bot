import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { buildProject, composeString, parseEnv, quoteEnv } from './deploy-hostinger.js';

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

  it('guarda os valores entre aspas simples, dentro do limite do Docker Manager', () => {
    expect(quoteEnv('A', 's3$nha')).toBe("'s3$nha'");
    expect(() => quoteEnv('A', "it's")).toThrow(/aspas simples/);
    expect(() => quoteEnv('A', 'x'.repeat(257))).toThrow(/256 caracteres/);
  });

  it('escreve o texto como string do YAML, com o $ dobrado para o Compose', () => {
    const text = 'senha: "p$s" # ação\n\tfim';

    expect(parse(`v: ${composeString(text)}`)).toEqual({ v: 'senha: "p$$s" # ação\n\tfim' });
  });

  it('monta o Compose com o instances.yaml e as chaves do WAYSTONE_ENV', () => {
    const instancesYaml = "instancias:\n  - id: vampire\n    url: 'https://x/$1'\n";
    const project = buildProject({
      template,
      image: 'ghcr.io/dono/waystone-bot:abc123',
      env: 'DISCORD_TOKEN=t\nFOUNDRY_VAMPIRE_SENHA=p$\nFOUNDRY_CLIENT=fake',
      instancesYaml,
    });
    const compose = parse(project.content) as {
      configs: { instances: { content: string } };
      services: { waystone: { environment: Record<string, string> } };
    };

    expect(compose.configs.instances.content).toBe(instancesYaml.split('$').join('$$'));
    expect(compose.services.waystone.environment).toEqual({
      FOUNDRY_CLIENT: 'playwright',
      DATABASE_PATH: '/app/data/waystone.sqlite',
      INSTANCES_FILE: '/app/instances.yaml',
      DISCORD_TOKEN: '${DISCORD_TOKEN}',
      FOUNDRY_VAMPIRE_SENHA: '${FOUNDRY_VAMPIRE_SENHA}',
    });
    expect(project.environment.split('\n')).toEqual([
      "WAYSTONE_IMAGE='ghcr.io/dono/waystone-bot:abc123'",
      "DISCORD_TOKEN='t'",
      "FOUNDRY_VAMPIRE_SENHA='p$'",
    ]);
    expect(project.skipped).toEqual(['FOUNDRY_CLIENT']);
  });
});
