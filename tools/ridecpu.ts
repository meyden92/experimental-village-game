/** Wohin geht die Rechenzeit beim Laufen? node ridecpu.ts [Sekunden]: teuerste Funktionen insgesamt und in den langen Bildern */
import { withGame } from './lib/game.ts';
const seconds = Number(process.argv[2] ?? 15);
await withGame({ gl: false, width: 1600, height: 900, scale: 2 }, async (page: any) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  await page.evaluate(() => {
    const app = (window as any).__game.app;
    const log: any[] = ((window as any).__log = []);
    const step = app.step;
    app.step = function (dt: number) { const t = performance.now(); step.call(this, dt); const ms = performance.now() - t; log.push([t, ms]); if (ms > 45) performance.mark(`lang ${ms}`); };
  });
  await cdp.send('Profiler.start');
  const r = await page.evaluate((s: number) => (window as any).__game.ride(300, 6.5, s), seconds);
  const { profile } = await cdp.send('Profiler.stop');
  const { log, origin } = await page.evaluate(() => ({ log: (window as any).__log, origin: performance.now() }));
  const by = new Map<number, any>(profile.nodes.map((n: any) => [n.id, n]));
  const parent = new Map<number, number>();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const label = (n: any) => `${n.callFrame.functionName || '(namenlos)'} ${n.callFrame.url.split('/').slice(-2).join('/').split('?')[0]}:${n.callFrame.lineNumber + 1}`;
  const rideFrames = log.slice(-r.frames);
  const end = profile.endTime / 1000;
  // Profilzeit und Seitenzeit am Ende gleichsetzen
  const shift = origin - end;
  const long = rideFrames.filter(([, ms]: number[]) => ms! > 45);
  const usual = rideFrames.filter(([, ms]: number[]) => ms! <= 45);
  const table = (frames: number[][]) => {
    const own = new Map<string, number>(), all = new Map<string, number>();
    let t = profile.startTime / 1000, f = 0;
    for (let i = 0; i < profile.samples.length; i++) {
      const d = profile.timeDeltas[i] / 1000;
      t += d;
      const at = t + shift;
      while (f < frames.length && at > frames[f]![0]! + frames[f]![1]!) f++;
      if (f >= frames.length || at < frames[f]![0]!) continue;
      let n = by.get(profile.samples[i]);
      own.set(label(n), (own.get(label(n)) ?? 0) + d);
      const seen = new Set<string>();
      for (let id: number | undefined = n.id; id !== undefined; id = parent.get(id)) { const l = label(by.get(id)); if (!seen.has(l)) { seen.add(l); all.set(l, (all.get(l) ?? 0) + d); } }
    }
    const top = (m: Map<string, number>, k: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([l, ms]) => `${(ms / Math.max(frames.length, 1)).toFixed(2)} ms  ${l}`).join('\n');
    return `eigene Zeit je Bild\n${top(own, 25)}\nmit Aufgerufenem\n${top(all, 60)}`;
  };
  console.log(`${r.frames} Bilder, Bild ${r.frameMs.median.toFixed(1)} ms, CPU ${r.cpuMs.median.toFixed(1)}, Ruckler ${r.hitches}, davon lang gerechnet ${long.length}`);
  console.log(`== ${long.length} lange Bilder\n${table(long)}`);
  console.log(`== ${usual.length} übliche Bilder\n${table(usual)}`);
});
