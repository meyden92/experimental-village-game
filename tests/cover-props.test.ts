import { expect, it } from 'vitest';
import { applyProps } from '../src/ground/cover-props.ts';
import { COVER } from '../src/ground/cover.ts';
import type { TileProps } from '../src/props/format.ts';
import { GROUND_PIXELS } from '../src/world/grid.ts';

const at = (x: number, z: number) => (Math.floor(z * 4) * GROUND_PIXELS + Math.floor(x * 4)) * 4;
const lawn = () => {
  const cover = new Uint8Array(GROUND_PIXELS ** 2 * 4);
  for (let i = 0; i < cover.length; i += 4) cover.set([255, 10, COVER.lawn, 0], i);
  return cover;
};
const props = (part: Partial<TileProps>): TileProps => ({ version: 1, models: ['auto-klein', 'waeschespinne'], colors: [], items: [], fences: [], signs: [], ...part });

it('nimmt das Gras unter einem gedrehten Auto weg, nicht daneben', () => {
  const cover = lawn();
  applyProps(cover, { ix: 0, iz: 0 }, props({ items: [[0, 50, 50, 90]] }));
  // 3,65 m lang, nach der Drehung in Richtung x
  expect(cover[at(51.5, 50)]).toBe(0);
  expect(cover[at(50, 51.5)]).toBe(255);
});

it('lässt es unter der Wäschespinne stehen und am Zaun höher werden', () => {
  const cover = lawn();
  applyProps(cover, { ix: 0, iz: 0 }, props({ items: [[1, 20, 20, 0]], fences: [[0, -1, 10, 10, 14, 10, 0]] }));
  expect(cover[at(20, 20)]).toBe(255);
  expect(cover[at(12, 10) + 1]).toBeGreaterThan(20);
  expect(cover[at(12, 12) + 1]).toBe(10);
});
