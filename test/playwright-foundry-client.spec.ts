import { filter, firstValueFrom, take } from 'rxjs';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { WorldOfflineError, type FoundryEvent } from '../src/foundry/foundry-client.js';
import { BrowserHost } from '../src/foundry/playwright/browser-host.js';
import {
  PlaywrightFoundryClient,
  type PlaywrightClientOptions,
} from '../src/foundry/playwright/playwright-foundry-client.js';
import { startFoundryStub, type FoundryStub } from './foundry-stub.js';

interface StubGame {
  game: {
    noCanvas?: boolean;
    actors: { get(id: string): { update(changes: object): Promise<unknown> } };
  };
}

/** Cliente real num Chromium de verdade, contra o Foundry de mentira de foundry-stub.ts. */
describe('PlaywrightFoundryClient', { timeout: 60_000 }, () => {
  const host = new BrowserHost();
  let stub: FoundryStub;
  let client: PlaywrightFoundryClient | undefined;

  beforeAll(async () => {
    stub = await startFoundryStub();
  });

  afterEach(async () => {
    await client?.stop();
    client = undefined;
    stub.setActive(true);
  });

  afterAll(async () => {
    await host.close();
    await stub.close();
  });

  function connect(options: Partial<PlaywrightClientOptions> = {}) {
    client = new PlaywrightFoundryClient({
      instanceId: 'stub',
      url: stub.url,
      user: 'Waystone',
      password: 'segredo',
      browser: () => host.get(),
      timeoutMs: 5_000,
      readyTimeoutMs: 5_000,
      healthIntervalMs: 200,
      retryDelaysMs: [100],
      noWorldDelayMs: 200,
      debounceMs: 100,
      ...options,
    });
    client.start();
    return client;
  }

  it('entra no mundo com o canvas desligado, lê a ficha e rola pelo Foundry', async () => {
    const foundry = connect();

    await expect(foundry.waitUntilOnline(15_000)).resolves.toMatchObject({
      online: true,
      worldId: 'cronicas',
      worldTitle: 'Crônicas do Norte',
      systemId: 'waystone-stub',
    });
    const noCanvas = await foundry
      .currentPage()
      ?.evaluate(() => (globalThis as unknown as StubGame).game.noCanvas);
    expect(noCanvas).toBe(true);
    await expect(foundry.listUsers()).resolves.toContainEqual({
      id: 'u-ana',
      name: 'Ana',
      isGM: false,
      characterId: 'helena',
    });
    await expect(foundry.getActor('helena')).resolves.toMatchObject({
      name: 'Helena',
      ownerUserIds: ['u-ana'],
      system: { attributes: { hp: { value: 7, max: 10 } } },
    });
    await expect(foundry.getTrackedAttributes('character')).resolves.toEqual(['attributes.hp']);

    const chat = firstValueFrom(foundry.events$.pipe(filter((e) => e.type === 'chatMessage')));
    await expect(
      foundry.roll({ actorId: 'helena', formula: '2d6 + 1', mode: 'gmroll' }),
    ).resolves.toMatchObject({ formula: '2d6 + 1', total: 9, chatMessageId: 'msg-1' });
    await expect(chat).resolves.toEqual({
      type: 'chatMessage',
      message: {
        id: 'msg-1',
        authorId: 'bot',
        speakerActorId: 'helena',
        mode: 'gmroll',
        whisper: ['gm'],
        content: '',
        rolls: [],
        fromBot: true,
      },
    });
  });

  it('junta mudanças seguidas na ficha, como as de uma macro, em um só aviso', async () => {
    const foundry = connect();
    await foundry.waitUntilOnline(15_000);
    const updates: FoundryEvent[] = [];
    const subscription = foundry.events$
      .pipe(filter((e) => e.type === 'actorUpdated'))
      .subscribe((e) => updates.push(e));

    await foundry.currentPage()?.evaluate(async () => {
      const actor = (globalThis as unknown as StubGame).game.actors.get('helena');
      for (const hp of [6, 5, 4]) await actor.update({ 'system.attributes.hp.value': hp });
    });
    await new Promise((resolve) => setTimeout(resolve, 400));
    subscription.unsubscribe();

    expect(updates).toEqual([{ type: 'actorUpdated', actorId: 'helena' }]);
    await expect(foundry.getActor('helena')).resolves.toMatchObject({
      system: { attributes: { hp: { value: 4 } } },
    });
  });

  it('fica offline quando o mundo fecha e volta sozinho quando ele abre', async () => {
    const foundry = connect();
    await foundry.waitUntilOnline(15_000);
    const offline = firstValueFrom(
      foundry.events$.pipe(
        filter((e) => e.type === 'status' && !e.status.online),
        take(1),
      ),
    );

    stub.setActive(false);
    await offline;
    await expect(foundry.getActor('helena')).rejects.toBeInstanceOf(WorldOfflineError);
    await expect(foundry.getStatus()).resolves.toMatchObject({
      online: false,
      worldId: 'cronicas',
    });

    stub.setActive(true);
    await expect(foundry.waitUntilOnline(15_000)).resolves.toMatchObject({ online: true });
    await expect(foundry.getActor('helena')).resolves.toMatchObject({ name: 'Helena' });
  });

  it('reinicia a sessão e volta a ficar online', async () => {
    const foundry = connect();
    await foundry.waitUntilOnline(15_000);
    const offline = firstValueFrom(
      foundry.events$.pipe(
        filter((e) => e.type === 'status' && !e.status.online),
        take(1),
      ),
    );

    await foundry.restart();
    await offline;

    await expect(foundry.waitUntilOnline(15_000)).resolves.toMatchObject({ online: true });
    await expect(foundry.getActor('helena')).resolves.toMatchObject({ name: 'Helena' });
  });

  it('espera o mundo abrir quando a instância está no setup', async () => {
    stub.setActive(false);
    const foundry = connect();
    await expect(foundry.getStatus()).resolves.toEqual({ online: false });

    setTimeout(() => {
      stub.setActive(true);
    }, 300);
    await expect(foundry.waitUntilOnline(15_000)).resolves.toMatchObject({ online: true });
  });

  it('explica um login recusado', async () => {
    const foundry = connect({ password: 'errada', timeoutMs: 1_000 });

    await expect(foundry.waitUntilOnline(5_000)).rejects.toThrow(/recusou o login/);
  });

  it('explica um usuário que não existe', async () => {
    const foundry = connect({ user: 'Fantasma' });

    await expect(foundry.waitUntilOnline(5_000)).rejects.toThrow(/não existe neste mundo/);
  });
});
