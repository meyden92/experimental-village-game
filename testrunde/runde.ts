/**
 * Große Testrunde: läuft am Stück durch, im Ordner des Klons aufrufen.
 *   node <Pfad>/runde.ts plan.json [--gl]
 * Der Stand (HEAD) gegen main: Bilder, Stufen, Tasten, Bildzeiten. Bei Fehlern oder langsameren Bildern prüft sie die
 * zusammengeführten Pull Requests einzeln nacheinander und nennt den ersten, mit dem es anfängt.
 * Liegt außerhalb des Klons, weil sie ihn auf andere Stände umstellt.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

type View = { name: string; cam?: string; at?: number[]; fov?: number; pr?: number | string; look?: string; /** Bilder bis zur Aufnahme, sonst 40 */ frames?: number };
type Start = { name: string; query?: Record<string, string>; views: View[]; /** Darf langsamer sein, dann ohne Suche nach der Ursache */ slowerOk?: boolean };
type Plan = { base: string; out: string; starts: Start[]; measure: string[]; measureStarts?: Start[]; stages: string[]; keys?: { name: string; keys: string[]; wait: number; /** Start der Katze und Blickpunkt: x, z, x, z */ from?: number[] }[]; slower: number; /** false: keine Suche nach der Ursache */ blame?: boolean; long?: { legs: number; seconds: number }; rides?: { name: string; from: number[]; to: number[] }[]; steady?: string[]; load?: { times: number; mbit: number }; flight?: { fast: number }; street?: { at: number[]; lookAt: number[]; watch: number; short?: boolean }; memory?: string[] };
type Job = { kind: 'views'; start: Start; out: string } | { kind: 'measure'; cams: string[]; start?: Start; frames: number } | { kind: 'ride'; name: string; from: number[]; to: number[] } | { kind: 'steady'; cam: string; seconds: number } | { kind: 'long'; legs: number; seconds: number } | { kind: 'load'; mbit: number } | { kind: 'street'; name: string; at: number[]; lookAt: number[]; watch: number; without: boolean; out: string } | { kind: 'flight'; fast: number; out: string } | { kind: 'live'; name: string; stage: string; keys: string[]; wait: number; from?: number[]; out: string };
type Result = { load?: { local: number; online: number; again: number; mb: number; sharp: number }; errors: { where: string; text: string }[]; times: Record<string, { frame: number; p95: number; gpu: number | null }>; lines?: string[]; failed?: string };

const root = process.cwd();
const self = resolve(process.argv[1]!);
const gl = process.argv.includes('--gl');
const git = (...args: string[]): string => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

if (process.argv[2] === '--job') await job(JSON.parse(readFileSync(process.argv[3]!, 'utf8')) as Job, process.argv[4]!);
else await round(JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as Plan);

