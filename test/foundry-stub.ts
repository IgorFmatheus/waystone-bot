import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Imitação mínima de uma instância do Foundry v13 para testar o cliente Playwright num
 * Chromium de verdade: tela de login em /join, setup sem mundo em /setup e o jogo em /game,
 * com o pedaço da API que o bot usa. Não reproduz as regras de nenhum sistema.
 */
export interface FoundryStub {
  url: string;
  /** Liga ou desliga o mundo; desligado, /join manda para /setup e quem está no jogo sai. */
  setActive(active: boolean): void;
  close(): Promise<void>;
}

const USERS = [
  { id: 'gm', name: 'Mestre', isGM: true, character: null, password: 'mestre' },
  { id: 'bot', name: 'Waystone', isGM: true, character: null, password: 'segredo' },
  { id: 'u-ana', name: 'Ana', isGM: false, character: 'helena', password: '' },
];

const JOIN = `<!doctype html><html><body>
<form id="join-game-form">
  <select name="userid">
    ${USERS.map((u) => `<option value="${u.id}">${u.name}</option>`).join('')}
  </select>
  <input type="password" name="password">
  <button type="submit" name="join">Entrar</button>
</form>
<div id="notifications"></div>
<script>
  document.getElementById('join-game-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(event.target);
    const response = await fetch('join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userid: form.get('userid'), password: form.get('password') }),
    });
    if (response.ok) location.href = 'game';
    else document.getElementById('notifications').textContent = 'Senha incorreta';
  });
</script>
<img src="ui/logo.webp">
</body></html>`;

const PUBLIC_USERS = USERS.map((u) => ({
  id: u.id,
  name: u.name,
  isGM: u.isGM,
  character: u.character,
}));

const GAME = `<!doctype html><html><body><script>
  const hooks = {};
  window.Hooks = {
    on(name, fn) { (hooks[name] ??= []).push(fn); return 1; },
    callAll(name, ...args) { for (const fn of hooks[name] ?? []) fn(...args); },
  };
  const users = ${JSON.stringify(PUBLIC_USERS)}.map((u) => ({
    ...u, character: u.character ? { id: u.character } : null,
  }));
  function makeActor(data) {
    const actor = {
      ...data,
      documentName: 'Actor',
      items: { contents: [] },
      getRollData() { return {}; },
      async update(changes) {
        for (const [path, value] of Object.entries(changes)) {
          const parts = path.split('.');
          let target = actor;
          for (const part of parts.slice(0, -1)) target = target[part];
          target[parts.at(-1)] = value;
        }
        Hooks.callAll('updateActor', actor, changes);
        return actor;
      },
    };
    return actor;
  }
  const actors = new Map([
    ['helena', makeActor({
      id: 'helena', name: 'Helena', type: 'character', img: 'icons/helena.webp',
      ownership: { default: 0, 'u-ana': 3 },
      system: { attributes: { hp: { value: 7, max: 10 } } },
    })],
  ]);
  window.game = {
    ready: false,
    version: '13.351',
    world: { id: 'cronicas', title: 'Crônicas do Norte' },
    system: { id: 'waystone-stub', version: '1.0.0' },
    noCanvas: localStorage.getItem('core.noCanvas') === 'true',
    socket: { connected: true, on() {} },
    actors: { get: (id) => actors.get(id) },
    users: { contents: users },
  };
  window.TokenDocument = {
    implementation: { getTrackedAttributes: () => ({ bar: [['attributes', 'hp']], value: [] }) },
  };
  window.ChatMessage = { getSpeaker: ({ actor }) => ({ actor: actor.id }) };
  let messages = 0;
  window.Roll = class {
    constructor(formula) { this.formula = formula; }
    async evaluate() {
      this.dice = [];
      let total = 0;
      for (const term of this.formula.split('+').map((t) => t.trim())) {
        const match = /^(\\d+)d(\\d+)$/.exec(term);
        if (match) {
          const results = Array.from({ length: Number(match[1]) }, () => ({ result: 4, active: true }));
          this.dice.push({ expression: term, results });
          total += results.reduce((sum, r) => sum + r.result, 0);
        } else {
          total += Number(term);
        }
      }
      this.total = total;
      return this;
    }
    async toMessage(data, options) {
      const message = {
        id: 'msg-' + ++messages,
        speaker: data.speaker,
        flags: data.flags,
        whisper: options.rollMode === 'publicroll' ? [] : ['gm'],
        blind: options.rollMode === 'blindroll',
        author: { id: 'bot' },
      };
      Hooks.callAll('createChatMessage', message);
      return message;
    }
  };
  setTimeout(() => { game.ready = true; Hooks.callAll('ready'); }, 50);
  // como o Foundry: quando o mundo fecha, quem está no jogo volta para o setup
  setInterval(async () => {
    const response = await fetch('status').catch(() => null);
    const { active } = response ? await response.json() : { active: false };
    if (!active) location.href = 'setup';
  }, 100);
</script></body></html>`;

export async function startFoundryStub(): Promise<FoundryStub> {
  let active = true;
  const server: Server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://stub').pathname;
    const html = (body: string) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(body);
    };
    if (path === '/status') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ active }));
    } else if (path === '/join' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk: Buffer) => (body += chunk.toString()));
      req.on('end', () => {
        const { userid, password } = JSON.parse(body) as { userid: string; password: string };
        const ok = active && USERS.find((u) => u.id === userid)?.password === password;
        res.writeHead(ok ? 200 : 401).end();
      });
    } else if ((path === '/join' || path === '/game') && !active) {
      res.writeHead(302, { location: '/setup' }).end();
    } else if (path === '/join') {
      html(JOIN);
    } else if (path === '/game') {
      html(GAME);
    } else if (path === '/setup') {
      html('<!doctype html><title>Setup</title>');
    } else {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${String(port)}`,
    setActive: (value) => {
      active = value;
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
