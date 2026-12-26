/**
 * Diagnóstico da etapa 3: conecta numa instância real do Foundry com o cliente do bot, lê
 * uma ficha, faz uma rolagem própria (que só o usuário do bot vê) e mede a memória.
 *
 *   pnpm build && pnpm foundry:diagnose <instância> [ator] [--sem-rolagem]
 *
 * Usa o mesmo .env e instances.yaml do bot. A medição de memória dos processos do Chromium
 * só funciona no Linux, como dentro do contêiner.
 */
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { readInstances } from '../../config/instances.js';
import { GenericAdapter } from '../../systems/core/generic-adapter.js';
import { BrowserHost } from './browser-host.js';
import { PlaywrightFoundryClient } from './playwright-foundry-client.js';

const MB = 1024 * 1024;
const IDLE_MS = 30_000;

function mb(bytes: number): string {
  return `${(bytes / MB).toFixed(0)} MB`;
}

/** Soma a memória proporcional (PSS) dos processos do Chromium, sem contar duas vezes a compartilhada. */
async function chromiumMemory(): Promise<number | undefined> {
  if (process.platform !== 'linux') return undefined;
  let total = 0;
  for (const pid of await readdir('/proc')) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const cmdline = await readFile(`/proc/${pid}/cmdline`, 'utf8');
      if (!/chrom|headless_shell/i.test(cmdline)) continue;
      const rollup = await readFile(`/proc/${pid}/smaps_rollup`, 'utf8');
      const pss = /^Pss:\s+(\d+) kB/m.exec(rollup)?.[1];
      if (pss) total += Number(pss) * 1024;
    } catch {
      // o processo terminou no meio da leitura
    }
  }
  return total;
}

async function report(client: PlaywrightFoundryClient, label: string) {
  const page = client.currentPage();
  const lines = [`Memória ${label}:`];
  if (page) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const { metrics } = await cdp.send('Performance.getMetrics');
    const heap = metrics.find((m) => m.name === 'JSHeapUsedSize')?.value;
    if (heap !== undefined) lines.push(`  heap JS da página: ${mb(heap)}`);
    await cdp.detach();
  }
  const chromium = await chromiumMemory();
  lines.push(
    chromium === undefined
      ? '  processos do Chromium: só no Linux (rode no contêiner para medir)'
      : `  processos do Chromium (PSS): ${mb(chromium)}`,
  );
  lines.push(`  processo Node: ${mb(process.memoryUsage().rss)}`);
  console.log(lines.join('\n'));
}

async function main() {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const args = process.argv.slice(2);
  const skipRoll = args.includes('--sem-rolagem');
  const [instanceId, actorArg] = args.filter((a) => !a.startsWith('--'));
  const instances = await readInstances({
    file: process.env.INSTANCES_FILE ?? './instances.yaml',
    base64: process.env.INSTANCES_BASE64,
  });
  const instance = instances.find((i) => i.id === instanceId);
  if (!instance) {
    const ids = instances.map((i) => i.id).join(', ');
    throw new Error(`Informe uma instância do instances.yaml: ${ids}`);
  }
  const password = process.env[instance.senhaEnv];
  if (!password) throw new Error(`Defina ${instance.senhaEnv} no .env.`);

  const host = new BrowserHost();
  const client = new PlaywrightFoundryClient({
    instanceId: instance.id,
    url: instance.url,
    user: instance.usuario,
    password,
    browser: () => host.get(),
  });
  try {
    let started = Date.now();
    client.start();
    const status = await client.waitUntilOnline(120_000);
    console.log(
      `Conectado em ${String(Date.now() - started)} ms: ${status.worldTitle ?? '?'} ` +
        `(${status.worldId ?? '?'}), sistema ${status.systemId ?? '?'}`,
    );
    await report(client, 'logo após o login');

    const users = await client.listUsers();
    console.log(`${String(users.length)} usuários no mundo`);
    const actorId = actorArg ?? users.find((u) => !u.isGM && u.characterId)?.characterId;
    if (!actorId) {
      console.log('Nenhum jogador com personagem selecionado; informe o ID de um ator.');
      return;
    }

    const adapter = new GenericAdapter(client, status.systemId ?? 'desconhecido');
    started = Date.now();
    const sheet = await adapter.getSheet(actorId);
    console.log(`Ficha lida em ${String(Date.now() - started)} ms: ${sheet.name}`);
    for (const r of sheet.resources) {
      console.log(
        `  ${r.label}: ${String(r.value)}${r.max === undefined ? '' : ` / ${String(r.max)}`}`,
      );
    }
    console.log(`  ${String(sheet.sections.length)} seções de itens`);

    if (!skipRoll) {
      started = Date.now();
      const roll = await adapter.roll(actorId, {
        formula: '1d20',
        mode: 'selfroll',
        flavor: 'Diagnóstico do Waystone',
      });
      console.log(
        `Rolagem própria em ${String(Date.now() - started)} ms: ${roll.formula} = ${String(roll.total)}`,
      );
    }

    console.log(`Aguardando ${String(IDLE_MS / 1000)} s parado para medir de novo...`);
    await new Promise((resolve) => setTimeout(resolve, IDLE_MS));
    await report(client, 'em repouso');
  } finally {
    await client.stop();
    await host.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
