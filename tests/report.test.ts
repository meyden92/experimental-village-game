import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { Draft, Nearby } from '../src/report/format.ts';
import { distanceToRing, labelOf, nearbyInTile, nearbyProps } from '../src/report/locate.ts';
import type { TileProps } from '../src/props/format.ts';
import type { Tile, TileEntry } from '../src/world/schema.ts';
import { ReportStore } from '../tools/lib/reports.ts';

const JPEG = `data:image/jpeg;base64,${Buffer.from('bild').toString('base64')}`;
const draft: Draft = {
  note: 'Baum auf der Straße',
  game: { commit: 'abc', mood: 'dunst', backend: 'webgpu', query: '', cat: { position: [0, 0, 0], yaw: 0, mode: 'ground' }, street: null },
  views: [{ image: '', camera: { position: [1, 2, 3], target: [4, 5, 6], fov: 55 }, at: '1,2,3,4,5,6,55', size: [800, 600] }],
  pins: [],
};

describe('Ablage', () => {
  let folder: string;
  let store: ReportStore;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'meldungen-'));
    store = new ReportStore(folder);
  });
  afterEach(() => rmSync(folder, { recursive: true }));

  test('speichert Text und Bilder und listet die neueste zuerst', () => {
    const first = store.save({ draft, images: [{ plain: JPEG, marked: JPEG }] }, new Date(2026, 11, 26, 18, 50, 28));
    const second = store.save({ draft, images: [{ plain: JPEG }] }, new Date(2026, 11, 26, 18, 50, 28));
    expect([first.id, second.id]).toEqual(['2026-12-26-185028', '2026-12-26-185028-2']);
    expect(first.views[0]).toMatchObject({ image: 'bild-1.jpg', marked: 'bild-1-pins.jpg' });
    expect(readFileSync(join(folder, first.id, 'bild-1.jpg'), 'utf8')).toBe('bild');
    expect(store.list().map(({ id }) => id)).toEqual([second.id, first.id]);
  });

  test('hakt ab und behält den Rest', () => {
    const { id } = store.save({ draft, images: [{ plain: JPEG }] });
    store.change(id, { status: 'fixed', answer: 'Versetzt', pr: 51 });
    store.change(id, { status: 'open' });
    expect(store.read(id)).toMatchObject({ status: 'open', answer: 'Versetzt', pr: 51, note: draft.note });
  });

  test('gibt nur eigene Bilder heraus und übergeht kaputte Meldungen', () => {
    const { id } = store.save({ draft, images: [{ plain: JPEG }] });
    expect(store.image(id, 'bild-1.jpg')?.toString()).toBe('bild');
    expect(store.image(id, 'meldung.json')).toBeNull();
    expect(store.image('..', 'bild-1.jpg')).toBeNull();
    expect(() => store.read('../x')).toThrow('keine Meldung');
    writeFileSync(join(folder, id, 'meldung.json'), '{');
    expect(store.list()).toEqual([]);
  });
});

describe('Was am Pin ist', () => {
  const entry = { id: '0_0', ix: 0, iz: 0 } as TileEntry;
  const tile = {
    buildings: [{ id: 'H1', kind: 'building', street: 'Neuburger Straße', number: '19a', footprint: [[0, 0], [10, 0], [10, 8], [0, 8]], surfaces: [], solar: [] }],
    roads: [{ id: 'w1', cls: 'residential', name: 'Neuburger Straße', width: 6, surface: null, line: [[-50, 0, 20], [50, 0, 20]] }],
    trees: [{ x: 5, y: 0, z: 20, h: 8, r: 2, type: 'deciduous' }],
    hedges: [], plots: [], waters: [],
  } as unknown as Tile;
  const props: TileProps = { version: 1, models: ['kanaldeckel', 'latten-feld', 'latten-pfosten'], colors: [], items: [[0, 20, 20, 30]], fences: [[1, 2, 0, 12, 10, 12, 1]], signs: [] };
  const at = (x: number, y: number, z: number): Nearby[] =>
    [...nearbyInTile({ entry, tile }, [x, y, z]), ...nearbyProps('0_0', props, [x, y, z])].sort((a, b) => a.distance - b.distance);

  test('Abstand zu einem Umriss', () => {
    const ring = [[0, 0], [10, 0], [10, 8], [0, 8]];
    expect(distanceToRing(ring, 5, 4)).toBe(0);
    expect(distanceToRing(ring, 5, 11)).toBeCloseTo(3);
  });

  test.each([
    ['Hauswand', 5, 2, 8.05, 'Gebäude Neuburger Straße 19a'],
    ['Baum über der Straße', 5, 3, 21, 'Laubbaum'],
    ['Straße', 14, 0.02, 20, 'Asphalt, Neuburger Straße'],
    ['schwebender Gullideckel', 20, 0.3, 20, 'kanaldeckel'],
    ['Gullideckel', 20, 0.02, 20, 'kanaldeckel'],
    ['Zaun', 5, 0.6, 12.05, 'Zaun latten'],
  ])('%s', (_, x, y, z, label) => {
    expect(labelOf(at(x, y, z), y, 'asphalt')).toBe(label);
  });

  test('nennt die Stelle in der Datei', () => {
    expect(at(20, 0, 20).find(({ kind }) => kind === 'prop')?.source).toBe('public/props/0_0.json items[0]');
    expect(at(5, 0, 12).find(({ kind }) => kind === 'fence')?.source).toBe('public/props/0_0.json fences[0]');
  });
});
