import { existsSync } from 'node:fs';
import { chromium, type Page } from 'playwright-core';
import { createServer } from 'vite';

/**
 * Ohne Grafikkarte dauert ein Bild Sekunden. Liefe die echte Uhr weiter, spränge der Wind von Bild zu Bild.
 * Darum vergeht dort je Bild so viel Zeit wie im Spiel, und was im Spiel verwischt, verwischt auch auf dem Prüfbild.
 */
export async function slowClock(page: Page): Promise<void> {
  if (hasGraphicsCard) return;
  await page.evaluate(() => {
    let now = performance.now();
    performance.now = () => now;
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => request(() => callback((now += 1000 / 60)));
  });
}

export interface GameOptions {
  gl: boolean;
  width: number;
  height: number;
  scale: number;
  /** Bildschirmfrequenz ignorieren, um die echte Bildrate zu messen */
  uncapped?: boolean;
  /** Normaler Spielbetrieb mit Menü und Ton statt Bild für Bild */
  live?: boolean;
  /** weitere Schalter für die Adresszeile */
  query?: Record<string, string>;
}

/** Browser der Cloud-Container. Fehlt er, wird das installierte Chrome genommen. */
const CLOUD_CHROMIUM = '/opt/pw-browsers/chromium';
/** In der Cloud rechnet der Prozessor die Bilder. */
export const hasGraphicsCard = !existsSync(CLOUD_CHROMIUM);
const START_TIMEOUT = 600_000;

/**
 * Startet Server und Browser, öffnet das Spiel und räumt danach auf. Ohne `live` zeichnet es nur
 * auf Anforderung. `prepare` läuft in der Seite, bevor das Spiel lädt.
 */
export async function withGame<T>(options: GameOptions, run: (page: Page) => Promise<T>, prepare?: () => void): Promise<T> {
  const cloud = !hasGraphicsCard;
  const server = await createServer({
    logLevel: 'warn',
    // Eigener Lauf: kein Neuladen, wenn nebenher Dateien geändert werden.
    server: { port: 0, host: '127.0.0.1', hmr: false, watch: { ignored: ['**'] } },
  });
  try {
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Vite hat keinen Port geöffnet');

    const args = ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'];
    if (cloud) args.push('--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader');
    if (options.uncapped) args.push('--disable-frame-rate-limit', '--disable-gpu-vsync');
    const browser = await chromium.launch({
      ...(cloud ? { executablePath: CLOUD_CHROMIUM } : { channel: 'chrome' }),
      args,
    });
    try {
      const page = await browser.newPage({
        viewport: { width: options.width, height: options.height },
        deviceScaleFactor: options.scale,
      });
      if (prepare) await page.addInitScript(prepare);
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
        else if (m.type() === 'warning' && !/GPU stall due to ReadPixels|AudioContext was not allowed to start|preloaded using link preload but not used/.test(m.text())) console.warn(`Warnung: ${m.text()}`);
      });
      const query = new URLSearchParams({ ...options.query, ...(!options.live && { manual: '' }), pr: String(options.scale) });
      if (options.gl) query.set('gl', '');
      await page.goto(`http://127.0.0.1:${address.port}/?${query}`);
      await page.waitForFunction(() => window.__game ?? window.__gameError ?? document.querySelector<HTMLElement>('#message')?.hidden, null, { timeout: START_TIMEOUT }).catch(async (error: unknown) => {
        const stage = await page.evaluate(() => document.querySelector('#message')?.textContent?.trim());
        throw new Error(`Spiel lädt noch: ${stage}`, { cause: error });
      });
      const failure = await page.evaluate(() => window.__gameError);
      if (failure) throw new Error(`Spiel startet nicht: ${failure}`);

      const result = await run(page);
      if (errors.length > 0) throw new Error(`Fehler in der Konsole:\n${errors.join('\n')}`);
      return result;
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}

/** Gemeinsame Schalter von shot und measure. */
export const gameFlags = {
  cam: { type: 'string', multiple: true },
  gl: { type: 'boolean', default: false },
  size: { type: 'string', default: '1600x900' },
  scale: { type: 'string', default: '1' },
  frames: { type: 'string' },
  /** weitere Schalter der Adresszeile, z. B. --query scale=0.5 */
  query: { type: 'string', default: '' },
  out: { type: 'string' },
} as const;

export function parseSize(text: string): { width: number; height: number } {
  const match = /^(\d+)x(\d+)$/.exec(text);
  if (!match) throw new Error(`--size erwartet Breite x Höhe, z. B. 1600x900, nicht "${text}"`);
  return { width: Number(match[1]), height: Number(match[2]) };
}

export function parsePositive(name: string, text: string): number {
  const value = Number(text);
  if (!(value > 0)) throw new Error(`--${name} erwartet eine positive Zahl, nicht "${text}"`);
  return value;
}
