import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { GROUND_PIXELS, TERRAIN_SAMPLES } from '../src/world/grid.ts';
import type { Tile, WorldIndex } from '../src/world/schema.ts';
import { checkWorld } from '../tools/lib/world-check.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'world-'));
  writeWorld();
});
afterEach(() => rmSync(dir, { recursive: true }));

const file = (...path: string[]) => join(dir, ...path);

function edit<T>(path: string, change: (data: T) => void): void {
  const data = JSON.parse(readFileSync(path, 'utf8')) as T;
  change(data);
  writeFileSync(path, JSON.stringify(data));
}
const editTile = (id: string, change: (tile: Tile) => void) => edit(file('tiles', id, 'tile.json'), change);

function grayPng(value: number, extra: [string, Buffer][] = []): Buffer {
  const chunk = (type: string, body: Buffer) => {
    const typed = Buffer.concat([Buffer.from(type, 'latin1'), body]);
    const out = Buffer.alloc(typed.length + 8);
    out.writeUInt32BE(body.length, 0);
    typed.copy(out, 4);
    out.writeUInt32BE(crc32(typed), typed.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(GROUND_PIXELS, 0);
  header.writeUInt32BE(GROUND_PIXELS, 4);
  header[8] = 8;
  const raw = Buffer.alloc((GROUND_PIXELS + 1) * GROUND_PIXELS, value);
  for (let y = 0; y < GROUND_PIXELS; y++) raw[y * (GROUND_PIXELS + 1)] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    ...extra.map(([type, body]) => chunk(type, body)),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Zwei Kacheln nebeneinander auf 0 m Höhe, in 0_0 ein Haus und ein Baum. */
function writeWorld(): void {
  const none = { buildings: 0, roads: 0, plots: 0, trees: 0, hedges: 0, waters: 0 };
  const tile = (ix: number) => ({ id: `${ix}_0`, ix, iz: 0, minY: 0, maxY: 8, inside: true });
  const index: WorldIndex = {
    version: 1,
    origin: { e: 668700, n: 5394300, h: 376 },
    tileSize: 250,
    heightMin: -20,
    heightStep: 0.01,
    attribution: ['Bayerische Vermessungsverwaltung – www.geodaten.bayern.de'],
    groundClasses: ['rasen', 'asphalt'],
    boundary: [[[0, 0], [500, 0], [500, 250]]],
    tiles: [
      { ...tile(0), built: true, counts: { ...none, buildings: 1, trees: 1 } },
      { ...tile(1), built: false, counts: none },
    ],
  };
  const empty: Tile = { buildings: [], roads: [], plots: [], trees: [], hedges: [], waters: [] };
  const first: Tile = {
    ...empty,
    buildings: [
      {
        id: 'haus', kind: 'building', use: '31001_1000', street: null, number: null, roof: 'flat',
        baseY: 0, eaveY: 6, ridgeY: 6, storeys: 2, roofColor: null, solar: [],
        footprint: [[10, 10], [20, 10], [20, 20], [10, 20]],
        surfaces: [{ t: 'roof', ring: [[10, 6, 10], [10, 6, 20], [20, 6, 20], [20, 6, 10]] }],
      },
    ],
    trees: [{ x: 50, y: 0, z: 50, h: 8, r: 2, type: 'unknown' }],
  };
  writeFileSync(file('index.json'), JSON.stringify(index));
  const terrain = new Uint16Array(TERRAIN_SAMPLES ** 2).fill(2000);
  for (const [id, data] of [['0_0', first], ['1_0', empty]] as const) {
    mkdirSync(file('tiles', id), { recursive: true });
    writeFileSync(file('tiles', id, 'tile.json'), JSON.stringify(data));
    writeFileSync(file('tiles', id, 'terrain.bin'), terrain);
    writeFileSync(file('tiles', id, 'ground.png'), grayPng(1));
    writeFileSync(file('tiles', id, 'aerial.webp'), 'RIFF\0\0\0\0WEBP');
  }
}

test('eine gültige Welt ist fehlerfrei', () => {
  expect(checkWorld(dir)).toEqual([]);
});

test('meldet eine fehlende index.json statt abzustürzen', () => {
  rmSync(file('index.json'));
  expect(checkWorld(dir)).toEqual([expect.stringContaining('index.json')]);
});

test('meldet klaffende Nähte zwischen Nachbarn', () => {
  writeFileSync(file('tiles', '1_0', 'terrain.bin'), new Uint16Array(TERRAIN_SAMPLES ** 2).fill(2001));
  expect(checkWorld(dir)).toEqual([expect.stringContaining('0_0: Naht zum östlichen')]);
});

test('meldet Häuser in der falschen Kachel', () => {
  editTile('0_0', (t) => t.buildings[0]!.footprint.forEach((p) => (p[0] += 250)));
  expect(checkWorld(dir)).toEqual(['0_0: Gebäude haus gehört in Kachel 1_0']);
});

test('meldet Dächer, die nach unten zeigen', () => {
  editTile('0_0', (t) => t.buildings[0]!.surfaces[0]!.ring.reverse());
  expect(checkWorld(dir)).toEqual([expect.stringContaining('falsche Richtung')]);
});

test('meldet schwebende Bäume', () => {
  editTile('0_0', (t) => (t.trees[0]!.y = 3));
  expect(checkWorld(dir)).toEqual([expect.stringContaining('nicht auf dem Gelände')]);
});

test('meldet Straßen, die über die Kachel ragen', () => {
  editTile('0_0', (t) =>
    t.roads.push({ id: 'r', cls: 'residential', name: null, width: 5, surface: null, line: [[200, 0, 9], [260, 0, 9]] }),
  );
  expect(checkWorld(dir)).toEqual([
    '0_0: counts.roads ist 0, tile.json enthält 1',
    '0_0: Straße r ragt über die Kachel hinaus',
  ]);
});

test('meldet unbekannte Bodenarten und Farbprofile', () => {
  writeFileSync(file('tiles', '0_0', 'ground.png'), grayPng(2));
  writeFileSync(file('tiles', '1_0', 'ground.png'), grayPng(1, [['gAMA', Buffer.from([0, 0, 0xb1, 0x8f])]]));
  expect(checkWorld(dir)).toEqual([
    '0_0: ground.png: Wert 2 hat keinen Eintrag in groundClasses',
    '1_0: ground.png: enthält Farbangaben (gAMA)',
  ]);
});

test('meldet unbekannte Felder', () => {
  editTile('1_0', (t) => Object.assign(t, { zaeune: [] }));
  expect(checkWorld(dir)).toEqual([expect.stringContaining('zaeune')]);
});

test('nimmt Nutzung, Gehwege, Brücken und Sträucher an', () => {
  editTile('0_0', (t) => {
    t.trees[0]!.type = 'shrub';
    t.plots.push({ id: 'p', use: 'residential', ring: [[5, 5], [30, 5], [30, 30]] });
    t.roads.push({
      id: 'r', cls: 'residential', name: null, width: 5, surface: null,
      sidewalk: [1.5, 0], bridge: true, line: [[0, 1, 90], [250, 1, 90]],
    });
  });
  edit<WorldIndex>(file('index.json'), (index) => Object.assign(index.tiles[0]!.counts, { plots: 1, roads: 1 }));
  expect(checkWorld(dir)).toEqual([]);
});
