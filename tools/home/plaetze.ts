/**
 * Sucht die Startplätze neuer Spieler: node tools/home/plaetze.ts [id,id]
 * Rund um jeden Ort aus data/startorte.json findet es freien Boden für Katze, Napf und Spuren, einen gedeckten Tisch,
 * umwerfbare Töpfe und eine Richtung mit freier Sicht für die Kamera, und schreibt data/startplaetze.json.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Home } from '../../src/home/index.ts';
import type { TileProps } from '../../src/props/format.ts';
import { dress, TRAITS } from '../../src/props/loose.ts';
import { hasGraphicsCard, parseSize, withGame } from '../lib/game.ts';

interface Around { id: string; x: number; z: number }
const OUT = 'data/startplaetze.json';
const only = process.argv[2]?.split(',');
const around = (JSON.parse(readFileSync('data/startorte.json', 'utf8')) as Around[]).filter(({ id }) => !only || only.includes(id));
const found = new Map<string, Home>((existsSync(OUT) ? (JSON.parse(readFileSync(OUT, 'utf8')) as Home[]) : []).map((home) => [home.id, home]));

const items = readdirSync('public/props').filter((file) => /^-?\d+_-?\d+\.json$/.test(file)).flatMap((file) => {
  const { models, items: rows } = JSON.parse(readFileSync(`public/props/${file}`, 'utf8')) as TileProps;
  return rows.map(([model, x, z, yaw, , scale = 1]) => ({ model: models[model]!, x, z, yaw: (yaw * Math.PI) / 180, scale, length: 1, color: null, span: 0 }));
});
const tables = items.flatMap((item) => dress(item).filter(({ model }) => TRAITS[model]?.mouth === 'food').slice(0, 1).map(({ x, z }) => [x, z] as [number, number]));
const pots = items.filter(({ model }) => TRAITS[model] && !TRAITS[model].mouth).map(({ x, z }) => [x, z] as [number, number]);

await withGame({ gl: !hasGraphicsCard, scale: 1, ...parseSize('320x200') }, async (page) => {
  for (const place of around) {
    const near = (list: [number, number][], reach: number) => list.filter(([x, z]) => Math.hypot(x - place.x, z - place.z) < reach);
    const home = await page.evaluate(async ({ place, tables, pots }) => {
      type Spot = [number, number];
      const { app } = window.__game!;
      const load = (path: string) => import(/* @vite-ignore */ path);
      const { spotsOf } = (await load('/src/world/spots.ts')) as typeof import('../../src/world/spots.ts');
      const Vector3 = app.camera.position.constructor as new () => typeof app.camera.position;
      await app.prepare(place.x, place.z, 150);
      const spots = spotsOf(app);
      const round = (v: number) => Math.round(v * 100) / 100;
      const paved = (x: number, z: number) => spots.kind(x, z) === 'hard';
      const free = (x: number, z: number, radius: number) => spots.kind(x, z) !== null && spots.kind(x, z) !== 'field' && spots.dry(x, z) && spots.flat(x, z, 0.12) && spots.clear(x, z, radius);
      const far = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      const ring = function* (from: number, to: number, step: number): Generator<Spot> {
        for (let r = from; r <= to; r += step) for (let i = 0; i < Math.ceil(r * 2) + 4; i++) {
          const angle = (i / (Math.ceil(r * 2) + 4)) * Math.PI * 2 + r;
          yield [Math.sin(angle) * r, Math.cos(angle) * r];
        }
      };
      const ground = (x: number, z: number) => app.ground.heightAt(x, z);
      const at = new Vector3();
      /** Freie Sicht von a nach b, Höhen über dem Boden */
      const sees = (a: Spot, ya: number, b: Spot, yb: number) => {
        const [from, to] = [ground(...a) + ya, ground(...b) + yb];
        const steps = Math.ceil(far(a, b) / 0.3);
        for (let i = 1; i < steps; i++) {
          const t = i / steps;
          const [x, z] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          const y = from + (to - from) * t;
          if (app.colliders.overlaps(at.set(x, y, z), 0.15)) return false;
          if (y - ground(x, z) < 2.5 && spots.overgrown(x, z)) return false;
          if (spots.crowns(x, z, 6).some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 0.3 && y - ground(x, z) < c.h)) return false;
        }
        return true;
      };
      const off = ([x, z]: Spot, angle: number, d: number): Spot => [x + Math.sin(angle) * d, z + Math.cos(angle) * d];
      /** Richtung, aus der man den Punkt gut sieht: Weite und Höhe der Kamera, am liebsten nah an `wish` */
      const viewOf = (spot: Spot, lenses: [number, number][], target: number, wish: number) => {
        const angles = Array.from({ length: 24 }, (_, i) => (i / 24) * Math.PI * 2);
        const turn = (a: number) => Math.abs(Math.atan2(Math.sin(a - wish), Math.cos(a - wish)));
        return angles.sort((a, b) => turn(a) - turn(b)).find((a) => lenses.every(([d, h]) => sees(off(spot, a, d), h, spot, target)));
      };
      const facing = (from: Spot, to: Spot) => Math.atan2(to[0] - from[0], to[1] - from[1]);

      let best: { home: unknown; worth: number } | null = null;
      let tried = 0;
      for (const [dx, dz] of ring(0, 48, 2)) {
        const cat: Spot = [place.x + dx, place.z + dz];
        if (!free(...cat, 0.9)) continue;
        if (++tried > 160) break;
        const open = viewOf(cat, [[16, 11], [5, 2.2]], 0.3, facing(cat, [place.x, place.z]) + Math.PI);
        if (open === undefined) continue;
        // Die Katze schaut schräg an der Kamera vorbei, der Napf steht vor ihr.
        const bowl = [0.5, -0.5, 0.9, -0.9].map((turn) => off(cat, open + turn, 1.3)).find((spot) => free(...spot, 0.35) && paved(...spot) === paved(...cat));
        if (!bowl) continue;
        const trail: Spot[] = [];
        for (const [from, to] of [[5, 11], [9, 18], [14, 28]] as const) {
          const spots = [...ring(from, to, 1)].map(([x, z]): Spot => [cat[0] + x, cat[1] + z]).filter((spot) => free(...spot, 0.5) && trail.every((t) => far(t, spot) > 4.5));
          const spot = spots.find((s) => paved(...s) && sees(off(s, open, 2.5), 1.6, s, 0.1)) ?? spots.find((s) => sees(off(s, open, 2.5), 1.6, s, 0.1));
          if (spot) trail.push(spot);
        }
        if (trail.length < 3) continue;
        const sorted = tables.sort((a, b) => far(a, cat) - far(b, cat)).slice(0, 4);
        const table = sorted.map((spot) => ({ spot, view: viewOf(spot, [[2.8, 1.6], [1.7, 1.25]], 0.8, facing(spot, cat)) })).find(({ view }) => view !== undefined);
        // Töpfe, bei denen noch zwei weitere stehen
        const pot = pots.filter((p) => pots.filter((q) => far(p, q) < 12).length >= 3).sort((a, b) => far(a, cat) - far(b, cat))[0];
        if (!table || !pot) continue;
        const worth = (paved(...cat) ? 20 : 0) + trail.filter((t) => paved(...t)).length * 6 - Math.hypot(dx, dz) * 0.5 - far(table.spot, cat) * 0.3 - far(pot, cat) * 0.2;
        const pair = ([x, z]: Spot): Spot => [round(x), round(z)];
        if (!best || worth > best.worth) best = { worth, home: { id: place.id, cat: pair(cat), bowl: pair(bowl), view: round(open), table: pair(table.spot), tableView: round(table.view!), pots: pair(pot), trail: trail.map(pair) } };
      }
      return best && { ...best, tried };
    }, { place, tables: near(tables, 150), pots: near(pots, 150) });
    if (home) {
      const own = home.home as Home;
      found.set(place.id, own);
      console.log(place.id, home.worth.toFixed(0), JSON.stringify(own));
    } else console.log(place.id, 'kein Platz gefunden');
  }
});
writeFileSync(OUT, `[\n${[...found.values()].map((home) => `  ${JSON.stringify(home)}`).join(',\n')}\n]\n`);
