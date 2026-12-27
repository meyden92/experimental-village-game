/**
 * Nimmt kurze Bildfolgen auf, um Bewegung zu beurteilen: node tools/motion.ts [--gl] [--still] [--frames n] [--size 960x540] [--out Ordner] Ansicht...
 * Ansicht: "Name:x,Höhe,z,Zielx,Zielhöhe,Zielz[,Bildwinkel[,Meter je Sekunde nach rechts]]", Höhen über dem Boden.
 * Die Uhr des Spiels geht je Bild um 1/30 s weiter, egal wie lange das Rechnen dauert. Mit --still steht sie: Was dann
 * noch flimmert, ist Bildrauschen. Am Ende steht je Ansicht, wie stark sich die Helligkeit (0 bis 255) je Bild ändert und wie ruckartig.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { gameFlags, parsePositive, parseSize, withGame } from './lib/game.ts';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { ...gameFlags, size: { type: 'string', default: '960x540' }, still: { type: 'boolean', default: false } } });
const views = positionals.map((text) => {
  const [name, numbers = ''] = text.split(':') as [string, string?];
  const [x, h, z, tx, th, tz, fov = 55, speed = 0] = numbers.split(',').map(Number) as [number, number, number, number, number, number, number?, number?];
  if (![x, h, z, tx, th, tz, fov, speed].every(Number.isFinite)) throw new Error(`Ansicht erwartet Name:x,h,z,x,h,z, nicht "${text}"`);
  return { name, position: [x, h, z], target: [tx, th, tz], fov, speed } as const;
});
if (views.length === 0) throw new Error('Keine Ansicht angegeben, siehe Kopf von tools/motion.ts');
const count = parsePositive('frames', values.frames ?? '24');
const out = values.out ?? 'shots/bewegung';
/** Bilder, bis Kacheln, Schatten und zeitliche Glättung stehen */
const SETTLE = 40;
const STEP = values.still ? 0 : 1000 / 30;

await withGame({ gl: values.gl, scale: parsePositive('scale', values.scale), query: Object.fromEntries(new URLSearchParams(values.query)), ...parseSize(values.size) }, async (page) => {
  await page.evaluate(() => {
    let now = performance.now();
    performance.now = () => now;
    addEventListener('takt', (e) => (now += (e as CustomEvent<number>).detail));
  });
  for (const { name, position: [x, h, z], target: [tx, th, tz], fov, speed } of views) {
    mkdirSync(join(out, name), { recursive: true });
    const length = Math.hypot(tx - x, tz - z);
    const draw = (moved: number, frames: number) => {
      const [dx, dz] = [(-(tz - z) / length) * moved, ((tx - x) / length) * moved];
      return page.evaluate(async ([point, n, step]) => {
        for (let i = 0; i < n; i++) {
          dispatchEvent(new CustomEvent('takt', { detail: step }));
          await window.__game!.look({ position: [...point.position], target: [...point.target], fov: point.fov }, 1);
        }
      }, [{ position: [x + dx, h, z + dz] as [number, number, number], target: [tx + dx, th, tz + dz] as [number, number, number], fov }, frames, STEP] as const);
    };
    await draw(0, SETTLE);
    const shots: Buffer[] = [];
    for (let i = 0; i < count; i++) {
      await draw((i * speed) / 30, 1);
      const shot = await page.screenshot();
      writeFileSync(join(out, name, `${String(i).padStart(3, '0')}.png`), shot);
      shots.push(shot);
    }
    const [change, jerk] = await page.evaluate(async (images) => {
      const grays: Float32Array[] = [];
      for (const image of images) {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${image}`)).blob());
        const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
        context.drawImage(bitmap, 0, 0);
        const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
        grays.push(Float32Array.from({ length: data.length / 4 }, (_, i) => data[i * 4]! * 0.3 + data[i * 4 + 1]! * 0.59 + data[i * 4 + 2]! * 0.11));
      }
      let [first, second] = [0, 0];
      for (let k = 2; k < grays.length; k++) {
        const [a, b, c] = [grays[k - 2]!, grays[k - 1]!, grays[k]!];
        for (let i = 0; i < c.length; i++) {
          first += Math.abs(c[i]! - b[i]!);
          second += Math.abs(c[i]! - 2 * b[i]! + a[i]!);
        }
      }
      const samples = Math.max(grays.length - 2, 1) * grays[0]!.length;
      return [first / samples, second / samples] as const;
    }, shots.map((s) => s.toString('base64')));
    console.log(`${name.padEnd(12)} je Bild ${change.toFixed(2)}, ruckartig ${jerk.toFixed(2)}`);
  }
});
