import { expect, test } from 'vitest';
import { Deck, moodOf, pitchFor, type Situation } from '../src/audio/calls.ts';

const AT_EASE: Situation = { swimming: false, rain: 0, lying: false, watching: false, speed: 0 };

test.each([
  ['steht', {}, 'call'],
  ['läuft', { speed: 3 }, 'greet'],
  ['sieht einen Vogel', { watching: true }, 'prey'],
  ['rennt an einem Vogel vorbei', { watching: true, speed: 5 }, 'greet'],
  ['liegt, auch neben einem Vogel', { lying: true, watching: true }, 'sleepy'],
  ['steht im Regen', { rain: 0.8 }, 'unhappy'],
  ['schwimmt', { swimming: true, speed: 1 }, 'unhappy'],
] as const)('die Katze %s', (_, change, mood) => {
  expect(moodOf({ ...AT_EASE, ...change })).toBe(mood);
});

test('jeder Laut kommt einmal dran, bevor einer wiederkommt, und nie zweimal hintereinander', () => {
  const deck = new Deck([1, 2, 3, 4]);
  let last: number | undefined;
  for (let round = 0; round < 50; round++) {
    const drawn = [0, 0, 0, 0].map(() => deck.draw()!);
    expect(new Set(drawn).size).toBe(4);
    expect(drawn[0]).not.toBe(last);
    last = drawn[3];
  }
  expect(new Deck([]).draw()).toBeUndefined();
  expect(new Deck(['einer']).draw()).toBe('einer');
});

test('kleine Katzen klingen höher als große', () => {
  expect(pitchFor(0.8)).toBeGreaterThan(1);
  expect(pitchFor(1.25)).toBeLessThan(1);
});
