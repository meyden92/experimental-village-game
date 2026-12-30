import { readdirSync, readFileSync } from 'node:fs';
import { Matrix4, Mesh, Vector3, type Object3D } from 'three/webgpu';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, test } from 'vitest';
import mounds from '../data/buckel.json';
import ids from '../data/landmarks.json';
import { Colliders } from '../src/cat/collision.ts';
import { CatMotion } from '../src/cat/motion.ts';
import { roomExposure } from '../src/landmarks/rooms.ts';
import { solidGeometry } from '../src/landmarks/solid.ts';
import { levelTerrain } from '../src/landmarks/level.ts';
import places from '../src/landmarks/orte.json';
import { TERRAIN_SAMPLES, TILE_SIZE } from '../src/world/grid.ts';
import { sampleTerrain, type Ground } from '../src/world/terrain.ts';

type Place = (typeof places)[number];
const models = new Map<string, Object3D>();
const matrixOf = ({ position, rotationY }: Place) =>
  new Matrix4().makeRotationY(rotationY).setPosition(position[0]!, position[1]!, position[2]!);

beforeAll(async () => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  for (const { id } of places) {
    const file = readFileSync(`public/landmarks/${id}.glb`);
    const data = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    models.set(id, (await loader.parseAsync(data as ArrayBuffer, '')).scene);
  }
});

/** Läden im Ort sind niedrig und schwer, sie sollen den Start nicht verlängern. */
const SHOPS = ['edeka-lederer', 'seitle', 'avia', 'miracle', 'moosalm', 'edeka-stelzer', 'norma', 'netto', 'augsburger-5', 'baumarkt', 'hoerl', 'greppmair', 'hamos', 'karmann', 'waschanlage', 'kreitmeier', 'priller', 'da-franco', 'maximum-food', 'eistuete', 'donaumoos-apotheke', 'pruefer', 'vollmeier', 'la-corona', 'gloeckl', 'bluetenzauber', 'raiffeisen-77', 'deko-kraenze', 'heinzinger', 'scherm', 'ludwigshof', 'foerg', 'allianz', 'vestito', 'mueller-raum'];
/** Auch die Gräber sind niedrig und schwer */
const CEMETERIES = ['friedhof-nw', 'friedhof-no', 'friedhof-sw', 'friedhof-so', 'friedhof-ev', 'friedhof-nord'];

test('nur weit entfernte, niedrige Bauten, Läden und Gräber laden erst in der Nähe', () => {
  for (const { id, position, local } of places as (Place & { local?: boolean })[]) {
    expect([id, local ?? false]).toEqual([id, Math.hypot(position[0]!, position[2]!) > 3000 || [...SHOPS, ...CEMETERIES].includes(id)]);
  }
});

test('ersetzte Gebäude haben amtliche Kennungen', () => {
  expect(Object.keys(ids).length).toBeGreaterThan(15);
  for (const id of Object.keys(ids)) expect(id).toMatch(/^DEBY_LOD2_\d+$/);
});

describe.each(places)('$name', (place) => {
  test('hat beide Stufen und feste Körper im Dreiecksrahmen', () => {
    const count = (name: string) => {
      let sum = 0;
      models.get(place.id)!.getObjectByName(name)!.traverse((o) => {
        if (o instanceof Mesh) sum += o.geometry.index!.count / 3;
      });
      return sum;
    };
    expect(count('lod0')).toBeLessThan(120_000);
    expect(count('lod1')).toBeLessThan(20_000);
    expect(count('lod1')).toBeGreaterThan(500);
    expect(count('col')).toBeGreaterThan(20);
    expect(count('col')).toBeLessThan(2_500);
  });
});

/** Lässt die Katze in lokalen Achsen des Wahrzeichens geradeaus auf die Fassade zulaufen. */
function walk(id: string, x: number, zFrom: number, seconds: number): Vector3 {
  const place = places.find((p) => p.id === id)!;
  const matrix = matrixOf(place);
  const colliders = new Colliders();
  for (const [i, { geometry }] of solidGeometry(models.get(id)!.getObjectByName('col')!, matrix).entries()) colliders.add(`${id}-${i}`, geometry);
  const ground: Ground = { heightAt: () => place.position[1]! };
  const cat = new CatMotion({ ground, colliders });
  const start = new Vector3(x, 0, zFrom).applyMatrix4(matrix);
  cat.place(start.x, start.z, 0);
  const forward = new Vector3(0, 0, -1).transformDirection(matrix);
  for (let i = 0; i < seconds * 120; i++) {
    cat.step(1 / 120, { x: forward.x, z: forward.z, run: false, sneak: false, jump: false });
  }
  return new Vector3().copy(cat.position as Vector3).applyMatrix4(matrix.invert());
}

