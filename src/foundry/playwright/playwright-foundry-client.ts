import { Logger } from '@nestjs/common';
import type { Browser, BrowserContext, Page } from 'playwright';
import { Subject } from 'rxjs';
import {
  ActorNotFoundError,
  SystemRollUnavailableError,
  WorldOfflineError,
  type ActorChanges,
  type ActorData,
  type FoundryClient,
  type FoundryEvent,
  type FoundryUser,
  type RollCommand,
  type RollResult,
  type SheetCapture,
  type SystemRollCommand,
  type WorldStatus,
} from '../foundry-client.js';
import {
  closeSheetInPage,
  installHooks,
  openSheetInPage,
  isHealthy,
  readActor,
  readStatus,
  readTrackedAttributes,
  readUsers,
  rollInPage,
  updateActorInPage,
  wod5eRollInPage,
  type PageEvent,
} from './page-scripts.js';

export interface PlaywrightClientOptions {
  instanceId: string;
  /** Endereço da instância, com o prefixo de rota se houver, como `http://vampire:30004`. */
  url: string;
  user: string;
  password: string;
  browser: () => Promise<Browser>;
  /** Tempo máximo de cada ação na página. */
  timeoutMs?: number;
  /** Tempo máximo para o mundo terminar de carregar depois do login. */
  readyTimeoutMs?: number;
  healthIntervalMs?: number;
  /** Esperas entre tentativas de reconexão; a última se repete. */
  retryDelaysMs?: number[];
  /** Janela para juntar várias mudanças seguidas no mesmo ator em um só evento. */
  debounceMs?: number;
  /** Espera entre tentativas enquanto a instância não tem mundo ativo. */
  noWorldDelayMs?: number;
}

/** Login que não vai dar certo tentando de novo do mesmo jeito: senha ou usuário errado. */
export class FoundryLoginError extends Error {
  override name = 'FoundryLoginError';
}

/** A instância respondeu, mas sem mundo ativo (está no setup). */
class NoActiveWorldError extends Error {
  override name = 'NoActiveWorldError';
}

/** Tipos de arquivo que o bot não precisa: sem eles a sessão gasta menos memória e rede. */
/**
 * Imagens e mídia não carregam, para a sessão gastar menos; as imagens entram só enquanto o
 * bot tira o print de uma ficha. As fontes carregam sempre, porque uma fonte recusada não é
 * pedida de novo, e sem elas os ícones da ficha somem do print.
 */
const BLOCKED = new Set(['image', 'media']);

/** Tamanho da tela da sessão; fichas altas cabem inteiras no print. */
const VIEWPORT = { width: 1280, height: 1000 };

/**
 * Sessão real com uma instância do Foundry: um contexto do Chromium logado como o usuário
 * do bot, com o canvas desligado. Reconecta sozinha quando o mundo fecha, cai ou troca.
 */
export class PlaywrightFoundryClient implements FoundryClient {
  private readonly logger: Logger;
  private readonly events = new Subject<FoundryEvent>();
  readonly events$ = this.events.asObservable();

  private readonly timeoutMs: number;
  private readonly readyTimeoutMs: number;
  private readonly healthIntervalMs: number;
  private readonly retryDelaysMs: number[];
  private readonly debounceMs: number;
  private readonly noWorldDelayMs: number;

  private context: BrowserContext | undefined;
  private page: Page | undefined;
  private status: WorldStatus = { online: false };
  private stopped = true;
  private connecting = false;
  private attempt = 0;
  private lastProblem = '';
  private retryTimer: NodeJS.Timeout | undefined;
  private healthTimer: NodeJS.Timeout | undefined;
  /** Prints de ficha em andamento; enquanto houver, as imagens carregam. */
  private capturing = 0;
  private readonly pending = new Map<string, { timer: NodeJS.Timeout; userId?: string }>();

  constructor(private readonly options: PlaywrightClientOptions) {
    this.logger = new Logger(`Foundry:${options.instanceId}`);
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.readyTimeoutMs = options.readyTimeoutMs ?? 90_000;
    this.healthIntervalMs = options.healthIntervalMs ?? 30_000;
    this.retryDelaysMs = options.retryDelaysMs ?? [5_000, 15_000, 30_000, 60_000];
    this.debounceMs = options.debounceMs ?? 300;
    this.noWorldDelayMs = options.noWorldDelayMs ?? 60_000;
  }

