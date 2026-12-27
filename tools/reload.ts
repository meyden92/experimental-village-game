/**
 * Lädt das laufende Spiel mehrmals neu, wie Vite nach einem Update, und misst dabei den Speicher von Tab und Grafikprozess:
 * node tools/reload.ts [--gl] [--size 1280x720] [--scale 2] [--times 4] [--out Bild.png]
 */
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { gameFlags, parsePositive, parseSize, withGame } from './lib/game.ts';

const { gl, size: _, ...flags } = gameFlags;
const { values } = parseArgs({ options: { gl, scale: flags.scale, out: flags.out, size: { type: 'string', default: '1280x720' }, times: { type: 'string', default: '4' } } });

const processes = () => execFileSync('ps', ['-axo', 'pid=,ppid=,rss=,args='], { encoding: 'utf8', maxBuffer: 2 ** 26 }).split('\n').flatMap((line) => {
  const [, pid, parent, kb, args] = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line) ?? [];
  return args ? [{ pid: Number(pid), parent: Number(parent), mb: Number(kb) / 1024, args }] : [];
});
/** Nur der eigene Browser zählt, denn nebenher kann ein anderes Chrome laufen. */
function memory(): { tab: number; graphics: number } {
  const all = processes();
  const own = new Set([process.pid]);
  for (let before = 0; before < own.size;) {
    before = own.size;
    for (const { pid, parent } of all) if (own.has(parent)) own.add(pid);
  }
  const most = (type: string) => Math.max(0, ...all.filter(({ pid, args }) => own.has(pid) && args.includes(`--type=${type}`)).map(({ mb }) => mb));
  return { tab: most('renderer'), graphics: most('gpu-process') };
}

await withGame({ gl: values.gl, ...parseSize(values.size), scale: parsePositive('scale', values.scale), live: true }, async (page) => {
  page.setDefaultTimeout(900_000);
  page.on('crash', () => {
    console.log('FEHLER Der Tab ist abgestürzt.');
    process.exit(1);
  });
  let peak = { tab: 0, graphics: 0 };
  const timer = setInterval(() => {
    const now = memory();
    peak = { tab: Math.max(peak.tab, now.tab), graphics: Math.max(peak.graphics, now.graphics) };
  }, 250);
  const report = async (name: string) => {
    await page.waitForFunction(() => document.querySelector<HTMLElement>('#message')?.hidden);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(3000);
    const now = memory();
    console.log(`${name.padEnd(14)} Tab ${now.tab.toFixed(0)} MB (höchstens ${peak.tab.toFixed(0)}), Grafikprozess ${now.graphics.toFixed(0)} MB (höchstens ${peak.graphics.toFixed(0)})`);
    peak = { tab: 0, graphics: 0 };
  };
  await report('Start');
  for (let i = 1; i <= parsePositive('times', values.times); i++) {
    await page.reload();
    await report(`Neu geladen ${i}`);
  }
  clearInterval(timer);
  if (values.out) await page.screenshot({ path: values.out });
});