/** Ein Start des Spiels. Das Ergebnis steht auch dann in der Datei, wenn der Start scheitert. */
async function job(todo: Job, file: string): Promise<void> {
  const { withGame } = await import(pathToFileURL(join(root, 'tools/lib/game.ts')).href);
  const result: Result = { errors: [], times: {} };
  const save = (): void => writeFileSync(file, JSON.stringify(result));
  let where = 'Start';
  const live = todo.kind === 'live' || todo.kind === 'long' || todo.kind === 'steady' || todo.kind === 'load' || todo.kind === 'flight' || todo.kind === 'street';
  const query = todo.kind === 'measure' ? todo.start?.query : todo.kind === 'views' ? todo.start.query : todo.kind === 'street' ? { stufe: 'mac', ...(todo.without && { ohne: 'autos' }) } : todo.kind === 'live' ? { stufe: todo.stage } : todo.kind === 'long' || todo.kind === 'load' || todo.kind === 'flight' ? { stufe: 'mac', ...(gl && { scale: '0.4' }) } : todo.kind === 'steady' ? { stufe: 'mac', cam: todo.cam } : undefined;
  try {
    await withGame({ gl, live, query, width: gl ? 480 : 1600, height: gl ? 270 : 900, scale: gl ? 1 : 2, uncapped: todo.kind === 'measure' }, async (page: any) => {
      page.setDefaultTimeout(gl ? 1_800_000 : 60_000);
      const note = (text: string): void => { result.errors.push({ where, text: text.slice(0, 400) }); };
      page.on('pageerror', (e: Error) => note(e.message));
      page.on('console', (m: any) => { if (m.type() === 'error' || (m.type() === 'warning' && /webgpu|device|validation|shader|THREE/i.test(m.text()))) note(m.text()); });
      page.on('crash', () => { note('Der Tab ist abgestürzt'); save(); process.exit(1); });
      if (todo.kind === 'long') {
        result.lines = [];
        await page.keyboard.press('Enter');
        await page.waitForTimeout(gl ? 30_000 : 3000);
        for (let leg = 0; leg < todo.legs; leg++) {
          where = `Dauerlauf ${leg + 1}`;
          // Weit auseinander ankommen, dann rennen, während das Wetter wechselt
          await page.evaluate(async ([route, at]: any) => {
                        const i = Math.floor(at * (route.length - 2));
            const [[x, z], [tx, tz]] = [route[i]!, route[i + 1]!] as any;
            await (window as any).__live.ui.travelTo({ x, z, lookAt: { x: tx, z: tz } });
          }, [JSON.parse(readFileSync(join(root, 'data/route.json'), 'utf8')), leg / todo.legs]);
          await page.keyboard.press('v');
          await page.keyboard.down('Shift');
          await page.keyboard.down('w');
          const [weather, ride] = await page.evaluate((seconds: number) => new Promise((done) => {
            const { cycle } = (window as any).__live;
            const times: number[] = [];
            let last = 0;
            const begin = performance.now();
            const next = (now: number): void => {
              if (last) times.push(now - last);
              last = now;
              if (now - begin < seconds * 1000) return void requestAnimationFrame(next);
              times.sort((a, b) => a - b);
              done([String(cycle.weather.sort), { ms: times[times.length >> 1], p95: times[Math.floor(times.length * 0.95)], max: times.at(-1) }]);
            };
            requestAnimationFrame(next);
          }), todo.seconds) as any;
          await page.keyboard.up('w');
          await page.keyboard.up('Shift');
          const { tab, graphics } = memory();
          result.lines.push(`${String(leg + 1).padStart(2)} ${weather.padEnd(10)} Bild ${ride.ms.toFixed(1)}, langsamste 5 % ${ride.p95.toFixed(1)}, höchstens ${ride.max.toFixed(0)} ms, Tab ${tab.toFixed(0)} MB, Grafikprozess ${graphics.toFixed(0)} MB`);
          save();
        }
      } else if (todo.kind === 'load') {
        // Dateien, die bis zum Start da waren, und wann die letzte große Textur kam
        const started = (): Promise<{ ms: number; mb: number }> => page.evaluate(() => {
          const ms = performance.now();
          return { ms, mb: performance.getEntriesByType('resource').reduce((sum, e: any) => sum + e.encodedBodySize, 0) / 1e6 };
        });
        const open = async (): Promise<{ ms: number; mb: number }> => {
          await page.reload({ waitUntil: 'commit', timeout: gl ? 1_800_000 : 400_000 });
          await page.waitForFunction(() => document.querySelector<HTMLElement>('#message')?.hidden, null, { timeout: gl ? 1_800_000 : 400_000 });
          return started();
        };
        where = 'Start vom eigenen Gerät';
        const local = await started();
        where = 'Start über eine Leitung';
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
        const rate = (todo.mbit * 1e6) / 8;
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: rate, uploadThroughput: rate });
        const online = await open();
        // Fertig, wenn zehn Sekunden lang keine Datei mehr dazukam
        const sharp = await page.evaluate(() => new Promise<number>((done) => {
          const last = (): number => Math.max(...performance.getEntriesByType('resource').filter((e) => e.name.includes('.ktx2')).map((e: any) => e.responseEnd), 0);
          const look = (): void => { if (performance.now() - last() > 10_000 || performance.now() > 300_000) done(last()); else setTimeout(look, 1000); };
          look();
        }));
        where = 'Zweiter Besuch';
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
        await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });
        const again = await open();
        result.load = { local: local.ms / 1000, online: online.ms / 1000, again: again.ms / 1000, mb: online.mb, sharp: sharp / 1000 };
      } else if (todo.kind === 'street') {
        result.lines = [];
        where = `Straße ${todo.name}`;
        await page.keyboard.press('Enter');
        await page.evaluate(async ([[x, z], [tx, tz]]: any) => { await (window as any).__live.ui.travelTo({ x, z, lookAt: { x: tx, z: tz } }); }, [todo.at, todo.lookAt]);
        await page.waitForTimeout(gl ? 20_000 : 12_000);
        const count = async (name: string, seconds: number): Promise<void> => {
          result.lines!.push(await page.evaluate(([name, seconds]: any) => new Promise<string>((done) => {
            const times: number[] = [];
            let last = 0;
            const begin = performance.now();
            const next = (now: number): void => {
              if (last) times.push(now - last);
              last = now;
              if (now - begin < seconds * 1000) return void requestAnimationFrame(next);
              times.sort((a, b) => a - b);
              const near = (window as any).__live.traffic?.near.length ?? 0;
              done(`${name.padEnd(26)} Mittel ${(times.reduce((a, b) => a + b, 0) / times.length).toFixed(1)}, Mitte ${times[times.length >> 1]!.toFixed(1)}, langsamste 5 % ${times[Math.floor(times.length * 0.95)]!.toFixed(1)}, höchstens ${times.at(-1)!.toFixed(0)} ms, ${near} Autos nah, Anteil je Achse ${document.querySelector<HTMLElement>('canvas[data-scale]')?.dataset.scale ?? 'fest'}`);
            };
            requestAnimationFrame(next);
          }), [name, seconds]));
          save();
        };
        await count(`${todo.name}, Tag`, 15);
        for (let i = 0; i < todo.watch; i++) {
          await page.screenshot({ path: join(todo.out, `autos-tag-${i}.jpg`), type: 'jpeg', quality: 88 });
          await page.waitForTimeout(6000);
        }
        if (todo.watch > 0 || todo.without) {
          for (let i = 0; i < 4; i++) { await page.keyboard.press('n'); await page.waitForTimeout(1500); }
          await page.waitForTimeout(6000);
          await count(`${todo.name}, Nacht`, 15);
          for (let i = 0; i < Math.ceil(todo.watch / 2); i++) {
            await page.screenshot({ path: join(todo.out, `autos-nacht-${i}.jpg`), type: 'jpeg', quality: 88 });
            await page.waitForTimeout(6000);
          }
        }
      } else if (todo.kind === 'flight') {
        result.lines = [];
        where = 'Rundflug, Start';
        await page.keyboard.press('Enter');
        await page.waitForTimeout(gl ? 30_000 : 8000);
        // Bildabstände in der Seite sammeln, je Abschnitt und mit der Stelle auf dem Weg
        await page.evaluate(() => {
          const w = window as any;
          w.__flug = [];
          let last = 0;
          const next = (now: number): void => {
            const { round } = w.__live.ui;
            const { x, y, z } = round.app.camera.position;
            if (last) w.__flug.push([now - last, round.flight?.phase ?? 'ohne', round.flight?.meters ?? 0, Math.round(x), Math.round(y), Math.round(z)]);
            last = now;
            requestAnimationFrame(next);
          };
          requestAnimationFrame(next);
        });
        type Row = [number, string, number, number, number, number];
        const tell = async (name: string, by: (row: Row) => string): Promise<void> => {
          const rows = await page.evaluate(() => (window as any).__flug.splice(0)) as Row[];
          const parts = Map.groupBy(rows, by);
          result.lines!.push(name);
          for (const [part, list] of parts) {
            const ms = list.map(([t]) => t).sort((a, b) => a - b);
            result.lines!.push(`  ${part.padEnd(16)} Bild ${ms[ms.length >> 1]!.toFixed(1)}, langsamste 5 % ${ms[Math.floor(ms.length * 0.95)]!.toFixed(1)}, höchstens ${ms.at(-1)!.toFixed(0)} ms, über 60 ms ${ms.filter((t) => t > 60).length} von ${ms.length}`);
          }
          const worst = [...rows].sort((a, b) => b[0] - a[0]).slice(0, 6);
          result.lines!.push(`  Längste Bilder: ${worst.map(([t, phase, m, x, y, z]) => `${t.toFixed(0)} ms bei ${phase} ${m.toFixed(0)} m (${x}, ${y}, ${z})`).join('; ')}`);
          save();
        };
        await tell('Vor dem Flug', () => 'Hof');
        const used = (): void => { const { tab, graphics } = memory(); result.lines!.push(`  Tab ${tab.toFixed(0)} MB, Grafikprozess ${graphics.toFixed(0)} MB`); };
        used();
        const phase = (): Promise<string | null> => page.evaluate(() => (window as any).__live.ui.round.flight?.phase ?? null);
        const until = async (test: (p: string | null) => boolean, seconds: number): Promise<void> => {
          const end = Date.now() + seconds * 1000 * (gl ? 100 : 1);
          while (!test(await phase())) {
            if (Date.now() > end) throw new Error(`Der Flug hängt in ${await phase()}`);
            await page.waitForTimeout(250);
          }
        };
        where = 'Rundflug, ganze Runde';
        const place = (): Promise<number[]> => page.evaluate(() => { const { x, z } = (window as any).__live.player.motion.position; return [x, z]; });
        const before = await place();
        await page.keyboard.press('l');
        await until((p) => p !== null, 10);
        // Ohne zweite Runde fliegt schon diese schnell, das spart zwei Minuten.
        const once = todo.fast === 0;
        if (once) {
          await until((p) => p === 'tour', 60);
          await page.keyboard.down('Shift');
        }
        if (gl) {
          await until((p) => p === 'tour', 60);
          await page.evaluate(() => { const { flight } = (window as any).__live.ui.round; flight.meters = flight.until - 20; });
        }
        // Eine Runde bei normalem Tempo, so wie man sie sieht
        await until((p) => p === 'home' || p === null, 400);
        if (once) await page.keyboard.up('Shift');
        await until((p) => p === null, 60);
        await page.screenshot({ path: join(todo.out, 'rundflug-gelandet.jpg'), type: 'jpeg', quality: 88 });
        await tell(once ? 'Rundflug bei 37 m/s' : 'Rundflug bei 17 m/s', ([, p, m]) => (p === 'tour' ? `Weg ab ${Math.floor(m / 500) * 500} m` : p));
        used();
        const after = await place();
        if (Math.hypot(after[0]! - before[0]!, after[1]! - before[1]!) > 0.1) note(`Die Katze steht nach dem Flug woanders: ${before} statt ${after}`);
        where = 'Rundflug, schnell';
        await page.keyboard.press('l');
        await until((p) => p === 'tour', 60);
        if (!once) {
          await page.keyboard.down('Shift');
          await page.waitForTimeout(todo.fast * 1000);
          await page.keyboard.up('Shift');
          await tell('Rundflug mit Umschalttaste, 37 m/s', () => 'schnell');
        }
        where = 'Rundflug, Bilder';
        for (const [name, meters] of [['maibaum', 570], ['st-ludwig', 1500], ['schule', 2500], ['christuskirche', 3100]] as const) {
          await page.evaluate(async (m) => {
            const { round } = (window as any).__live.ui;
            round.flight.meters = m;
            await new Promise((done) => setTimeout(done, 500));
            round.flight.held = true;
            const { x, z } = round.app.camera.position;
            await round.app.prepare(x, z, 400);
            round.flight.held = false;
          }, meters);
          await page.waitForTimeout(3000);
          await page.screenshot({ path: join(todo.out, `rundflug-${name}.jpg`), type: 'jpeg', quality: 88 });
        }
        where = 'Rundflug, Abbruch mit Esc';
        await page.keyboard.press('Escape');
        await until((p) => p === null, 30);
        if (await page.evaluate(() => (window as any).__live.ui.menu.open)) note('Esc hat das Menü geöffnet');
        await page.waitForTimeout(3000);
        await page.keyboard.down('w');
        await page.waitForTimeout(2000);
        await page.keyboard.up('w');
        const walked = await place();
        if (Math.hypot(walked[0]! - after[0]!, walked[1]! - after[1]!) < 0.5) note('Nach dem Abbruch läuft die Katze nicht');
      } else if (todo.kind === 'steady') {
        where = `Ruhig ${todo.cam}`;
        // So wie gespielt wird: erst einpendeln lassen, dann Bildabstände zählen
        await page.waitForTimeout(gl ? 20_000 : 12_000);
        result.lines = [await page.evaluate((seconds: number) => new Promise<string>((done) => {
          const times: number[] = [];
          let last = 0;
          const begin = performance.now();
          const next = (now: number): void => {
            if (last) times.push(now - last);
            last = now;
            if (now - begin < seconds * 1000) return void requestAnimationFrame(next);
            times.sort((a, b) => a - b);
            const mean = times.reduce((a, b) => a + b, 0) / times.length;
            const late = times.filter((ms) => ms > 40).length / times.length;
            done(`${(1000 / mean).toFixed(1)} Bilder/s, ${(late * 100).toFixed(0)} % später als 40 ms, langsamste 5 % ${times[Math.floor(times.length * 0.95)]!.toFixed(1)} ms, Anteil je Achse ${document.querySelector<HTMLElement>('canvas[data-scale]')?.dataset.scale ?? 'fest'}`);
          };
          requestAnimationFrame(next);
        }), todo.seconds)];
      } else if (todo.kind === 'views') {
        for (const view of todo.start.views) {
          where = view.name;
          const at = view.cam ?? { position: view.at!.slice(0, 3), target: view.at!.slice(3, 6), fov: view.fov ?? 60 };
          await page.evaluate(async ([to, n]: any) => (window as any).__game.goTo(to, n), [at, gl ? 4 : (view.frames ?? 40)]);
          const picture = await page.screenshot({ path: join(todo.out, `${view.name}.jpg`), type: 'jpeg', quality: 88 });
          if (picture.length < (gl ? 4_000 : 60_000)) note(`Bild ist fast leer (${picture.length} Byte)`);
        }
      } else if (todo.kind === 'measure') {
        const places: [string, any][] = todo.start
          ? todo.start.views.map((v) => [v.name, v.cam ?? { position: v.at!.slice(0, 3), target: v.at!.slice(3, 6), fov: v.fov ?? 55 }])
          : todo.cams.map((cam) => [cam, cam]);
        for (const [cam, place] of places) {
          where = cam;
          const { frameMs, gpuMs } = await page.evaluate(async ([to, n]: any) => { const game = (window as any).__game; await game.goTo(to, n); return game.measure(n); }, [place, todo.frames]);
          result.times[cam] = { frame: frameMs.median, p95: frameMs.p95, gpu: gpuMs?.median ?? null };
        }
      } else if (todo.kind === 'ride') {
        where = todo.name;
        // Ohne goTo davor, sonst sind die Modelle schon geladen
        result.lines = await page.evaluate(async ([a, b, speed]: any) => {
          const r = await (window as any).__game.ride(0, speed, Math.hypot(b[0] - a[0], b[1] - a[1]) / speed, [a, b]);
          return [`Mitte ${r.frameMs.median.toFixed(1)}, langsamste 5 % ${r.frameMs.p95.toFixed(1)}, höchstens ${r.frameMs.max.toFixed(0)} ms`, ...r.worst.map((w: any) => JSON.stringify(w))];
        }, [todo.from, todo.to, gl ? 60 : 6.5]);
      } else {
        await page.keyboard.press('Enter');
        await page.waitForTimeout(gl ? 60_000 : 5000);
        if (todo.from) {
          await page.evaluate(([x, z, lx, lz]: any) => (window as any).__live.ui.travelTo({ x, z, lookAt: { x: lx, z: lz } }), todo.from);
          await page.waitForTimeout(gl ? 60_000 : 4000);
        }
        for (const key of todo.keys) {
          where = `${todo.name}, Taste ${key}`;
          // „halten Shift“ drückt die Taste, ohne sie loszulassen
          if (key.startsWith('halten ')) await page.keyboard.down(key.slice(7));
          else await page.keyboard.press(key);
          await page.waitForTimeout(todo.wait);
        }
        where = todo.name;
        const picture = await page.screenshot({ path: join(todo.out, `${todo.name}.jpg`), type: 'jpeg', quality: 88 });
        if (picture.length < (gl ? 4_000 : 60_000)) note(`Bild ist fast leer (${picture.length} Byte)`);
      }
    }, () => performance.setResourceTimingBufferSize(20_000));
  } catch (error) {
    // Konsolenfehler meldet withGame am Ende noch einmal, sie stehen schon mit ihrer Stelle in der Liste.
    const text = error instanceof Error ? error.message : String(error);
    if (!text.startsWith('Fehler in der Konsole') || result.errors.length === 0) result.failed = `${where}: ${text.slice(0, 600)}`;
  }
  save();
}

