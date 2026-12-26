import { BoxGeometry, Matrix4 } from 'three/webgpu';
import { describe, expect, test } from 'vitest';
import { Colliders } from '../src/cat/collision.ts';
import { findLanding, type Site } from '../src/cat/landing.ts';
import { intoData } from '../src/ui/travel.ts';
import { flatGround } from '../src/world/terrain.ts';

const box = (colliders: Colliders, id: string, [w, h, d]: [number, number, number], [x, y, z]: [number, number, number]) =>
  colliders.add(id, new BoxGeometry(w, h, d), { matrix: new Matrix4().makeTranslation(x, y, z) });

function site(change: Partial<Site> = {}, tile: Partial<NonNullable<ReturnType<Site['tileAt']>>['tile']> = {}): Site {
  return { ground: flatGround, colliders: new Colliders(), tileAt: () => ({ tile: { hedges: [], trees: [], waters: [], ...tile } }), ...change };
}

describe('Freier Platz am Ziel', () => {
  test('Freier Boden wird genau getroffen', () => {
    expect(findLanding(site(), 3, -7)).toEqual({ x: 3, z: -7 });
  });

  test('Neben dem Haus statt darin, darauf oder darunter', () => {
    const colliders = new Colliders();
    box(colliders, 'haus', [10, 6, 8], [0, 3, 0]);
    const at = findLanding(site({ colliders }), 1, 0.5)!;
    expect(Math.abs(at.x) > 5.2 || Math.abs(at.z) > 4.2).toBe(true);
    expect(Math.hypot(at.x - 1, at.z - 0.5)).toBeLessThan(8);
  });

  test('Mit Abstand zur Wand, aber nicht durch einen Zaun', () => {
    const colliders = new Colliders();
    box(colliders, 'haus', [40, 6, 8], [0, 3, 0]);
    expect(Math.abs(findLanding(site({ colliders }), 0, 1)!.z)).toBeGreaterThan(7);
    box(colliders, 'zaun', [40, 1, 0.1], [0, 0.5, 6]);
    const at = findLanding(site({ colliders }), 0, 1)!;
    expect(at.z).toBeGreaterThan(4.2);
    expect(at.z).toBeLessThan(6);
  });

  test('Nicht unter einem Dach', () => {
    const colliders = new Colliders();
    box(colliders, 'dach', [6, 0.2, 6], [0, 3, 0]);
    const at = findLanding(site({ colliders }), 0, 0)!;
    expect(Math.max(Math.abs(at.x), Math.abs(at.z))).toBeGreaterThan(3);
  });

  test('Nicht in der Hecke', () => {
    const hedges = [{ line: [[-10, 0, 0], [10, 0, 0]], w: 1.2, h: 2 }] as never;
    expect(Math.abs(findLanding(site({}, { hedges }), 0, 0.1)!.z)).toBeGreaterThanOrEqual(1);
  });

  test('Nicht im Strauch und nicht mit der Kamera darin', () => {
    const shrub = { x: 0, y: 0, z: 0, h: 1.5, r: 1.2, type: 'shrub' } as const;
    const at = findLanding(site({}, { trees: [shrub] }), 0, 0)!;
    expect(Math.hypot(at.x, at.z)).toBeGreaterThanOrEqual(1.6);
    const colliders = new Colliders();
    box(colliders, 'haus', [40, 6, 8], [0, 3, 0]);
    const beside = findLanding(site({ colliders }, { trees: [{ ...shrub, z: 9 }] }), 0, 1)!;
    expect(Math.hypot(beside.x, beside.z + 2.5 - 9)).toBeGreaterThanOrEqual(1.6);
  });

  test('Nicht im Wasser, weder im Graben noch im Weiher noch laut Bodenklasse', () => {
    const ditch = [{ kind: 'line', line: [[0, 0, -10], [0, 0, 10]], width: 3 }] as never;
    expect(Math.abs(findLanding(site({}, { waters: ditch }), 0, 0)!.x)).toBeGreaterThanOrEqual(1.9);
    const pond = [{ kind: 'area', ring: [[-5, 0, -5], [5, 0, -5], [5, 0, 5], [-5, 0, 5], [-5, 0, -5]] }] as never;
    const beside = findLanding(site({}, { waters: pond }), 0, 1)!;
    expect(Math.max(Math.abs(beside.x), Math.abs(beside.z))).toBeGreaterThanOrEqual(5);
    const ground = { ...flatGround, footingAt: (x: number) => (x < 4 ? 'water' : 'grass') } as Site['ground'];
    expect(findLanding(site({ ground }), 0, 0)!.x).toBeGreaterThanOrEqual(4);
  });

  test('Ohne geladene Kachel gibt es keinen Platz', () => {
    expect(findLanding(site({ tileAt: () => null }), 0, 0)).toBeNull();
  });
});

test('Ein Ziel außerhalb der Daten rückt an den Rand der nächsten Kachel', () => {
  const tiles = [{ ix: 0, iz: 0 }, { ix: 1, iz: 0 }];
  expect(intoData(tiles, { x: 249, z: 1 })).toEqual({ x: 249, z: 1 });
  expect(intoData(tiles, { x: 700, z: 100 })).toEqual({ x: 495, z: 100 });
  expect(intoData(tiles, { x: 100, z: -300 })).toEqual({ x: 100, z: 5 });
});
