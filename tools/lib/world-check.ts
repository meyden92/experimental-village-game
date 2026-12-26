import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { z } from 'zod';
import { GROUND_PIXELS, TERRAIN_SAMPLES, TILE_SIZE, tileAt, tileId } from '../../src/world/grid.ts';
import { tileSchema, worldIndexSchema, type Tile, type TileEntry, type WorldIndex } from '../../src/world/schema.ts';
import { decodeTerrain, sampleTerrain } from '../../src/world/terrain.ts';
import { decodeGrayPng } from './png.ts';

type Point2 = [number, number];
type Point3 = [number, number, number];

/** Geschnittene Linien dürfen so weit über die Kachel hinausragen (Rundung). */
const EDGE_TOLERANCE = 0.02;
/** So weit darf ein Baum vom Gelände abweichen. */
const TREE_TOLERANCE = 0.5;
/** Blöcke, die Browser zum Umrechnen der Pixelwerte bringen */
const COLOR_CHUNKS = ['gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP'];

/** Prüft einen Weltordner und liefert alle Fehler als Text. Leer heißt fehlerfrei. */
export function checkWorld(dir: string): string[] {
  const problems: string[] = [];
  const index = readJson(join(dir, 'index.json'), worldIndexSchema, 'index.json', problems);
  if (!index) return problems;

  const entries = new Map(index.tiles.map((t) => [t.id, t]));
  if (entries.size !== index.tiles.length) problems.push('index.json: doppelte Kachel-ids');
  const folders = existsSync(join(dir, 'tiles')) ? readdirSync(join(dir, 'tiles')) : [];
  for (const folder of folders) {
    if (!entries.has(folder)) problems.push(`${folder}: Ordner fehlt in index.json`);
  }

  const terrain = new Map<string, Float32Array>();
  for (const entry of index.tiles) {
    const report = (text: string) => problems.push(`${entry.id}: ${text}`);
    const folder = join(dir, 'tiles', entry.id);
    if (entry.id !== tileId(entry)) report(`id passt nicht zu ix ${entry.ix}, iz ${entry.iz}`);

    const heights = attempt(report, 'terrain.bin', () => {
      const file = readFileSync(join(folder, 'terrain.bin'));
      return decodeTerrain(new Uint8Array(file).buffer, index);
    });
    if (heights) terrain.set(entry.id, heights);

    attempt(report, 'ground.png', () => checkGround(readFileSync(join(folder, 'ground.png')), index));
    attempt(report, 'aerial.webp', () => {
      const head = readFileSync(join(folder, 'aerial.webp')).toString('latin1', 0, 12);
      if (!/^RIFF....WEBP$/s.test(head)) throw new Error('keine WebP-Datei');
    });

    const tile = readJson(join(folder, 'tile.json'), tileSchema, `${entry.id}: tile.json`, problems);
    if (tile) checkTile(entry, tile, heights, report);
  }

  checkSeams(index.tiles, terrain, problems);
  return problems;
}