/** Speicher von Tab und Grafikprozess des eigenen Browsers, denn nebenher kann ein anderes Chrome laufen. Wie tools/reload.ts */
function memory(): { tab: number; graphics: number } {
  const all = execFileSync('ps', ['-axo', 'pid=,ppid=,rss=,args='], { encoding: 'utf8', maxBuffer: 2 ** 26 }).split('\n').flatMap((line) => {
    const [, pid, parent, kb, args] = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line) ?? [];
    return args ? [{ pid: Number(pid), parent: Number(parent), mb: Number(kb) / 1024, args }] : [];
  });
  const own = new Set([process.pid]);
  for (let before = 0; before < own.size;) {
    before = own.size;
    for (const { pid, parent } of all) if (own.has(parent)) own.add(pid);
  }
  const most = (type: string): number => Math.max(0, ...all.filter(({ pid, args }) => own.has(pid) && args.includes(`--type=${type}`)).map(({ mb }) => mb));
  return { tab: most('renderer'), graphics: most('gpu-process') };
}

async function round(plan: Plan): Promise<void> {
  const out = resolve(root, plan.out);
  mkdirSync(out, { recursive: true });
  const started = Date.now();
  const said: string[] = [];
  const say = (text: string): void => { said.push(text); console.log(text); writeFileSync(join(out, 'bericht.txt'), said.join('\n')); };
  const state = git('rev-parse', 'HEAD');
  const base = git('rev-parse', plan.base);
  const textures = (): void => { if (!gl) spawnSync('npm', ['run', 'textures'], { cwd: root, stdio: 'ignore' }); };
  const go = (commit: string): void => {
    if (git('rev-parse', 'HEAD') === commit) return;
    git('checkout', '-q', '-f', '--detach', commit);
    textures();
  };
  let count = 0;
  const log = openSync(join(out, 'server.log'), 'a');
  const run = (todo: Job, limit = gl ? 3_600_000 : 150_000): Result => {
    const [input, output] = [join(out, `job-${count}.json`), join(out, `ergebnis-${count++}.json`)];
    writeFileSync(input, JSON.stringify(todo));
    const { status } = spawnSync('node', [self, '--job', input, output, ...(gl ? ['--gl'] : [])], { cwd: root, stdio: ['ignore', log, log], timeout: limit });
    const result: Result = existsSync(output) ? JSON.parse(readFileSync(output, 'utf8')) : { errors: [], times: {}, failed: `abgebrochen (${status ?? 'Zeit abgelaufen'})` };
    rmSync(input, { force: true });
    rmSync(output, { force: true });
    return result;
  };
  const bad = (r: Result): boolean => r.failed !== undefined || r.errors.length > 0;
  const tell = (name: string, r: Result): void => {
    say(`${bad(r) ? 'FEHLER' : 'ok    '} ${name}`);
    if (r.failed) say(`   ${r.failed}`);
    const seen = new Map<string, number>();
    for (const { where, text } of r.errors) seen.set(`${where}: ${text}`, (seen.get(`${where}: ${text}`) ?? 0) + 1);
    for (const [text, n] of [...seen].slice(0, 12)) say(`   ${n}x ${text}`);
  };
  /** Der erste Schritt von main zum Stand, bei dem `test` anschlägt. Halbiert die Strecke. */
  const blame = (test: () => boolean): string => {
    const steps = git('rev-list', '--first-parent', '--reverse', `${base}..${state}`).split('\n').filter(Boolean);
    go(base);
    if (test()) return 'schon in main';
    let [good, wrong] = [-1, steps.length - 1];
    while (wrong - good > 1) {
      const middle = (good + wrong) >> 1;
      go(steps[middle]!);
      if (test()) wrong = middle;
      else good = middle;
    }
    return git('log', '-1', '--format=%h %s', steps[wrong]!);
  };

  try {
    say(`Stand ${state.slice(0, 8)} gegen main ${base.slice(0, 8)}, ${gl ? 'WebGL' : 'WebGPU'}`);
    const jobs: [string, Job][] = [
      ...plan.starts.map((start): [string, Job] => [`Bilder ${start.name}`, { kind: 'views', start, out }]),
      ...plan.stages.map((stage): [string, Job] => [`Stufe ${stage}`, { kind: 'live', name: `stufe-${stage}`, stage, keys: [], wait: 0, out }]),
      ...(plan.keys ?? []).map(({ name, keys, wait, from }): [string, Job] => [`Tasten ${name}`, { kind: 'live', name, stage: 'mac', keys, wait, from, out }]),
    ];
    /** Je Fehlertext nur eine Suche, ein Fehler beim Start trifft sonst jede Prüfung */
    const broken = new Map<string, [string, Job]>();
    for (const [name, todo] of jobs) {
      const result = run(todo);
      tell(name, result);
      const text = result.errors[0]?.text ?? result.failed?.replace(/:\d{4,5}\//g, '/');
      if (text !== undefined && !broken.has(text)) broken.set(text, [name, todo]);
    }

    // Abwechselnd, weil das Gerät beim Messen wärmer und langsamer wird
    const measured: Result[] = [];
    const frames = gl ? 2 : 80;
    const cams = [...plan.measure, ...(plan.measureStarts ?? []).flatMap((start) => start.views.map((v) => v.name))];
    const measureJob = (cam: string): Job => {
      const start = plan.measureStarts?.find((s) => s.views.some((v) => v.name === cam));
      return { kind: 'measure', cams: start ? [] : [cam], ...(start && { start: { ...start, views: start.views.filter((v) => v.name === cam) } }), frames };
    };
    for (const commit of cams.length ? [base, state, state, base] : []) {
      go(commit);
      const all: Result = { errors: [], times: {} };
      for (const todo of [...(plan.measure.length ? [{ kind: 'measure', cams: plan.measure, frames } as Job] : []), ...(plan.measureStarts ?? []).map((start): Job => ({ kind: 'measure', cams: [], start, frames }))]) {
        const r = run(todo);
        all.errors.push(...r.errors);
        Object.assign(all.times, r.times);
        if (r.failed !== undefined) all.failed = r.failed;
      }
      measured.push(all);
    }
    const mean = (cam: string, a: number, b: number, key: 'frame' | 'p95'): number => ((measured[a]!.times[cam]?.[key] ?? NaN) + (measured[b]!.times[cam]?.[key] ?? NaN)) / 2;
    say('\nBildzeit in ms, Mittel aus je zwei Läufen: main, neuer Stand, Unterschied, (langsamste 5 %: main, neu)');
    const slow: string[] = [];
    for (const cam of cams) {
      const [before, after] = [mean(cam, 0, 3, 'frame'), mean(cam, 1, 2, 'frame')];
      say(`   ${cam.padEnd(28)} ${before.toFixed(1)}  ${after.toFixed(1)}  ${(after - before >= 0 ? '+' : '') + (after - before).toFixed(1)}  (${mean(cam, 0, 3, 'p95').toFixed(1)}, ${mean(cam, 1, 2, 'p95').toFixed(1)})`);
      if (after - before > plan.slower && !plan.measureStarts?.some((s) => s.slowerOk && s.views.some((v) => v.name === cam))) slow.push(cam);
    }
    for (const ride of plan.rides ?? []) {
      say(`\nFahrt ${ride.name}`);
      const r = run({ kind: 'ride', ...ride }, gl ? 3_600_000 : 300_000);
      if (bad(r)) tell(`Fahrt ${ride.name}`, r);
      for (const line of r.lines ?? []) say(`   ${line}`);
    }
    if (plan.steady) {
      say('\nLaufendes Spiel an festen Stellen');
      for (const cam of plan.steady) for (const [name, commit] of [['main', base], ['neuer Stand', state]] as const) {
        go(commit);
        const r = run({ kind: 'steady', cam, seconds: 10 });
        say(`   ${cam.padEnd(28)} ${name.padEnd(12)} ${r.lines?.[0] ?? ''}`);
        if (bad(r)) tell(`Ruhig ${cam}, ${name}`, r);
      }
      go(state);
    }
    if (plan.load) {
      say(`\nZeit bis zum Spiel in s. Leitung mit ${plan.load.mbit} Mbit/s, leerer Zwischenspeicher`);
      say(`   ${''.padEnd(12)} vom Gerät  über Leitung  zweiter Besuch  MB bis zum Start  alles scharf nach`);
      const order = [['main', base], ['neuer Stand', state], ['neuer Stand', state], ['main', base]] as const;
      for (const [name, commit] of order.slice(0, plan.load.times * 2)) {
        go(commit);
        const r = run({ kind: 'load', mbit: plan.load.mbit }, gl ? 3_600_000 : 900_000);
        if (r.load) say(`   ${name.padEnd(12)} ${r.load.local.toFixed(1).padStart(9)}  ${r.load.online.toFixed(1).padStart(12)}  ${r.load.again.toFixed(1).padStart(14)}  ${r.load.mb.toFixed(0).padStart(16)}  ${r.load.sharp.toFixed(1).padStart(17)}`);
        if (bad(r)) tell(`Laden, ${name}`, r);
      }
      go(state);
    }
    if (plan.street) {
      go(state);
      say('\nNeuburger Straße im Stand, Bildabstände in ms');
      for (const [name, without, watch] of [['ohne Autos', true, 0], ['mit Autos', false, plan.street.watch], ['ohne Autos', true, 0], ['mit Autos', false, 1]].slice(0, plan.street.short ? 2 : 4) as [string, boolean, number][]) {
        const r = run({ kind: 'street', ...plan.street, name, without, watch, out }, gl ? 7_200_000 : 360_000);
        for (const line of r.lines ?? []) say(`   ${line}`);
        if (bad(r)) tell(`Straße ${name}`, r);
      }
    }
    if (plan.flight) {
      go(state);
      const r = run({ kind: 'flight', ...plan.flight, out }, gl ? 7_200_000 : 720_000);
      say('');
      tell('Rundflug', r);
      for (const line of r.lines ?? []) say(`   ${line}`);
    }
    for (const r of measured) if (bad(r)) tell('Messung', r);

    if (plan.blame !== false) for (const [text, [name, todo]] of broken) {
      const same = (r: Result): boolean => r.errors.some((e) => e.text === text) || (r.failed !== undefined && r.failed.replace(/:\d{4,5}\//g, '/') === text);
      say(`Ursache von „${name}“ (${text.slice(0, 100)}): ${blame(() => same(run(todo)))}`);
    }
    if (slow.length > 0 && !gl && plan.blame !== false) {
      const cam = slow[0]!;
      const limit = mean(cam, 0, 3, 'frame') + plan.slower / 2;
      say(`Langsamer seit: ${blame(() => (run(measureJob(cam)).times[cam]?.frame ?? Infinity) > limit)} (${cam})`);
    }
    if (plan.memory) {
      go(state);
      const own = resolve(self, '../memory.ts');
      for (const [name, commit] of [['neuer Stand', state], ['main', base]] as const) {
        go(commit);
        cpSync(own, join(root, 'tools/memory-runde.ts'));
        const { stdout, status } = spawnSync('node', ['tools/memory-runde.ts', ...plan.memory, ...(gl ? ['--gl'] : [])], { cwd: root, encoding: 'utf8', timeout: gl ? 3_600_000 : 420_000 });
        rmSync(join(root, 'tools/memory-runde.ts'), { force: true });
        say(`\nSpeicher ${name}${status === 0 ? '' : ' (abgebrochen)'}\n${stdout}`);
      }
      go(state);
    }
    if (plan.long) {
      go(state);
      const r = run({ kind: 'long', ...plan.long }, gl ? 3_600_000 : plan.long.legs * (plan.long.seconds + 40) * 1000 + 120_000);
      tell('Dauerlauf mit Wetterwechseln', r);
      for (const line of r.lines ?? []) say(`   ${line}`);
    }
  } finally {
    go(state);
    say(`\nFertig nach ${Math.round((Date.now() - started) / 1000)} s`);
  }
}
