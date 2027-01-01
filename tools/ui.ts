/**
 * Spielt Menü, Karte und Steuerung mit Tastatur, Maus und einem nachgebildeten Gamepad durch
 * und macht Bilder davon: npm run ui -- [--gl] [--size 1280x720] [--out Ordner] [--query course] [--part tastatur|gamepad|editor|teleport|meldung|jagd|voegel|revier|ruhe|himmel|autos|rundflug|aufgaben]
 */
import { mkdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { Page } from 'playwright-core';
import type { App } from '../src/core/app.ts';
import { PAD } from '../src/cat/gamepad.ts';
import { ReportStore } from './lib/reports.ts';
import { gameFlags, parsePositive, parseSize, withGame } from './lib/game.ts';

const { cam: _, frames: __, ...flags } = gameFlags;
const { values } = parseArgs({ options: { ...flags, size: { type: 'string', default: '1280x720' }, part: { type: 'string', multiple: true } } });
/** Ohne Angabe alle nacheinander. Einzeln laufen sie auch gleichzeitig. */
const plays = (part: string) => values.part?.includes(part) ?? true;
const out = values.out ?? 'shots/oberflaeche';
await mkdir(out, { recursive: true });

const failures: string[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => {
  console.log(`${ok ? 'ok    ' : 'FEHLER'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!ok) failures.push(name);
};

async function run(page: Page): Promise<void> {
  // Ein Bild des ganzen Hofs dauert in der Cloud bis zu einer Minute.
  page.setDefaultTimeout(300_000);
  const shot = (name: string) => page.screenshot({ path: join(out, `${name}.png`) });
  /** Wartet auf Bilder des Spiels statt auf die Uhr, denn in der Cloud dauert jedes lange. */
  const frames = (count = 2) =>
    page.evaluate((n) => new Promise<void>((done) => {
      const next = () => (n-- > 0 ? requestAnimationFrame(next) : done());
      next();
    }), count);
  const state = () =>
    page.evaluate(() => {
      const { player, ui, sound } = window.__live!;
      const { position, mode, speed } = player.motion;
      return {
        open: ui.menu.open,
        page: ui.menu.page,
        focus: document.activeElement?.getAttribute('name') || document.activeElement?.textContent?.trim().slice(0, 30),
        x: position.x,
        z: position.z,
        mode,
        speed,
        played: sound.engine.played,
        audio: sound.engine.context.state,
      };
    });
  const until = async (name: string, test: (s: Awaited<ReturnType<typeof state>>) => boolean) => {
    let last = await state();
    for (let i = 0; i < 80 && !test(last); i++) {
      await frames(1);
      last = await state();
    }
    check(name, test(last), last);
    return last;
  };
  const key = async (code: string) => {
    await page.keyboard.press(code);
    await frames();
  };
  const pad = (buttons: number[], axes: number[] = [0, 0, 0, 0]) =>
    page.evaluate(([b, a]) => window.__pad!(b!, a!), [buttons, axes]);
  const tap = async (button: number) => {
    await pad([button]);
    await frames(3);
    await pad([]);
    await frames(3);
  };

  // Der Testparcours beginnt ohne Startbild.
  if (!values.query.includes('course')) await until('Startbild ist offen', (v) => v.open && v.page === 'main' && v.focus === 'Loslaufen');
  if (plays('tastatur')) await keyboard();
  if (plays('gamepad')) await gamepad();
  if (plays('editor')) await editor();
  if (plays('teleport')) await teleport();
  if (plays('meldung')) await report();
  if (plays('jagd')) await hunting();
  if (plays('voegel')) await birds();
  if (plays('revier')) await territory();
  if (plays('ruhe')) await rest();
  if (plays('himmel')) await sky();
  if (plays('autos')) await cars();
  if (plays('rundflug')) await flight();
  // Allein starten: Die anderen Teile überspringen den Anfang der Geschichte.
  if (plays('aufgaben')) await tale();

  /** Kapitel 1 bis zum ersten Umwurf: Szene, Aufgabe, Taste am Gegenstand, Gedanke, Menüseite */
  async function tale() {
    await page.evaluate(() => window.__live!.story!.restart());
    if ((await state()).open) await page.getByRole('button', { name: /laufen$/ }).click();
    const look = () =>
      page.evaluate(() => {
        const { story, mischief, player } = window.__live!;
        const text = (id: string) => {
          const box = document.querySelector<HTMLElement>(id)!;
          return box.checkVisibility({ opacityProperty: true }) ? box.textContent! : '';
        };
        return { scene: story!.scene?.script.id ?? null, tasks: text('#tasks'), act: text('#act'), thought: text('#thought'), goal: text('#goal'), progress: story!.tale.progress, held: mischief!.prey, mode: player.motion.mode };
      });
    const wait = async (name: string, test: (s: Awaited<ReturnType<typeof look>>) => boolean) => {
      for (let i = 0; i < 160 && !test(await look()); i++) await frames(1);
      const last = await look();
      check(name, test(last), last);
    };
    await wait('Die Geschichte beginnt mit einer Szene', (v) => v.scene === 'anfang');
    await page.evaluate(() => {
      const { scene } = window.__live!.story!;
      for (let t = 0; t < 1.4; t += 0.1) scene!.update(0.1, { jump: false, meow: false });
    });
    await frames(6);
    await shot('aufgaben-1-titel');
    await page.evaluate(() => {
      const { scene } = window.__live!.story!;
      for (let t = 0; t < 7.2; t += 0.1) scene!.update(0.1, { jump: false, meow: false });
    });
    await frames(6);
    await shot('aufgaben-2-napf');
    await page.keyboard.press('Space');
    await wait('Die Leertaste überspringt sie', (v) => v.scene === null);
    await wait('Danach steht die erste Aufgabe da', (v) => v.tasks.includes('Gartentisch') && v.goal.includes('Gartentisch'));
    // Auf den Gartentisch gesetzt, vor die Wurst
    await page.evaluate(() => {
      const { player, mischief } = window.__live!;
      const wurst = mischief!.loose.find('wurst-1')!;
      const { x, z } = wurst.placed;
      player.place({ x: x - 0.2, z: z - 0.32, lookAt: { x, z } });
      player.motion.position.y = wurst.y + 0.02;
    });
    await wait('Am Essen steht „Klauen“', (v) => v.act.includes('Klauen'));
    await shot('aufgaben-3-wurst');
    await page.keyboard.press('KeyE');
    await wait('E klaut die Wurst', (v) => v.held === 'wurst' && v.progress.done.includes('klauen'));
    await frames(4);
    await shot('aufgaben-4-geklaut');
    await page.keyboard.press('KeyE');
    await wait('Noch einmal E frisst sie', (v) => v.progress.done.includes('fressen'));
    await page.evaluate(() => window.__live!.player.place({ x: -592.3, z: -505.5, lookAt: { x: -593, z: -505.15 } }));
    await wait('Am Topf steht „Umwerfen“', (v) => v.act.includes('Umwerfen'));
    await shot('aufgaben-5-topf');
    await page.keyboard.press('KeyE');
    await wait('Der Topf fällt und zählt', (v) => v.progress.counts.umwerfen !== undefined || v.progress.done.includes('umwerfen'));
    await frames(6);
    await shot('aufgaben-6-umgeworfen');
    await key('Escape');
    if (!(await state()).open) await key('Escape');
    await page.getByRole('button', { name: 'Aufgaben' }).click();
    await until('Die Seite Aufgaben ist offen', (v) => v.page === 'tasks');
    await frames(2);
    await shot('aufgaben-7-menue');
  }

  async function cars() {
    if ((await state()).open) await key('Enter');
    await until('Ton läuft', (v) => v.audio === 'running');
    // Die Katze sitzt auf der Neuburger Straße, von hinten kommt ein Auto.
    await page.evaluate(() => {
      const { player, traffic } = window.__live!;
      player.place({ x: -537, z: -524.5, lookAt: { x: -560, z: -546 } });
      const { traffic: drive, lanes, kinds } = traffic!.forChecks();
      for (const car of [...drive.cars]) drive.remove(car);
      const behind = (lane: (typeof lanes)[number]) => {
        let best = { far: Infinity, s: 0 };
        for (let i = 0; i + 3 < lane.points.length; i += 2) {
          const [x, z, nx, nz] = lane.points.subarray(i, i + 4) as unknown as [number, number, number, number];
          const far = Math.hypot(x + 537, z + 524.5) + ((nx - x) * 0.73 + (nz - z) * 0.68 > 0 ? 0 : 50);
          if (far < best.far) best = { far, s: (i / 2) * lane.step };
        }
        return { ...best, lane };
      };
      const { lane, s } = lanes.map(behind).sort((a, b) => a.far - b.far)[0]!;
      drive.add(kinds[0]!.build, lane, s - 32);
    });
    await frames(4);
    // Die Fahrt selbst braucht keine Bilder.
    const drive = (seconds: number) => page.evaluate((n) => {
      const { traffic, player } = window.__live!;
      const car = traffic!.near.find(({ body }) => Math.hypot(body.center.x + 537, body.center.z + 524.5) < 60)!.car;
      let least = Infinity;
      for (let t = 0; t < n; t += 1 / 30) {
        traffic!.update(1 / 30);
        const { x, z } = player.motion.position;
        least = Math.min(least, Math.hypot(car.x - x, car.z - z) - car.build.length / 2);
      }
      return { least, speed: car.speed, honks: car.honks, solids: [...player.motion.position] };
    }, seconds);
    const stopped = await drive(5);
    check('Das Auto hält vor der Katze', stopped.speed < 0.05 && stopped.least > 0.8, stopped);
    await frames(4);
    await shot('auto-haelt');
    const honked = await drive(8);
    check('und hupt, wenn sie sitzen bleibt', honked.honks > 0, honked);
    await page.evaluate(() => window.__live!.player.place({ x: -541.5, z: -519, lookAt: { x: -537, z: -524.5 } }));
    await frames(2);
    const gone = await drive(5);
    check('Ist der Weg frei, fährt es weiter', gone.speed > 3, gone);
    await frames(4);
    await shot('auto-faehrt');
  }

  async function flight() {
    const now = () => page.evaluate(() => {
      const { ui, player } = window.__live!;
      const { position } = ui.round.app.camera;
      const { x, y, z } = player.motion.position;
      return { phase: ui.round.flight?.phase ?? null, away: player.away, x, y, z, far: Math.hypot(position.x - x, position.z - z), high: position.y - y, blocked: ui.menu.open };
    });
    const wait = async (name: string, test: (s: Awaited<ReturnType<typeof now>>) => boolean) => {
      let last = await now();
      // In der Cloud zählen die Bilder, auf einem echten Gerät die Sekunden.
      const end = Date.now() + 30_000;
      for (let i = 0; (i < 200 || Date.now() < end) && !test(last); i++) {
        await frames(1);
        last = await now();
      }
      check(name, test(last), last);
      return last;
    };
    /** Spult vor, denn ein ganzer Rundflug dauert hier zu lange. */
    const jump = (meters: number) => page.evaluate((m) => {
      const { flight } = window.__live!.ui.round;
      flight!.meters = m < 0 ? flight!.until + m : m;
    }, meters);
    const before = await now();
    if ((await state()).open) await page.getByRole('button', { name: 'Rundflug' }).click();
    else await key('KeyL');
    await wait('Der Rundflug beginnt bei der Katze', (s) => s.phase === 'rise');
    await frames(20);
    await shot('rundflug-1-aufstieg');
    await wait('Die Kamera erreicht den Rundweg', (s) => s.phase === 'tour' && s.away && s.high > 25);
    await shot('rundflug-2-rundweg');
    for (const [name, meters] of [['maibaum', 570], ['kirche', 1500], ['schule', 2500], ['christuskirche', 3100]] as const) {
      await jump(meters);
      await frames(2);
      // Anhalten, sonst fliegt die Kamera vor dem Laden her.
      await page.evaluate(async () => {
        const { app, flight } = window.__live!.ui.round;
        flight!.held = true;
        await app.prepare(app.camera.position.x, app.camera.position.z, 400);
        flight!.held = false;
      });
      await frames(25);
      await shot(`rundflug-3-${name}`);
    }
    await jump(-5);
    await wait('Der Rückweg beginnt', (s) => s.phase === 'home');
    await wait('Die Kamera landet, und die Katze übernimmt', (s) => s.phase === null && !s.away && s.far < 6);
    const after = await now();
    check('Die Katze steht noch, wo sie war', Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z) < 0.05, { before, after });
    await shot('rundflug-4-gelandet');
    await key('KeyL');
    await wait('L startet den Rundflug', (s) => s.away);
    await key('KeyM');
    check('Die Karte bleibt im Flug zu', !(await state()).open);
    await key('Escape');
    await wait('Esc führt zurück zur Katze', (s) => s.phase === null && s.far < 6);
    check('Esc öffnet dabei nicht das Menü', !(await state()).open);
    await frames(8);
    await page.keyboard.down('KeyW');
    await frames(20);
    await page.keyboard.up('KeyW');
    const walked = await now();
    check('Danach läuft die Katze wieder', Math.hypot(walked.x - after.x, walked.z - after.z) > 0.2, { after, walked });
  }

  async function sky() {
    const now = () => page.evaluate(() => {
      const { cycle: { hour, dark, weather, night }, birds } = window.__live!;
      return { hour, dark, sort: weather.sort, changing: weather.changing, rain: weather.now.rain, lamps: night!.lamps.field.on.value, asleep: birds?.asleep() };
    });
    if ((await state()).open) await key('Enter');
    const start = await now();
    check('Das Spiel beginnt am hellen Abend', start.hour >= 19.5 && start.hour < 19.8 && start.lamps === 0 && !start.asleep, start);
    for (let i = 0; i < 4; i++) await key('KeyN');
    const night = await now();
    check('N stellt die Uhr stundenweise vor, nachts brennen die Laternen und Vögel schlafen', night.hour >= 23 && night.hour < 23.2 && night.lamps === 1 && night.asleep === true, night);
    await shot('himmel-nacht');
    await key('KeyV');
    const cloudy = await now();
    check('V wechselt das Wetter und hält es fest', cloudy.sort === 'wolkig' && !cloudy.changing, cloudy);
    await page.evaluate(() => window.__live!.cycle.setWeather('regen', true));
    await frames(3);
    check('Regen fällt', (await now()).rain > 0.7);
    await shot('himmel-regen');
  }

  async function keyboard() {
    await shot('1-start');
    await key('ArrowDown');
    const s = await state();
    check('Pfeil nach unten wählt Karte', s.focus === 'Karte', s);
    await key('Enter');
    await until('Eingabe öffnet die Karte', (v) => v.page === 'map');
    check('Die Karte erklärt das Teleportieren', await page.locator('.map-help').isVisible());
    await shot('2-karte');
    for (let i = 0; i < 6; i++) await page.keyboard.press('Minus');
    await frames(3);
    await shot('3-karte-weit');
    await key('Escape');
    await until('Esc führt zurück', (v) => v.open && v.page === 'main' && v.focus === 'Karte');
    for (let i = 0; i < 3; i++) await key('ArrowDown');
    await key('Enter');
    await until('Einstellungen öffnen sich', (v) => v.page === 'settings' && v.focus === 'volume');
    await key('ArrowLeft');
    check('Regler ändert die Einstellung', (await page.evaluate(() => localStorage.getItem('karlshuld.einstellungen')))?.includes('"volume":75') ?? false);
    await shot('4-einstellungen');
    await key('Escape');
    await key('ArrowDown');
    await key('Enter');
    await shot('5-steuerung');
    await key('Escape');
    await key('ArrowDown');
    await key('Enter');
    await shot('6-quellen');
    await key('Escape');
    await page.getByRole('button', { name: 'Loslaufen' }).click();
    await until('Klick startet das Spiel', (v) => !v.open);
    await until('Ton läuft', (v) => v.audio === 'running');

    await frames();
    check('Tastenhinweise stehen im Bild', (await page.locator('#keys dl > div').count()) >= 6);
    await shot('7-hinweise');
    await key('KeyT');
    check('T ohne Ziel verweist auf die Karte', (await page.locator('#sent').textContent())?.includes('Karte') ?? false);
    await key('KeyV');
    await key('KeyH');
    check('H blendet die Hinweise aus', await page.locator('#keys').isHidden());
    await key('KeyH');
    check('H zeigt wieder alle Hinweise', (await page.locator('#keys dl > div').count()) === 9);
    const from = await state();
    await page.keyboard.down('KeyW');
    await until('W läuft los', (v) => Math.hypot(v.x - from.x, v.z - from.z) > 0.6 && v.mode === 'ground');
    await until('Pfoten sind zu hören', (v) => v.played.cat > from.played.cat + 2);
    await shot('7-spiel');
    check('Bildrate steht im Bild', await page.locator('#frame-rate').isVisible());
    await page.keyboard.press('KeyF');
    check('F blendet die Bildrate aus', await page.locator('#frame-rate').isHidden());
    await page.keyboard.press('KeyF');
    await page.keyboard.up('KeyW');
    await until('Losgelassen bleibt sie stehen', (v) => v.speed < 0.01);
    const quiet = await state();
    await key('KeyE');
    await until('E miaut', (v) => v.played.cat > quiet.played.cat);
    await key('Space');
    await until('Leertaste springt', (v) => v.mode !== 'ground');
    await until('und sie landet wieder', (v) => v.mode === 'ground');
    await key('Escape');
    await until('Esc öffnet das Menü', (v) => v.open && v.page === 'main');
    await key('Escape');
    await frames(3);
    check('Esc läuft weiter', !(await state()).open);
    await key('KeyM');
    await until('M öffnet die Karte', (v) => v.open && v.page === 'map');
    await key('Escape');
    await frames(3);
    check('Esc schließt die Karte', !(await state()).open);
    await key('Escape');
    await until('Esc öffnet das Menü noch einmal', (v) => v.open && v.page === 'main');
  }

  // Ohne die Tastatur noch einmal zu berühren
  async function gamepad() {
    await tap(PAD.a);
    await until('A läuft weiter', (v) => !v.open);
    const s = await state();
    check('A im Menü lässt die Katze nicht springen', s.mode === 'ground', s);
    const start = await state();
    await pad([], [0, -1, 0, 0]);
    await until('Linker Stick läuft', (v) => Math.hypot(v.x - start.x, v.z - start.z) > 0.6);
    await pad([], [0, -1, 0.6, 0]);
    await frames(6);
    await pad([PAD.rt], [0, -1, 0, 0]);
    await until('Rechter Trigger rennt', (v) => v.speed > 3);
    await pad([]);
    await until('Stick in Ruhe hält an', (v) => v.speed < 0.01);
    await tap(PAD.a);
    await until('A springt', (v) => v.mode !== 'ground' || v.played.cat > start.played.cat);
    await until('und landet', (v) => v.mode === 'ground');
    await tap(PAD.view);
    await until('Ansicht-Knopf öffnet die Karte', (v) => v.open && v.page === 'map');
    await pad([], [1, 0, 0, 0]);
    await frames(5);
    await pad([]);
    await frames();
    await tap(PAD.a);
    await shot('8-karte-gamepad');
    await tap(PAD.b);
    await until('B schließt die Karte', (v) => !v.open);
    check('Ziel wird angezeigt', await page.locator('#goal').isVisible());
    await shot('9-ziel');
    await tap(PAD.menu);
    await until('Menü-Knopf öffnet das Menü', (v) => v.open && v.page === 'main');
    for (let i = 0; i < 4; i++) await tap(PAD.down);
    await tap(PAD.a);
    await until('Steuerkreuz und A öffnen die Einstellungen', (v) => v.page === 'settings');
    const volume = async () => Number(await page.locator('[name="volume"]').inputValue());
    const before = await volume();
    await tap(PAD.right);
    check('Steuerkreuz verstellt den Regler', (await volume()) === before + 5, await volume());
    await shot('10-einstellungen-gamepad');
    await tap(PAD.b);
    for (let i = 0; i < 4; i++) await tap(PAD.down);
    await tap(PAD.a);
    await page.waitForFunction(() => !document.querySelector('#curtain')!.classList.contains('drawn'));
    await until('Zurück nach Hause', (v) => !v.open && Math.hypot(v.x + 592, v.z + 510) < 1);
  }

  /** Gestaltet die Katze mit Maus, Tastatur und Gamepad. */
  async function editor() {
    const cat = () =>
      page.evaluate(() => ({ ...(JSON.parse(localStorage.getItem('karlshuld.katze') ?? '{}') as { color?: string; pattern?: string; eyes?: string; size?: number }), real: window.__live!.player.motion.size }));
    /** Das Fell wird nebenher gemischt. */
    const settle = async () => {
      await page.waitForTimeout(2500);
      await frames(8);
    };
    if (!(await state()).open) await key('Escape');
    await page.getByRole('button', { name: 'Katze gestalten' }).click();
    await until('Der Editor öffnet sich', (v) => v.open && v.page === 'cat');
    await settle();
    await shot('60-editor');
    await page.getByRole('button', { name: 'Siamkatze' }).click();
    const siam = await cat();
    check('Vorlage ist gespeichert', siam.pattern === 'points' && siam.eyes === 'blue', siam);
    await page.locator('[data-look=color]').focus();
    await key('ArrowRight');
    const next = await cat();
    check('Pfeil nach rechts wählt die nächste Farbe', next.color !== siam.color, next);
    await page.locator('input[name=size]').focus();
    for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowRight');
    const big = await cat();
    check('Die Katze wächst bis 125 %', big.size === 125 && big.real === 1.25, big);
    await page.mouse.move(1000, 300);
    await page.mouse.down();
    await page.mouse.move(800, 300, { steps: 4 });
    await page.mouse.up();
    await settle();
    await shot('61-gross-gedreht');
    await page.getByRole('button', { name: 'Zufällige Katze' }).click();
    await settle();
    await shot('62-zufall');
    await tap(PAD.b);
    await until('B führt zurück ins Menü', (v) => v.open && v.page === 'main' && v.focus === 'Katze gestalten');
    await page.getByRole('button', { name: /laufen$/ }).click();
    await until('Das Spiel geht weiter', (v) => !v.open);
    await frames(6);
    await shot('63-im-spiel');
  }

  async function teleport() {
    const goal = () => page.evaluate(() => window.__live!.ui.goal);
    const arrived = async (name: string, test: (v: Awaited<ReturnType<typeof state>>) => boolean) => {
      await page.waitForFunction(() => !document.querySelector('#curtain')!.classList.contains('drawn'));
      const v = await state();
      check(name, !v.open && v.mode === 'ground' && test(v) && (await goal()) === null, { ...v, goal: await goal() });
    };
    if ((await state()).open) await tap(PAD.a);
    const first = { x: -560, z: -440 };
    await page.evaluate((to) => window.__live!.ui.menu.setGoal(to), first);
    await frames();
    await shot('11-ziel-teleportieren');
    await page.keyboard.press('t');
    check('T blendet aus', await page.locator('#curtain.drawn').count() === 1);
    await arrived('und bringt die Katze zum Ziel', (v) => Math.hypot(v.x - first.x, v.z - first.z) < 15);
    await shot('12-teleportiert');
    for (const [name, x, z, reach] of [
      ['Haus', -597.8, -498.2, 20],
      ['Hecke', -590.1, -470.1, 8],
      ['Weiher', -652.2, -243.7, 40],
      ['ausserhalb', -5000, -600, 1600],
    ] as const) {
      await tap(PAD.view);
      await page.evaluate((to) => window.__live!.ui.menu.setGoal(to), { x, z });
      if (name === 'Haus') {
        await shot('13-karte-teleportieren');
        await page.locator('[data-do="travel"]').click();
      } else await tap(PAD.y);
      await arrived(`Ziel ${name}: Katze steht frei daneben`, (v) => Math.hypot(v.x - x, v.z - z) < reach);
      await shot(`14-ziel-${name.toLowerCase()}`);
    }
  }

  /** Fängt eine Maus, die vor der Katze frisst, und legt sie vor die Haustür. */
  async function hunting() {
    if ((await state()).open) await page.getByRole('button', { name: /laufen$/ }).click();
    await until('Spiel läuft', (v) => !v.open);
    const hunt = () =>
      page.evaluate(() => {
        const { hunt, carrying } = window.__live!.hunt!;
        const hint = document.querySelector<HTMLElement>('#hint')!;
        const goal = document.querySelector<HTMLElement>('#goal')!;
        return { voles: hunt.voles.length, carrying, ...hunt.score, gifts: hunt.score.gifts.length, hint: hint.hidden ? '' : hint.textContent!, goal: goal.hidden ? '' : goal.textContent! };
      });
    const wait = async (name: string, test: (s: Awaited<ReturnType<typeof hunt>>) => boolean) => {
      for (let i = 0; i < 80 && !test(await hunt()); i++) await frames(1);
      const last = await hunt();
      check(name, test(last), last);
    };
    await wait('Mäuse wohnen in der Nähe', (v) => v.voles > 0);
    await page.keyboard.down('KeyC');
    await frames(3);
    await page.evaluate(() => {
      const { player, hunt } = window.__live!;
      const { position, yaw } = player.motion;
      const [x, z] = [position.x + Math.sin(yaw), position.z + Math.cos(yaw)];
      hunt!.hunt.voles.length = 1;
      Object.assign(hunt!.hunt.voles[0]!, { home: { x, z }, x, z, yaw, state: 'graze', out: 1, wait: 99, alarm: 0 });
    });
    await wait('Der Hinweis nennt die Leertaste', (v) => v.hint.includes('Leertaste'));
    await shot('30-lauern');
    await page.keyboard.press('Space');
    await wait('Der Satz fängt die Maus', (v) => v.caught === 1 && v.carrying);
    await page.keyboard.up('KeyC');
    await wait('Der Pfeil zeigt zum Napf', (v) => v.goal.includes('Napf'));
    await frames(12);
    await shot('31-tragen');
    await page.evaluate(async () => {
      const { player, hunt } = window.__live!;
      const { x, z } = hunt!.hunt.door;
      player.place({ x: x + 0.3, z: z - 0.3, lookAt: { x, z } });
    });
    await wait('Am Napf steht die Taste', (v) => v.hint.includes('E'));
    await key('KeyE');
    await wait('E legt die Maus an den Napf', (v) => v.brought === 1 && !v.carrying);
    check('Der Spielstand ist gespeichert', (await page.evaluate(() => localStorage.getItem('karlshuld.jagd')))?.includes('"brought":1') ?? false);
    await frames(8);
    await shot('32-abgelegt');
  }

  /** Stellt die Katze neben die Sperlinge und wartet, bis alle aufgeflogen sind und sitzen. */
  async function birds() {
    if ((await state()).open) await page.getByRole('button', { name: /laufen$/ }).click();
    await until('Spiel läuft', (v) => !v.open);
    await page.evaluate(() => {
      const { birds, sound } = window.__live!;
      const { listeners } = birds!;
      const [hear] = listeners;
      const heard: string[] = [];
      listeners.clear();
      // Merkt sich, welche Meldungen der Vögel wirklich einen Ton auslösen.
      listeners.add((event, look, at) => {
        const before = sound.engine.played.ambience;
        hear!(event, look, at);
        if (sound.engine.played.ambience > before) heard.push(event);
      });
      Object.assign(window, { heard });
    });
    const flock = () =>
      page.evaluate(() => {
        const [sparrows] = window.__live!.birds!.flocks;
        return { state: sparrows!.state, alarm: sparrows!.alarm, birds: sparrows!.birds.map((b) => b.state), heard: (window as never as { heard: string[] }).heard };
      });
    const wait = async (name: string, test: (s: Awaited<ReturnType<typeof flock>>) => boolean) => {
      for (let i = 0; i < 160 && !test(await flock()); i++) await frames(1);
      const last = await flock();
      check(name, test(last), last);
    };
    await wait('Sperlinge fressen in der Nähe', (v) => v.birds.every((b) => b === 'feed'));
    await page.evaluate(() => {
      const { player, birds } = window.__live!;
      const { x, z } = birds!.flocks[0]!.birds[0]!;
      const { position } = player.motion;
      const far = Math.hypot(position.x - x, position.z - z);
      player.place({ x: x + ((position.x - x) / far) * 0.5, z: z + ((position.z - z) / far) * 0.5, lookAt: { x, z } });
    });
    await wait('Vor der Katze fliegen sie auf', (v) => v.birds.some((b) => b === 'fly'));
    await shot('40-auffliegen');
    await wait('Flügelschlag ist zu hören', (v) => v.heard.includes('takeoff'));
    await wait('und setzen sich', (v) => v.birds.every((b) => b === 'sit'));
  }

  /** Kratzt mit E an der Linde bei der Garage und sieht auf der Karte nach. */
  async function rest() {
    if ((await state()).open) await page.getByRole('button', { name: /laufen$/ }).click();
    await until('Spiel läuft', (v) => !v.open);
    const look = () =>
      page.evaluate(() => {
        const { rest, sound } = window.__live!;
        const box = document.querySelector<HTMLElement>('#hint')!;
        return { pose: rest!.pose, content: rest!.content, offer: rest!.offer, places: rest!.places.list, hint: box.hidden ? '' : box.textContent!, cat: sound.engine.played.cat, saved: localStorage.getItem('karlshuld.plaetze') };
      });
    /** Lässt die Katze schneller altern, als die Bilder in der Cloud es zulassen. */
    const pass = async (seconds: number) => {
      await page.evaluate((s) => {
        const { player, rest } = window.__live!;
        for (let t = 0; t < s; t += 1 / 30) {
          player.update(1 / 30);
          rest!.update(1 / 30);
        }
      }, seconds);
      await frames(8);
    };
    /** Nächste Stelle rund um den Hof, an der die Katze aus diesem Grund gern läge */
    const goTo = (want: string) =>
      page.evaluate((want) => {
        const { player, rest } = window.__live!;
        const { ground, colliders } = (player as unknown as { app: App }).app;
        for (let far = 1; far < 45; far += 0.5) for (let a = 0; a < 6.28; a += 0.5 / far) {
          const [x, z] = [-586 + Math.sin(a) * far, -500 + Math.cos(a) * far];
          const floor = ground.heightAt(x, z);
          const tops = [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].map(([dx, dz]) => colliders.surfacesBelow(x + dx!, z + dz!, floor + 9, floor + 0.05)[0]);
          const y = want === 'sun' ? floor : (tops[0]?.y ?? 0);
          if (want === 'sun' ? tops.some(Boolean) || ground.footingAt?.(x, z) !== 'grass' : tops.some((t) => !t || t.normal.y < 0.97 || Math.abs(t.y - y) > 0.04) || !['stone', 'wood', 'metal'].includes(tops[0]!.footing) || y < floor + 0.6 || y > floor + 1.9) continue;
          if (rest!.cosy({ x, y, z }) !== 'sun') continue;
          player.place({ x, z, lookAt: { x: x + 1, z: z + 0.4 } });
          player.motion.position.y = y + 0.01;
          return { x, z, up: y - floor };
        }
        return null;
      }, want);
    const lawn = await goTo('sun');
    check('Im Hof gibt es Rasen in der Sonne', lawn !== null);
    await pass(3);
    check('Der Hinweis nennt das Hinlegen', (await look()).hint.includes('Hinlegen'), await look());
    await shot('60-stehen');
    const before = await look();
    await page.keyboard.press('KeyR');
    await frames(2);
    check('R legt die Katze hin', (await look()).pose !== null, await look());
    await pass(1.4);
    await shot('61-treten');
    await pass(9);
    const lies = await look();
    check('Der Platz ist gemerkt', lies.places.length === 1 && lies.saved !== null && lies.content, lies);
    await frames(2);
    check('Sie schnurrt', (await look()).cat > before.cat, await look());
    await shot('62-liegen');
    await pass(22);
    check('Nach einer Weile schläft sie', (await look()).pose === 'sleep', await look());
    await shot('63-schlafen');
    await page.keyboard.down('KeyW');
    await frames(3);
    check('W weckt sie', (await look()).pose === null, await look());
    await page.keyboard.up('KeyW');
    const high = await goTo('high');
    check('Ein erhöhter Platz ist in der Nähe', high !== null);
    console.log(JSON.stringify({ lawn, high }));
    await pass(1);
    await page.keyboard.press('KeyR');
    await frames(2);
    await pass(12);
    await shot('64-oben');
    await pass(16);
    await shot('65-oben-schlafen');
    console.log(JSON.stringify(await look()));
    await page.keyboard.press('KeyM');
    await until('M öffnet die Karte', (v) => v.page === 'map');
    await frames(3);
    await shot('66-karte');
  }

  async function territory() {
    if ((await state()).open) await page.getByRole('button', { name: /laufen$/ }).click();
    await until('Spiel läuft', (v) => !v.open);
    const look = () =>
      page.evaluate(() => {
        const { territory, sound } = window.__live!;
        const text = (id: string) => {
          const box = document.querySelector<HTMLElement>(id)!;
          return box.hidden ? '' : box.textContent!;
        };
        return {
          spot: territory!.spot?.kind ?? null, claws: territory!.claws !== null, guided: territory!.guide !== null, marks: territory!.marks.list,
          hint: text('#hint'), cat: sound.engine.played.cat, saved: localStorage.getItem('karlshuld.revier'),
        };
      });
    const wait = async (name: string, test: (s: Awaited<ReturnType<typeof look>>) => boolean) => {
      for (let i = 0; i < 120 && !test(await look()); i++) await frames(1);
      const last = await look();
      check(name, test(last), last);
    };
    const found = await page.evaluate(() => {
      const { player, territory } = window.__live!;
      const tree = { x: -571.2, z: -492.7 };
      for (let far = 1.2; far > 0.4; far -= 0.05) {
        player.place({ x: tree.x - far * 0.7, z: tree.z - far * 0.7, lookAt: tree });
        if (!territory!.act()) continue;
        territory!.stop();
        return far;
      }
      return null;
    });
    check('Der Stamm ist zu erreichen', found !== null, found);
    await wait('Der Hinweis nennt das Kratzen', (v) => v.hint.includes('Kratzen') && v.spot === 'scratch');
    const before = await look();
    await page.keyboard.press('KeyE');
    await wait('E richtet die Katze auf', (v) => v.claws);
    await frames(6);
    await shot('50-kratzen');
    await wait('Die Stelle ist markiert', (v) => v.marks.length === 1 && v.saved !== null);
    await wait('Die Krallen sind zu hören', (v) => v.cat > before.cat);
    await wait('Danach gehört die Katze wieder dem Spieler', (v) => !v.guided && v.spot === null);
    await shot('51-kratzspur');
    await page.keyboard.press('KeyM');
    await until('M öffnet die Karte', (v) => v.page === 'map');
    await frames(3);
    await shot('52-karte');
  }

  async function report() {
    const panel = page.locator('#report');
    if ((await state()).open) await page.getByRole('button', { name: /laufen$/ }).click();
    await until('Spiel läuft', (v) => !v.open);
    await key('KeyB');
    check('B öffnet die Meldung und nicht das Menü', (await panel.isVisible()) && !(await state()).open);
    const { width, height } = page.viewportSize()!;
    const pins = panel.locator('li');
    const label = (i: number) => pins.nth(i).locator('span').textContent();
    // Boden links vorn, dann nach einer Drehung das Haus
    await page.mouse.click(width * 0.25, height * 0.8);
    await pins.nth(0).waitFor();
    await shot('20-meldung-boden');
    await page.mouse.move(width * 0.3, height * 0.4);
    await page.mouse.down();
    await page.mouse.move(width * 0.3 + 420, height * 0.4, { steps: 4 });
    await page.mouse.up();
    await frames(4);
    await page.mouse.click(width * 0.45, height * 0.4);
    await pins.nth(1).waitFor();
    check('Boden und Gegenstand sind erkannt', Boolean(await label(0)) && Boolean(await label(1)), [await label(0), await label(1)]);
    await page.keyboard.type('Das hier schwebt');
    await shot('21-meldung-zwei-pins');
    await page.keyboard.press('Escape');
    check('Esc führt ins Spiel', !(await panel.isVisible()) && !(await state()).open);
    await frames();
    await key('KeyB');
    check('Der Entwurf bleibt', (await pins.count()) === 2 && (await panel.locator('textarea').inputValue()) === 'Das hier schwebt');
    await page.keyboard.press('Enter');
    await panel.waitFor({ state: 'hidden' });
    await shot('22-meldung-gesendet');
    const saved = new ReportStore(process.env.MELDUNGEN!).list();
    check('Eine Meldung mit zwei Ansichten liegt im Ordner', saved.length === 1 && saved[0]!.views.length === 2 && saved[0]!.pins.length === 2, saved);
    console.log(JSON.stringify(saved[0], null, 1));
    await key('Escape');
    await page.getByRole('button', { name: 'Fehler melden' }).click();
    await page.locator('#reports li img').waitFor();
    await frames(3);
    await shot('23-meldungen');
    await page.getByRole('button', { name: 'Hat sich erledigt' }).click();
    await page.getByRole('button', { name: 'Ist noch da' }).waitFor();
    check('Abhaken steht in der Datei', new ReportStore(process.env.MELDUNGEN!).list()[0]?.status === 'fixed');
    await page.getByRole('button', { name: 'Neue Meldung' }).click();
    await panel.waitFor();
    await frames(3);
    await shot('24-meldung-aus-dem-menue');
    await key('Escape');
    await until('Danach läuft das Spiel', (v) => !v.open);
  }
}

// Probemeldungen gehören nicht in die Ablage des Spiels.
process.env.MELDUNGEN = await mkdtemp(join(tmpdir(), 'meldungen-'));
await withGame(
  { gl: values.gl, live: true, query: { start: '-592,-510,-568,-548', ...Object.fromEntries(new URLSearchParams(values.query)) }, scale: parsePositive('scale', values.scale), ...parseSize(values.size) },
  run,
  // Kopfloses Chromium kennt kein Gamepad, deshalb ein nachgebildetes mit Standardbelegung.
  () => {
    // Die Anfangsszene käme den übrigen Prüfungen in die Quere.
    localStorage.setItem('karlshuld.aufgaben', JSON.stringify({ seen: ['anfang'] }));
    let buttons: number[] = [];
    let axes = [0, 0, 0, 0];
    let connected = false;
    window.__pad = (b, a) => {
      [buttons, axes, connected] = [b, a, true];
    };
    navigator.getGamepads = () =>
      connected
        ? [{
            id: 'Xbox Wireless Controller', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes,
            buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: buttons.includes(i), touched: false, value: Number(buttons.includes(i)) })),
          } as unknown as Gamepad]
        : [];
  },
);
if (failures.length > 0) {
  console.error(`${failures.length} Prüfungen fehlgeschlagen`);
  process.exitCode = 1;
}
