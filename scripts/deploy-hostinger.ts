/**
 * Deploy do bot no Docker Manager da Hostinger, pela API da VPS. Monta o Compose de
 * `deploy/compose.yaml` com o instances.yaml e as variáveis do secret WAYSTONE_ENV, manda o
 * projeto, espera a ação terminar e confere se o contêiner do bot está rodando.
 *
 * Uso, com as variáveis de ambiente abaixo: `node scripts/deploy-hostinger.ts`
 * - HOSTINGER_API_KEY: token da API da Hostinger (hPanel → Perfil → API)
 * - HOSTINGER_VM_ID: ID da VPS, como 123456 em srv123456.hstgr.cloud
 * - WAYSTONE_IMAGE: imagem publicada, como ghcr.io/dono/waystone-bot:<commit>
 * - WAYSTONE_ENV: o .env de produção, uma variável por linha
 * - INSTANCES_YAML: o conteúdo do instances.yaml de produção
 * - WAYSTONE_PROJECT: nome do projeto no Docker Manager (padrão: waystone)
 */
import { readFileSync } from 'node:fs';

const API = 'https://developers.hostinger.com/api/vps/v1/virtual-machines';
/** Limite da API para o Compose e para as variáveis. */
const MAX_CONTENT = 8192;
/** O Docker Manager recusa variáveis maiores que isso. */
const MAX_VARIABLE = 256;
const MARKER = '      # variáveis do WAYSTONE_ENV';
const INSTANCES_MARKER = "    content: '' # o deploy troca pelo conteúdo do INSTANCES_YAML";
/** Variáveis que o próprio deploy define; no WAYSTONE_ENV, ficam de fora. */
const RESERVED = new Set(['WAYSTONE_IMAGE', 'INSTANCES_FILE', 'FOUNDRY_CLIENT', 'DATABASE_PATH']);
const KEY = /^[A-Z_][A-Z0-9_]*$/;

/** Lê um .env: `CHAVE=valor` por linha, com aspas opcionais, `export` e comentários com #. */
export function parseEnv(text: string): Map<string, string> {
  const vars = new Map<string, string>();
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim().replace(/^export\s+/, '');
    if (!line || line.startsWith('#')) return;
    const eq = line.indexOf('=');
    const key = eq > 0 ? line.slice(0, eq).trim() : '';
    if (!KEY.test(key)) {
      throw new Error(`WAYSTONE_ENV, linha ${String(index + 1)}: use CHAVE=valor.`);
    }
    let value = line.slice(eq + 1).trim();
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.length > 1 && value.endsWith(quote)) {
      value = value.slice(1, -1);
    }
    vars.set(key, value);
  });
  return vars;
}

/**
 * Valor para o .env do Compose entre aspas simples, que o Compose lê ao pé da letra: um `$`
 * numa senha não vira variável.
 */
export function quoteEnv(key: string, value: string): string {
  if (value.includes("'") || /[\r\n]/.test(value)) {
    throw new Error(`O valor de ${key} não pode ter aspas simples nem quebra de linha.`);
  }
  if (value.length > MAX_VARIABLE) {
    throw new Error(
      `O valor de ${key} passa de ${String(MAX_VARIABLE)} caracteres, o limite do Docker Manager.`,
    );
  }
  return `'${value}'`;
}

/**
 * Texto como string do YAML entre aspas duplas, que aceita os escapes do JSON. O `$` dobra
 * para o Compose não ler como variável.
 */
export function composeString(text: string): string {
  return JSON.stringify(text.replaceAll('$', '$$$$'));
}

export interface DeployInput {
  template: string;
  image: string;
  env: string;
  instancesYaml: string;
}