  /** Começa a conectar em segundo plano; não espera o mundo ficar pronto. */
  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    void this.connect();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    for (const { timer } of this.pending.values()) clearTimeout(timer);
    this.pending.clear();
    await this.close();
    this.events.complete();
  }

  /**
   * Fecha a sessão e entra de novo, para liberar a memória que o Foundry acumula. Roda uma vez
   * por dia, fora do horário de jogo; com o mundo fechado, não faz nada.
   */
  async restart(): Promise<void> {
    if (this.stopped || !this.page) return;
    this.logger.log('Reiniciando a sessão, como todo dia');
    await this.drop('reinício diário', true);
  }

  /** Resolve quando o mundo fica online; útil no diagnóstico e nos testes. */
  waitUntilOnline(timeoutMs: number): Promise<WorldStatus> {
    if (this.status.online) return Promise.resolve({ ...this.status });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        subscription.unsubscribe();
        reject(new Error(this.lastProblem || 'O mundo não ficou online a tempo.'));
      }, timeoutMs);
      const subscription = this.events$.subscribe((event) => {
        if (event.type === 'status' && event.status.online) {
          clearTimeout(timer);
          subscription.unsubscribe();
          resolve(event.status);
        }
      });
    });
  }

  /** A página aberta, para medir memória no diagnóstico. */
  currentPage(): Page | undefined {
    return this.page;
  }

  getStatus(): Promise<WorldStatus> {
    return Promise.resolve({ ...this.status });
  }

  async getActor(actorId: string): Promise<ActorData> {
    const actor = await this.call((page) => page.evaluate(readActor, actorId));
    if ('notFound' in actor) throw new ActorNotFoundError(actorId);
    return actor;
  }

  listUsers(): Promise<FoundryUser[]> {
    return this.call((page) => page.evaluate(readUsers));
  }

  getTrackedAttributes(actorType: string): Promise<string[]> {
    return this.call((page) => page.evaluate(readTrackedAttributes, actorType));
  }

  async roll(req: RollCommand): Promise<RollResult> {
    const result = await this.call((page) =>
      page.evaluate(rollInPage, {
        actorId: req.actorId,
        formula: req.formula,
        mode: req.mode,
        ...(req.flavor ? { flavor: req.flavor } : {}),
      }),
    );
    if ('notFound' in result) throw new ActorNotFoundError(req.actorId);
    return result;
  }

  async systemRoll(req: SystemRollCommand): Promise<RollResult> {
    const result = await this.call((page) =>
      page.evaluate(wod5eRollInPage, {
        actorId: req.actorId,
        mode: req.mode,
        title: req.title,
        basicDice: req.basicDice,
        hungerDice: req.hungerDice,
        difficulty: req.difficulty,
        increaseHunger: req.increaseHunger ?? false,
        rerollHunger: req.rerollHunger ?? false,
      }),
    );
    if ('notFound' in result) throw new ActorNotFoundError(req.actorId);
    if ('unsupported' in result) throw new SystemRollUnavailableError(req.system);
    return result;
  }

  async updateActor(actorId: string, changes: ActorChanges): Promise<void> {
    const result = await this.call((page) =>
      page.evaluate(updateActorInPage, { actorId, changes }),
    );
    if ('notFound' in result) throw new ActorNotFoundError(actorId);
  }

  async sheetImage(actorId: string, tab?: string): Promise<SheetCapture> {
    return this.call(async (page) => {
      this.capturing += 1;
      try {
        const opened = await page.evaluate(openSheetInPage, { actorId, ...(tab ? { tab } : {}) });
        if ('notFound' in opened) throw new ActorNotFoundError(actorId);
        const png = await page
          .locator(`[id="${opened.elementId}"]`)
          .screenshot({ type: 'png', animations: 'disabled' });
        return {
          png,
          tabs: opened.tabs,
          ...(opened.active ? { active: opened.active } : {}),
        };
      } finally {
        this.capturing -= 1;
        await page.evaluate(closeSheetInPage, actorId).catch(() => undefined);
      }
    });
  }

  private blocks(resourceType: string): boolean {
    if (resourceType === 'image' && this.capturing > 0) return false;
    return BLOCKED.has(resourceType);
  }

  private async call<R>(run: (page: Page) => Promise<R>): Promise<R> {
    const page = this.page;
    if (!page || !this.status.online) throw new WorldOfflineError();
    try {
      return await withTimeout(run(page), this.timeoutMs, 'O Foundry demorou demais');
    } catch (error) {
      if (page.isClosed()) throw new WorldOfflineError();
      throw error;
    }
  }

  private async connect(): Promise<void> {
    if (this.stopped || this.connecting) return;
    this.connecting = true;
    try {
      await this.open();
      this.attempt = 0;
      this.lastProblem = '';
      this.logger.log(`Conectado ao mundo ${this.status.worldTitle ?? '?'}`);
      this.events.next({ type: 'status', status: { ...this.status } });
    } catch (error) {
      await this.close();
      this.scheduleRetry(error);
    } finally {
      this.connecting = false;
    }
  }

  private async open(): Promise<void> {
    const browser = await this.options.browser();
    const context = await browser.newContext({ serviceWorkers: 'block', viewport: VIEWPORT });
    this.context = context;
    // o canvas é uma configuração do cliente, guardada no localStorage
    await context.addInitScript(() => {
      localStorage.setItem('core.noCanvas', 'true');
    });
    await context.route('**/*', (route) =>
      this.blocks(route.request().resourceType()) ? route.abort() : route.continue(),
    );
    const page = await context.newPage();
    page.setDefaultTimeout(this.timeoutMs);
    await page.exposeFunction('__waystoneEmit', (event: PageEvent) => {
      this.onPageEvent(event);
    });

    await page.goto(this.route('join'));
    if (!pathEndsWith(page.url(), '/join')) throw new NoActiveWorldError();
    await this.login(page);
    await page.waitForFunction(() => (globalThis as { game?: { ready?: boolean } }).game?.ready, {
      timeout: this.readyTimeoutMs,
    });
    this.status = await page.evaluate(readStatus);
    await page.evaluate(installHooks);

    page.on('close', () => void this.drop('a página fechou'));
    page.on('crash', () => void this.drop('a página travou'));
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame() && !pathEndsWith(frame.url(), '/game')) {
        void this.drop('o mundo foi fechado ou trocado');
      }
    });
    this.page = page;
    this.healthTimer = setInterval(() => void this.checkHealth(), this.healthIntervalMs);
    this.healthTimer.unref();
  }

  private async login(page: Page): Promise<void> {
    const select = page.locator('select[name="userid"]');
    const option = await select.evaluate((el, name) => {
      const select = el as unknown as {
        options: ArrayLike<{ text: string; value: string; disabled: boolean }>;
      };
      const found = Array.from(select.options).find((o) => o.text.trim() === name);
      return found ? { value: found.value, disabled: found.disabled } : null;
    }, this.options.user);
    if (!option) {
      throw new FoundryLoginError(`O usuário ${this.options.user} não existe neste mundo.`);
    }
    if (option.disabled) {
      throw new FoundryLoginError(
        `O usuário ${this.options.user} já está conectado em outra sessão.`,
      );
    }
    await select.selectOption(option.value);
    await page.locator('input[name="password"]').fill(this.options.password);
    await page.locator('button[name="join"]').click();
    try {
      await page.waitForURL((url) => url.pathname.endsWith('/game'), {
        timeout: this.timeoutMs,
      });
    } catch {
      throw new FoundryLoginError(
        `O Foundry recusou o login de ${this.options.user}; confira a senha.`,
      );
    }
  }

  private onPageEvent(event: PageEvent): void {
    switch (event.type) {
      case 'actorUpdated': {
        // macros e módulos costumam mudar a mesma ficha várias vezes seguidas
        const previous = this.pending.get(event.actorId);
        clearTimeout(previous?.timer);
        const userId = event.userId ?? previous?.userId;
        const timer = setTimeout(() => {
          this.pending.delete(event.actorId);
          this.events.next({
            type: 'actorUpdated',
            actorId: event.actorId,
            ...(userId ? { userId } : {}),
          });
        }, this.debounceMs);
        this.pending.set(event.actorId, { timer, ...(userId ? { userId } : {}) });
        break;
      }
      case 'disconnected':
        void this.drop('o Foundry desconectou');
        break;
      default:
        this.events.next(event);
    }
  }

  private async checkHealth(): Promise<void> {
    const page = this.page;
    if (!page) return;
    const healthy = await withTimeout(page.evaluate(isHealthy), this.timeoutMs, 'timeout').catch(
      () => false,
    );
    if (!healthy) await this.drop('o health check falhou');
  }

  private async drop(reason: string, planned = false): Promise<void> {
    if (!this.page) return;
    this.page = undefined;
    if (!planned) this.logger.warn(`Sessão perdida: ${reason}. Tentando de novo.`);
    this.lastProblem = reason;
    this.status = { ...this.status, online: false };
    this.events.next({ type: 'status', status: { ...this.status } });
    await this.close();
    if (!this.stopped) this.scheduleRetry(new Error(reason), 0);
  }

  private scheduleRetry(error: unknown, delayOverride?: number): void {
    if (this.stopped) return;
    const problem = error instanceof Error ? error.message : String(error);
    const noWorld = error instanceof NoActiveWorldError;
    const delay =
      delayOverride ??
      (noWorld
        ? this.noWorldDelayMs
        : (this.retryDelaysMs[Math.min(this.attempt, this.retryDelaysMs.length - 1)] ?? 60_000));
    this.attempt += 1;
    const message = noWorld ? 'Nenhum mundo ativo na instância' : problem;
    // só avisa quando o problema muda, para não encher o log a cada tentativa
    if (message !== this.lastProblem) {
      if (error instanceof FoundryLoginError || !noWorld) this.logger.warn(message);
      else this.logger.log(message);
      this.lastProblem = message;
    }
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => void this.connect(), delay);
    this.retryTimer.unref();
  }

  private async close(): Promise<void> {
    clearInterval(this.healthTimer);
    this.healthTimer = undefined;
    const context = this.context;
    this.context = undefined;
    this.page = undefined;
    await context?.close().catch(() => undefined);
  }

  private route(path: string): string {
    const base = this.options.url.endsWith('/') ? this.options.url : `${this.options.url}/`;
    return new URL(path, base).href;
  }
}

function pathEndsWith(url: string, suffix: string): boolean {
  return new URL(url).pathname.replace(/\/$/, '').endsWith(suffix);
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(message));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    clearTimeout(timer);
  });
}
