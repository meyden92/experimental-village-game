import { describe, expect, it } from 'vitest';
import { groupStock, NearFirst } from '../src/ground/plants/groups.ts';
import { STRIDE } from '../src/ground/plants/stock.ts';

const extents = [{ height: 8, radius: 3, half: 0 }, { height: 1.5, radius: 0.5, half: 1.2 }];
let seed = 3;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const source = new Float32Array(Array.from({ length: 400 }, (_, n) => [
  random() * 250 - 120, random() * 3, random() * 250 - 700, n, random() + 0.5, random() + 0.5, random() + 0.5, 20, n % 2,
]).flat());

describe('nach Feldern geordneter Pflanzenbestand', () => {
  const { stock, spheres, groups } = groupStock(source, extents);
  const rows = (array: Float32Array) => Array.from({ length: array.length / STRIDE }, (_, i) => array.slice(i * STRIDE, (i + 1) * STRIDE).join());

  it('behält jede Pflanze unverändert', () => {
    expect(STRIDE).toBe(9);
    expect(rows(stock).sort()).toEqual(rows(source).sort());
  });

  it('deckt mit den Gruppen die ganze Liste ab', () => {
    let next = 0;
    for (const { from, to } of groups) {
      expect(from).toBe(next);
      next = to;
    }
    expect(next).toBe(stock.length);
    expect(groups.length).toBeLessThan(100);
  });

  it('schließt die Kugel jeder Pflanze in die ihrer Gruppe ein', () => {
    for (const group of groups) {
      for (let i = group.from / STRIDE; i < group.to / STRIDE; i++) {
        const [x, y, z, r] = spheres.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
        expect(Math.hypot(x - group.x, y - group.y, z - group.z) + r).toBeLessThanOrEqual(group.radius + 1e-3);
        expect(y - r).toBeLessThan(stock[i * STRIDE + 1]!);
      }
    }
  });
});

describe('Reihenfolge von vorn nach hinten', () => {
  it('gibt jede Pflanze einmal heraus, nahe zuerst, und ist danach leer', () => {
    const order = new NearFirst<string>();
    const distances = Array.from({ length: 5000 }, () => random() * 200);
    distances.forEach((distance, i) => order.add('Feld', i, distance));
    const out: number[] = [];
    order.drain((item, i) => {
      expect(item).toBe('Feld');
      out.push(i);
    });
    expect([...out].sort((a, b) => a - b)).toEqual(distances.map((_, i) => i));
    let farthest = 0;
    for (const i of out) {
      expect(distances[i]!).toBeGreaterThan(farthest - 8);
      farthest = Math.max(farthest, distances[i]!);
    }
    order.drain(() => expect.unreachable());
  });
});
