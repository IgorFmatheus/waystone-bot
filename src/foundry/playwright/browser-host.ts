import { chromium, type Browser } from 'playwright';

/**
 * Um Chromium para todas as instâncias; cada instância abre o próprio contexto, isolado dos
 * outros. Se o navegador cair, o próximo pedido abre outro.
 */
export class BrowserHost {
  private browser: Promise<Browser> | undefined;

  constructor(private readonly launch: () => Promise<Browser> = launchChromium) {}

  get(): Promise<Browser> {
    this.browser ??= this.launch().then((browser) => {
      browser.on('disconnected', () => (this.browser = undefined));
      return browser;
    });
    this.browser.catch(() => (this.browser = undefined));
    return this.browser;
  }

  async close(): Promise<void> {
    const browser = await this.browser?.catch(() => undefined);
    this.browser = undefined;
    await browser?.close();
  }
}

function launchChromium(): Promise<Browser> {
  return chromium.launch({
    headless: true,
    args: ['--disable-gpu', '--mute-audio', '--no-first-run', '--disable-extensions'],
  });
}