describe('Katze an den Wahrzeichen', () => {
  test.each([
    ['rathaus', 0, 7, 1.1],
  ])('%s: läuft die Treppe zur Tür hinauf und bleibt davor stehen', (id, x, z, height) => {
    const at = walk(id, x, z, 12);
    expect(at.y).toBeGreaterThan(height - 0.1);
    expect(at.y).toBeLessThan(height + 0.1);
    expect(at.z).toBeGreaterThan(-0.7);
    expect(at.z).toBeLessThan(1);
  });

  test('klosterwirtschaft: die Mauer hält', () => {
    expect(walk('klosterwirtschaft', -6, 5, 6).z).toBeGreaterThan(-0.4);
  });
});

/** Lässt die Katze in lokalen Achsen von Punkt zu Punkt laufen, `stops` als [x, z]. */
function tour(ids: string[], from: [number, number], stops: [number, number][]): void {
  const place = places.find((p) => p.id === ids[0])!;
  const matrix = matrixOf(place);
  const inverse = matrix.clone().invert();
  const colliders = new Colliders();
  for (const id of ids) {
    for (const [i, { geometry }] of solidGeometry(models.get(id)!.getObjectByName('col')!, matrix).entries()) colliders.add(`${id}-${i}`, geometry);
  }
  const cat = new CatMotion({ ground: { heightAt: () => place.position[1]! }, colliders });
  const start = new Vector3(from[0], 0, from[1]).applyMatrix4(matrix);
  cat.place(start.x, start.z, 0);
  const local = () => new Vector3().copy(cat.position as Vector3).applyMatrix4(inverse);
  for (const [x, z] of stops) {
    for (let i = 0; i < 20 * 120; i++) {
      const at = local();
      if (Math.hypot(x - at.x, z - at.z) < 0.12) break;
      const way = new Vector3(x - at.x, 0, z - at.z).normalize().transformDirection(matrix);
      cat.step(1 / 120, { x: way.x, z: way.z, run: false, sneak: false, jump: false });
    }
    const at = local();
    expect(Math.hypot(x - at.x, z - at.z), `Ziel ${x}, ${z}, Katze bei ${at.x.toFixed(2)}, ${at.y.toFixed(2)}, ${at.z.toFixed(2)}`).toBeLessThan(0.2);
    expect(at.y, `Boden bei ${x}, ${z}`).toBeGreaterThan(0.08);
  }
}

describe('Katze in den Museumshöfen', () => {
  test('Hofstetter Hof: durch die Haustür in alle Räume, durch die Hintertür in den Stall', () => {
    tour(['hofstetter-hof', 'hofstetter-innen'], [-5, -4.5], [
      [-1.75, -4.5], // Flur
      [-1.75, -3.2], [-0.75, -2.7], [-0.65, -1.4], [0.2, -0.95], // Stube
      [1.3, -0.95], // Schlafzimmer
      [0.2, -0.95], [-0.65, -1.4], [-0.75, -2.7], [-1.75, -3.2], [-1.75, -4.5], [1.3, -4.5],
      [1.3, -6.4], [0.3, -7.0], // Küche
      [0.3, -8.4], // Kammer
    ]);
    tour(['hofstetter-hof', 'hofstetter-innen'], [-5, -10.65], [[-1.8, -10.6], [1.6, -10.3]]);
  });

  test('Öxler Hof: über die Stufen in alle Räume, durch die Stalltür in den Stall', () => {
    tour(['oexler-hof', 'oexler-innen'], [8.6, 3], [
      [8.6, -1.4], // Flur
      [10.4, -1.4], [11.4, -2.6], [13.6, -3.6], // Stube
      [13.6, -5.0], [12.3, -7.0], // Elternschlafzimmer
      [13.6, -5.0], [13.6, -3.6], [11.4, -2.6], [10.4, -1.4], [8.6, -1.4], [8.6, -2.2],
      [7.0, -2.2], [8.6, -2.2], [8.6, -4.9], // Küche
      [6.5, -5.0], [6.4, -5.8], [6.5, -5.0], [8.6, -4.9], // Kinderzimmer
      [8.55, -6.5], // Speis
    ]);
    tour(['oexler-hof', 'oexler-innen'], [-1.28, 3], [[-1.28, -1.5], [-1.0, -3.6], [0.6, -5.5]]);
    tour(['oexler-hof', 'oexler-innen', 'oexler-stadel'], [-5.8, 3], [
      [-5.8, -1.2], [-9.7, -1.0], // Tenne, Fuß der Stiege
      [-13.8, -1.0], [-13.6, -3.2], [-9.5, -3.4], // hinauf auf den Heuboden
    ]);
  });
});

