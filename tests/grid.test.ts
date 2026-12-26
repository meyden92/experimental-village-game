import { expect, test } from 'vitest';
import { gameToUtm, tileAt, tileId, utmToGame } from '../src/world/grid.ts';

test('der Nullpunkt liegt bei UTM32 668700 / 5394300 und 376 m', () => {
  expect(utmToGame(668700, 5394300, 376)).toEqual([0, 0, 0]);
});

test('Osten ist +x, Norden ist -z', () => {
  expect(utmToGame(668710, 5394320, 377)).toEqual([10, 1, -20]);
});

test('gameToUtm kehrt utmToGame um', () => {
  expect(gameToUtm(...utmToGame(668102, 5394798, 376.7))).toEqual([668102, 5394798, expect.closeTo(376.7)]);
});

test.each([
  [0, 0, '0_0'],
  [249.99, 249.99, '0_0'],
  [250, 0, '1_0'],
  [-0.01, -250, '-1_-1'],
  [-592, -510, '-3_-3'],
])('Punkt %d, %d liegt in Kachel %s', (x, z, id) => {
  expect(tileId(tileAt(x, z))).toBe(id);
});
