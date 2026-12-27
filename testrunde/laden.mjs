// node laden.mjs <dist> <name> [--gl]   aus dem Klon aufrufen (braucht playwright-core)
// Lädt den Build mit 15 MB/s zweimal im selben frischen Browserprofil, wie ein erster und ein zweiter Besuch.
// stages: Ladestufen in ms, start: erstes Bild in ms, slow: Bilder über 60 ms [Zeitpunkt, Dauer], grosse: wann jede scharfe Textur da war
// Bilder: <name>-1-start.png (noch kleine Texturen erlaubt), <name>-1-spaeter.png (40 s danach, muss scharf sein), dasselbe mit -2-
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(join(process.cwd(), 'package.json'))('playwright-core');
const [dist, name] = process.argv.slice(2);
const gl = process.argv.includes('--gl');
const cloud = existsSync('/opt/pw-browsers/chromium');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png' };
const server = createServer((q, r) => {
  const file = join(dist, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!existsSync(file)) return r.writeHead(404).end();
  // Wie der Caddyfile: Namen mit Prüfsumme bleiben, der Rest wird nachgefragt.
  const etag = `"${statSync(file).size}-${statSync(file).mtimeMs}"`;
  const cache = /\/assets\/|\/packed\/.*ktx2$/.test(file) ? 'max-age=31536000, immutable' : 'no-cache';
  if (q.headers['if-none-match'] === etag) return r.writeHead(304, { etag, 'cache-control': cache }).end();
  r.writeHead(200, { etag, 'content-type': types[extname(file)] ?? 'application/octet-stream', 'content-length': statSync(file).size, 'cache-control': cache });
  createReadStream(file).pipe(r);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const profile = mkdtempSync(join(tmpdir(), 'laden-'));
const browser = await chromium.launchPersistentContext(profile, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: cloud ? 1 : 2, ...(cloud ? { executablePath: '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } : { channel: 'chrome', args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] }) });
try {
 for (const visit of process.argv.includes('--einmal') ? [1] : [1, 2]) {
  const page = await browser.newPage();
  const notes = [];
  page.on('pageerror', (e) => notes.push(`FEHLER ${e.message}`));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/preloaded using|AudioContext/.test(m.text()) && notes.push(`${m.type()} ${m.text().slice(0, 300)}`));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 25, downloadThroughput: 15e6, uploadThroughput: 5e6 });
  await page.addInitScript(() => {
    performance.setResourceTimingBufferSize(5000);
    const seen = (window.__seen = { stages: [], start: 0, slow: [], frames: 0 });
    let last = 0;
    const tick = (t) => {
      const message = document.querySelector('#message');
      const text = message?.hidden ? 'START' : message?.querySelector('p')?.textContent;
      if (text && seen.stages.at(-1)?.[1] !== text) seen.stages.push([Math.round(t), text]);
      if (text === 'START') { seen.start ||= t; seen.frames++; if (last && t - last > 60 && t > seen.start + 1000) seen.slow.push([Math.round(t), Math.round(t - last)]); }
      last = t;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/?${gl ? 'gl&scale=0.15' : ''}`);
  await page.waitForFunction(() => window.__seen.start > 0, null, { timeout: 400_000 });
  await page.screenshot({ path: `${name}-${visit}-start.png` });
  await page.waitForTimeout(cloud ? 5000 : 40_000);
  await page.screenshot({ path: `${name}-${visit}-spaeter.png` });
  const r = await page.evaluate(() => {
    const all = performance.getEntriesByType('resource');
    const start = window.__seen.start;
    const big = all.filter((e) => /packed\/.*ktx2/.test(e.name) && !/\.start\./.test(e.name));
    return { ...window.__seen, start: Math.round(start), mbVorStart: Math.round(all.filter((e) => e.responseEnd && e.responseEnd <= start).reduce((s, e) => s + e.decodedBodySize, 0) / 1e6),
      grosse: big.map((e) => [e.name.split('/').pop().split('.')[0], Math.round(e.responseEnd)]) };
  });
  console.log(`${name} Besuch ${visit}`, JSON.stringify(r), JSON.stringify(notes));
  await page.close();
 }
} finally { await browser.close(); server.close(); rmSync(profile, { recursive: true, force: true }); }
