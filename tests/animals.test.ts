import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import pastures from '../data/pastures.json' with { type: 'json' };
import { Herd, LOWER, PACE, RAISE, type Pasture } from '../src/animals/herd.ts';
import { random as seeded } from '../src/audio/synth.ts';

const PLACES = [{ x: 0, z: 0, yaw: 0 }, { x: 3, z: 1, yaw: 2 }, { x: -2, z: 4, yaw: 4 }];
const field = (seed: number, radius = 8): Pasture => ({ random: seeded(seed), free: (x, z) => Math.hypot(x, z) < radius });

describe('Schafe', () => {
  test.each([10, 30, 60])('sie bleiben auf der Weide und nie ineinander, bei %s Bildern je Sekunde', (fps) => {
    const herd = new Herd(PLACES, field(fps));
    const modes = new Set<string>();
    let way = 0;
    for (let t = 0; t < 400; t += 1 / fps) {
      const before = herd.sheep.map(({ x, z }) => [x, z] as const);
      herd.update(1 / fps, null);
      herd.sheep.forEach((sheep, i) => {
        modes.add(sheep.mode);
        const step = Math.hypot(sheep.x - before[i]![0], sheep.z - before[i]![1]);
        expect(step).toBeLessThanOrEqual((PACE / fps) * 1.001);
        way += step;
        expect(Math.hypot(sheep.x, sheep.z)).toBeLessThan(8);
        for (const other of herd.sheep) if (other !== sheep) expect(Math.hypot(other.x - sheep.x, other.z - sheep.z)).toBeGreaterThan(0.8);
      });
    }
    expect(modes).toEqual(new Set(['graze', 'raise', 'stand', 'lower', 'walk']));
    expect(way).toBeGreaterThan(5);
  });

  test('vor der Katze heben sie den Kopf, kommt sie ganz nah, gehen sie weg', () => {
    const herd = new Herd([PLACES[0]!], field(4));
    const [sheep] = herd.sheep;
    const cat = { x: 0, z: 3, speed: 0.5 };
    for (let t = 0; t < 4; t += 1 / 30) herd.update(1 / 30, cat);
    expect(sheep!.mode).toBe('stand');
    expect(sheep!.watching).toBe(true);
    cat.z = 0.9;
    for (let t = 0; t < 4; t += 1 / 30) herd.update(1 / 30, cat);
    expect(Math.hypot(sheep!.x - cat.x, sheep!.z - cat.z)).toBeGreaterThan(1.3);
  });

  test('Modell und Verhalten passen zusammen', () => {
    const file = readFileSync(new URL('../public/animals/schaf.glb', import.meta.url));
    const gltf = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString()) as {
      animations: { name: string; samplers: { input: number }[] }[];
      accessors: { max?: number[] }[];
    };
    const length = (name: string) => Math.max(...gltf.animations.find((a) => a.name === name)!.samplers.map((s) => gltf.accessors[s.input]!.max![0]!));
    expect(length('heben')).toBeCloseTo(RAISE, 1);
    expect(length('senken')).toBeCloseTo(LOWER, 1);
    for (const name of ['ruhe', 'grasen', 'gehen']) expect(length(name)).toBeGreaterThan(1);
  });

  test('alle Schafe stehen beim Start innerhalb ihrer Weide und mit Abstand', () => {
    for (const { sheep, border } of pastures) {
      const xs = border.map(([x]) => x!);
      const zs = border.map(([, z]) => z!);
      sheep.forEach((a, i) => {
        expect(a.x).toBeGreaterThan(Math.min(...xs));
        expect(a.x).toBeLessThan(Math.max(...xs));
        expect(a.z).toBeGreaterThan(Math.min(...zs));
        expect(a.z).toBeLessThan(Math.max(...zs));
        for (const b of sheep.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(1.5);
      });
    }
  });
});