test('St. Ludwig: durch das Portal, den Mittelgang und über die Stufen zum Hochaltar', () => {
  tour(['st-ludwig', 'st-ludwig-innen', 'st-ludwig-altar'], [0, 6], [
    [0, -3], [0, -9], [0, -27], [1.5, -29.2], // Altarraum
    [1.5, -33], // hinter dem Volksaltar im Chor
    [1.5, -29.2], [6, -27], [6, -22.6], [5.8, -21.7], // die Stiege hinauf auf die Kanzel
    [6, -22.6], [6, -27], [0, -27], [0, -9.3], [-6.1, -9.3], [-6.1, -25.5], // Seitengang links
  ]);
});

test('Christuskirche: durch die Tür zum Altar, um die Bänke und die Treppe hinauf zur Orgel', () => {
  tour(['christuskirche', 'christuskirche-innen'], [0, 6], [
    [0, -3], [0, -14.2], [0, -17.8], [1.6, -18.2], [1.6, -21.4], // Tür zur Sakristei
    [1.6, -18.2], [0, -17.8], [0, -3], [0.6, -1.45], [3.95, -1.45], // Treppe
    [3.95, -3], [2, -3.6], [-3.5, -3.6], // über die Empore
  ]);
});

test('belichtet nur in begehbaren Räumen heller', () => {
  const place = places.find((p) => p.id === 'hofstetter-innen')!;
  const at = (x: number, y: number, z: number) => roomExposure(places)(new Vector3(x, y, z).applyMatrix4(matrixOf(place)));
  expect(at(0, 1, -6)).toBeGreaterThan(2);
  expect(at(-5, 1, -4.5)).toBe(1);
  expect(at(0, 6, -6)).toBe(1);
});

test('senkt das Gelände unter der Rathaustreppe, sonst nirgends', () => {
  const place = places.find((p) => p.id === 'rathaus')!;
  const tile = { ix: Math.floor(place.position[0]! / 250), iz: Math.floor(place.position[2]! / 250) };
  const heights = levelTerrain(new Float32Array(TERRAIN_SAMPLES ** 2).fill(2), tile);
  const at = (x: number, z: number) => {
    const p = new Vector3(x, 0, z).applyMatrix4(matrixOf(place));
    return sampleTerrain(heights, tile, p.x, p.z);
  };
  expect(at(0, 3)).toBeLessThan(0.85);
  expect(at(0, 9)).toBe(2);
  expect(at(0, -6)).toBe(2);
});

test('ebnet den Boden unter jedem eingelassenen Becken', () => {
  const folder = new URL('../public/props/', import.meta.url);
  const basins = readdirSync(folder).flatMap((file) => {
    const { models, items } = JSON.parse(readFileSync(new URL(file, folder), 'utf8')) as { models?: string[]; items?: number[][] };
    return (items ?? []).filter(([model]) => /^(becken(-gross)?|schwimmbecken-.*)$/.test(models?.[model!] ?? ''));
  });
  expect(basins.length).toBeGreaterThan(1);
  for (const [, x, z, yaw] of basins as [number, number, number, number][]) {
    const tile = { ix: Math.floor(x / 250), iz: Math.floor(z / 250) };
    const bumpy = Float32Array.from({ length: TERRAIN_SAMPLES ** 2 }, (_, i) => (i % 7) / 20);
    const heights = levelTerrain(bumpy, tile);
    const middle = sampleTerrain(heights, tile, x, z);
    const [cos, sin] = [Math.cos((yaw * Math.PI) / 180), Math.sin((yaw * Math.PI) / 180)];
    for (const [a, b] of [[-2.3, -1.3], [-2.3, 1.3], [2.3, -1.3], [2.3, 1.3], [0, 1.3], [0, -1.3]] as const) {
      expect(sampleTerrain(heights, tile, x + a * cos + b * sin, z - a * sin + b * cos)).toBeCloseTo(middle, 2);
    }
  }
});

test('Buckel, die es nicht mehr gibt, sinken nur und nirgends tiefer als vorgesehen', () => {
  for (const { x, z, width, y, rise } of mounds) {
    const steps = Array.from(atob(rise), (c) => c.charCodeAt(0));
    const k = steps.findIndex((step) => step !== 255);
    const [px, pz] = [x + (k % width), z + Math.floor(k / width)];
    const index = { ix: Math.floor(px / TILE_SIZE), iz: Math.floor(pz / TILE_SIZE) };
    const i = (pz - index.iz * TILE_SIZE) * TERRAIN_SAMPLES + px - index.ix * TILE_SIZE;
    const target = y + steps[k]! * 0.02;
    const level = (height: number) => levelTerrain(new Float32Array(TERRAIN_SAMPLES ** 2).fill(height), index)[i]!;
    expect(level(target + 1)).toBeLessThan(target + 0.001);
    expect(level(target - 1)).toBeCloseTo(target - 1, 3);
  }
});
