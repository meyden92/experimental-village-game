/**
 * Sammelt alle Laternen der Ausstattung und misst, wo Häuser ihr Licht aufhalten:
 * node tools/props/lamps.ts → public/night/lamps.json und lamps.bin. Läuft auch am Ende von `npm run props`.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { headOf, LAMP_KINDS, SHADE, type LampFile, type LampRow } from '../../src/night/lamp-format.ts';
import { expandItem, type TileProps } from '../../src/props/format.ts';
import { TILE_SIZE } from '../../src/world/grid.ts';
import type { Building, Tile, WorldIndex } from '../../src/world/schema.ts';
import { withExtraBuildings } from '../../src/world/extra-buildings.ts';
import { decodeTerrain, sampleTerrain } from '../../src/world/terrain.ts';

const WORLD = 'public/world';
const OUT = 'public/night';
/** Strahlen je Richtung; die Wand gilt, wenn mindestens die Hälfte sie trifft. */
const RAYS = 4;
/** So viel vom Dach über der Traufe hält noch Licht auf. */
const ROOF = 0.4;

export function collectLamps(folder: string): LampRow[] {
  const lamps: LampRow[] = [];
  for (const file of readdirSync(folder).filter((name) => /^-?\d+_-?\d+\.json$/.test(name)).sort()) {
    const props = JSON.parse(readFileSync(`${folder}/${file}`, 'utf8')) as TileProps;
    for (const row of props.items) {
      const { model, x, z, yaw } = expandItem(props, row);
      const kind = (LAMP_KINDS as readonly string[]).indexOf(model);
      if (kind >= 0) lamps.push([kind, x, 0, z, Math.round((yaw * 1800) / Math.PI) / 10]);
    }
  }
  return lamps;
}

/** Entfernung, in der ein Strahl die erste Wand trifft */
function hit(ring: Building['footprint'], x: number, z: number, dx: number, dz: number): number {
  let best = Infinity;
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    const [ex, ez] = [bx - ax, bz - az];
    const cross = dx * ez - dz * ex;
    if (Math.abs(cross) < 1e-9) return;
    const t = ((ax - x) * ez - (az - z) * ex) / cross;
    const s = ((ax - x) * dz - (az - z) * dx) / cross;
    if (t > 0 && s >= 0 && s <= 1 && t < best) best = t;
  });
  return best;
}

export function shadeAround(row: LampRow, buildings: readonly Building[]): Uint8Array {
  const [x, , z] = headOf(row);
  const ground = row[2];
  const near = buildings.filter(({ footprint }) => footprint.some(([bx, bz]) => Math.hypot(bx - x, bz - z) < SHADE.reach + 40));
  const out = new Uint8Array(SHADE.bins * 2);
  for (let bin = 0; bin < SHADE.bins; bin++) {
    let hits = 0;
    let far = 0;
    let top = Infinity;
    for (let ray = 0; ray < RAYS; ray++) {
      const angle = ((bin + (ray + 0.5) / RAYS) / SHADE.bins) * 2 * Math.PI - Math.PI;
      const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
      let best = Infinity;
      let height = 0;
      for (const { footprint, eaveY, ridgeY } of near) {
        const t = hit(footprint, x, z, dx, dz);
        if (t < best) [best, height] = [t, eaveY + ROOF * (ridgeY - eaveY) - ground];
      }
      if (best >= SHADE.reach) continue;
      hits++;
      far = Math.max(far, best);
      top = Math.min(top, height);
    }
    const wall = hits >= RAYS / 2;
    out[bin * 2] = wall ? Math.ceil(far / SHADE.distance) : 255;
    out[bin * 2 + 1] = wall ? Math.min(255, Math.max(0, Math.round(top / SHADE.height))) : 0;
  }
  return out;
}

export function writeLamps(folder: string): number {
  const index = JSON.parse(readFileSync(`${WORLD}/index.json`, 'utf8')) as WorldIndex;
  const heights = new Map<string, number>();
  const lamps = collectLamps(folder);
  const buildings: Building[] = [];
  for (const entry of index.tiles) {
    const tile = JSON.parse(readFileSync(`${WORLD}/tiles/${entry.id}/tile.json`, 'utf8')) as Tile;
    const terrain = decodeTerrain(new Uint8Array(readFileSync(`${WORLD}/tiles/${entry.id}/terrain.bin`)).buffer, index);
    buildings.push(...withExtraBuildings(tile, terrain, entry).buildings);
    const own = lamps.filter(([, x, , z]) => Math.floor(x / TILE_SIZE) === entry.ix && Math.floor(z / TILE_SIZE) === entry.iz);
    for (const lamp of own) heights.set(`${lamp[1]},${lamp[3]}`, sampleTerrain(terrain, entry, lamp[1], lamp[3]));
  }
  const shade = new Uint8Array(lamps.length * SHADE.bins * 2);
  lamps.forEach((lamp, i) => {
    lamp[2] = Math.round((heights.get(`${lamp[1]},${lamp[3]}`) ?? 0) * 100) / 100;
    shade.set(shadeAround(lamp, buildings), i * SHADE.bins * 2);
  });
  const file: LampFile = { version: 1, lamps };
  writeFileSync(`${OUT}/lamps.json`, JSON.stringify(file));
  writeFileSync(`${OUT}/lamps.bin`, shade);
  return lamps.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(`${writeLamps('public/props')} Laternen`);
