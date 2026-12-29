import { describe, expect, test } from 'vitest';
import { random as seeded } from '../src/audio/synth.ts';
import { Pigeons, SKY, Swallows, type Air } from '../src/birds/sky-flight.ts';

/** Ebene mit einem 9 m hohen Haus */
const air = (seed: number): Air => ({
  random: seeded(seed),
  floor: (x, z) => (Math.abs(x - 20) < 6 && Math.abs(z) < 6 ? 9 : 0),
  open: (x, z) => Math.hypot(x - 20, z) > 14,
});
const eye = { x: 0, y: 0, z: 0 };

describe('Vögel am Himmel', () => {
  test.each([['Schwalben', Swallows], ['Tauben', Pigeons]] as const)('%s bleiben in der Nähe und fliegen in kein Haus', (_, Flock) => {
    const world = air(3);
    const flock = new Flock(8, world);
    let farthest = 0;
    let inside = 0;
    for (let t = 0; t < 180; t += 1 / 30) {
      flock.update(1 / 30, eye);
      for (const b of flock.birds) {
        expect(b.y).toBeGreaterThan(0.3);
        if (b.y < world.floor(b.x, b.z)) inside++;
        farthest = Math.max(farthest, Math.hypot(b.x, b.z));
      }
    }
    expect(inside).toBe(0);
    expect(farthest).toBeLessThan(130);
  });

  test('abends ziehen sie fort, morgens kommen sie von weit her', () => {
    const flock = new Swallows(6, air(5));
    flock.update(1 / 30, eye);
    flock.asleep = true;
    for (let t = 0; t < 40; t += 1 / 30) flock.update(1 / 30, eye);
    expect(flock.state).toBe('gone');
    flock.asleep = false;
    for (let t = 0; t < 2.1 && flock.state === 'gone'; t += 1 / 30) flock.update(1 / 30, eye);
    for (const b of flock.birds) expect(Math.hypot(b.x, b.z)).toBeGreaterThan(SKY.arrive - 20);
  });
});