/** O Compose e o .env que vão para a API, com as chaves do WAYSTONE_ENV no serviço do bot. */
export function buildProject(input: DeployInput): {
  content: string;
  environment: string;
  skipped: string[];
} {
  for (const marker of [MARKER, INSTANCES_MARKER]) {
    if (!input.template.includes(marker)) {
      throw new Error(`deploy/compose.yaml perdeu a linha: ${marker.trim()}`);
    }
  }
  const vars = parseEnv(input.env);
  const skipped = [...vars.keys()].filter((key) => RESERVED.has(key));
  const own = [...vars].filter(([key]) => !RESERVED.has(key));
  const all: [string, string][] = [['WAYSTONE_IMAGE', input.image], ...own];
  const environment = all.map(([key, value]) => `${key}=${quoteEnv(key, value)}`).join('\n');
  const content = input.template
    .replace(MARKER, [MARKER, ...own.map(([key]) => `      ${key}: \${${key}}`)].join('\n'))
    // função, para o `$$` do texto não virar padrão de substituição
    .replace(INSTANCES_MARKER, () => `    content: ${composeString(input.instancesYaml)}`);
  for (const [name, text] of [
    ['O Compose', content],
    ['As variáveis', environment],
  ] as const) {
    if (text.length > MAX_CONTENT) {
      throw new Error(`${name} passa do limite de ${String(MAX_CONTENT)} caracteres da API.`);
    }
  }
  return { content, environment, skipped };
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name}.`);
  return value;
}

interface Action {
  id: number;
  state: string;
}

interface Container {
  name: string;
  state: string;
  status: string;
}

async function main() {
  const apiKey = required('HOSTINGER_API_KEY');
  const vm = required('HOSTINGER_VM_ID');
  const project = process.env.WAYSTONE_PROJECT ?? 'waystone';
  const { content, environment, skipped } = buildProject({
    template: readFileSync(new URL('../deploy/compose.yaml', import.meta.url), 'utf8'),
    image: required('WAYSTONE_IMAGE'),
    env: required('WAYSTONE_ENV'),
    instancesYaml: required('INSTANCES_YAML'),
  });
  if (skipped.length > 0) {
    console.warn(`Ignoradas no WAYSTONE_ENV, o deploy as define: ${skipped.join(', ')}`);
  }

  const call = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const response = await fetch(`${API}/${vm}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`${method} ${path}: HTTP ${String(response.status)} ${text.slice(0, 500)}`);
    }
    return JSON.parse(text) as T;
  };
  const sleep = (ms: number) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    });

  console.log(`Mandando o projeto ${project} para a VPS ${vm}...`);
  const action = await call<Action>('POST', '/docker', {
    project_name: project,
    content,
    environment,
  });

  // a ação é assíncrona: baixar a imagem do Playwright leva alguns minutos na primeira vez
  const deadline = Date.now() + 15 * 60_000;
  let state = action.state;
  while (!['success', 'error', 'cancelled'].includes(state)) {
    if (Date.now() > deadline) throw new Error(`A ação ${String(action.id)} não terminou.`);
    await sleep(10_000);
    state = (await call<Action>('GET', `/actions/${String(action.id)}`)).state;
    console.log(`Ação ${String(action.id)}: ${state}`);
  }
  if (state !== 'success') throw new Error(`O deploy terminou em ${state}.`);

  // sucesso da ação não garante o contêiner de pé: confere por um minuto
  for (let attempt = 0; attempt < 6; attempt++) {
    const containers = await call<Container[]>('GET', `/docker/${project}/containers`);
    for (const c of containers) console.log(`${c.name}: ${c.state} (${c.status})`);
    const bot = containers.find((c) => /waystone(?!-data)/.test(c.name));
    if (bot?.state === 'running') {
      console.log('Bot rodando.');
      return;
    }
    await sleep(10_000);
  }
  const logs = await call<unknown>('GET', `/docker/${project}/logs`).catch((e: unknown) => e);
  console.error(JSON.stringify(logs).slice(-4000));
  throw new Error('O contêiner do bot não está rodando. Veja os logs acima ou no Docker Manager.');
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'))) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