function attempt<T>(report: (text: string) => void, file: string, run: () => T): T | undefined {
  try {
    return run();
  } catch (error) {
    report(`${file}: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}

function readJson<S extends z.ZodType>(path: string, schema: S, label: string, problems: string[]): z.infer<S> | undefined {
  return attempt((text) => problems.push(text), label, () => {
    const result = schema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
    if (result.success) return result.data;
    const issues = result.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`${result.error.issues.length} Formatfehler, z. B. ${issues.join('; ')}`);
  });
}

function checkGround(file: Buffer, index: WorldIndex): void {
  const { width, height, pixels, chunks } = decodeGrayPng(file);
  if (width !== GROUND_PIXELS || height !== GROUND_PIXELS) throw new Error(`ist ${width}x${height}`);
  const color = chunks.filter((c) => COLOR_CHUNKS.includes(c));
  if (color.length > 0) throw new Error(`enthält Farbangaben (${color.join(', ')})`);
  let highest = 0;
  for (const p of pixels) if (p > highest) highest = p;
  if (highest >= index.groundClasses.length) {
    throw new Error(`Wert ${highest} hat keinen Eintrag in groundClasses`);
  }
}

function checkTile(
  entry: TileEntry,
  tile: Tile,
  heights: Float32Array | undefined,
  report: (text: string) => void,
): void {
  for (const key of Object.keys(entry.counts) as (keyof TileEntry['counts'])[]) {
    if (entry.counts[key] !== tile[key].length) {
      report(`counts.${key} ist ${entry.counts[key]}, tile.json enthält ${tile[key].length}`);
    }
  }
  if (entry.built !== tile.buildings.length > 0) report('built passt nicht zur Häuserliste');

  for (const building of tile.buildings) {
    const at = tileId(tileAt(...centroid(building.footprint)));
    if (at !== entry.id) report(`Gebäude ${building.id} gehört in Kachel ${at}`);
    if (building.eaveY > building.ridgeY || building.baseY >= building.ridgeY) {
      report(`Gebäude ${building.id}: Höhen in falscher Reihenfolge`);
    }
    for (const { t, ring } of building.surfaces) {
      const up = normalY(ring);
      if ((t === 'roof' && up < 0) || (t === 'ground' && up > 0)) {
        report(`Gebäude ${building.id}: ${t}-Fläche zeigt in die falsche Richtung`);
        break;
      }
    }
  }

  for (const plot of tile.plots) {
    const at = tileId(tileAt(...centroid(plot.ring)));
    if (at !== entry.id) report(`Grundstück ${plot.id} gehört in Kachel ${at}`);
  }

  const lines: [string, Point3[]][] = [
    ...tile.roads.map((r): [string, Point3[]] => [`Straße ${r.id}`, r.line]),
    ...tile.hedges.map((h, i): [string, Point3[]] => [`Hecke ${i}`, h.line]),
    ...tile.waters.flatMap((w): [string, Point3[]][] => (w.kind === 'line' ? [[`Gewässer ${w.id}`, w.line]] : [])),
  ];
  for (const [name, line] of lines) {
    if (line.some(([x, , z]) => !insideTile(entry, x, z))) report(`${name} ragt über die Kachel hinaus`);
  }

  for (const tree of tile.trees) {
    if (tileId(tileAt(tree.x, tree.z)) !== entry.id) {
      report(`Baum bei ${tree.x}, ${tree.z} liegt außerhalb`);
    } else if (heights && Math.abs(sampleTerrain(heights, entry, tree.x, tree.z) - tree.y) > TREE_TOLERANCE) {
      report(`Baum bei ${tree.x}, ${tree.z} steht nicht auf dem Gelände`);
    }
  }
}

function insideTile({ ix, iz }: TileEntry, x: number, z: number): boolean {
  const [u, v] = [x - ix * TILE_SIZE, z - iz * TILE_SIZE];
  return Math.min(u, v) >= -EDGE_TOLERANCE && Math.max(u, v) <= TILE_SIZE + EDGE_TOLERANCE;
}

/** Benachbarte Kacheln müssen am gemeinsamen Rand dieselben Höhen haben. */
function checkSeams(tiles: TileEntry[], terrain: Map<string, Float32Array>, problems: string[]): void {
  const last = TERRAIN_SAMPLES - 1;
  for (const { id, ix, iz } of tiles) {
    const own = terrain.get(id);
    const east = terrain.get(tileId({ ix: ix + 1, iz }));
    const south = terrain.get(tileId({ ix, iz: iz + 1 }));
    for (const [name, other] of [['östlichen', east], ['südlichen', south]] as const) {
      if (!own || !other) continue;
      for (let k = 0; k < TERRAIN_SAMPLES; k++) {
        const [a, b] =
          other === east
            ? [own[k * TERRAIN_SAMPLES + last], other[k * TERRAIN_SAMPLES]]
            : [own[last * TERRAIN_SAMPLES + k], other[k]];
        if (a !== b) {
          problems.push(`${id}: Naht zum ${name} Nachbarn klafft (Punkt ${k})`);
          break;
        }
      }
    }
  }
}

/** Flächenschwerpunkt eines offenen Rings */
export function centroid(ring: Point2[]): Point2 {
  const [ox, oz] = ring[0]!;
  let [area, cx, cz] = [0, 0, 0];
  ring.forEach(([x, z], i) => {
    const [nx, nz] = ring[(i + 1) % ring.length]!;
    // Relativ zum ersten Punkt, sonst frisst die Entfernung zum Nullpunkt die Genauigkeit.
    const cross = (x - ox) * (nz - oz) - (nx - ox) * (z - oz);
    area += cross;
    cx += (x + nx - 2 * ox) * cross;
    cz += (z + nz - 2 * oz) * cross;
  });
  return area === 0 ? [ox, oz] : [ox + cx / (3 * area), oz + cz / (3 * area)];
}

/** Vorzeichen zeigt, ob die Fläche nach oben (positiv) oder unten blickt. */
function normalY(ring: Point3[]): number {
  return ring.reduce((sum, [x, , z], i) => {
    const [nx, , nz] = ring[(i + 1) % ring.length]!;
    return sum + (z * nx - x * nz);
  }, 0);
}
