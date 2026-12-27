import { describe, expect, it } from 'vitest';
import { applyTrackCover, applyTrackKinds, isTrack } from '../src/fields/tracks.ts';
import { COVER } from '../src/ground/cover.ts';
import { KIND } from '../src/ground/kinds.ts';
import { GROUND_PIXELS, TILE_SIZE } from '../src/world/grid.ts';
import type { Road } from '../src/world/schema.ts';

const N = GROUND_PIXELS;
const tile = { ix: 0, iz: 0 };
const middle = TILE_SIZE / 2;
const track = { cls: 'track', width: 3, line: [[-5, 0, middle], [TILE_SIZE + 5, 0, middle]] } as unknown as Road;
const street = { cls: 'residential', surface: 'asphalt', width: 6, line: [[middle, 0, -5], [middle, 0, TILE_SIZE + 5]] } as unknown as Road;
const at = (x: number, z: number) => Math.floor((z * N) / TILE_SIZE) * N + Math.floor((x * N) / TILE_SIZE);
const asphalt = () => new Uint8Array(N * N).fill(KIND.asphalt);
/** Anteil einer Bodenart auf einer Linie im Abstand `off` zur Wegmitte */
const share = (kinds: Uint8Array, off: number, ...wanted: number[]) => {
  let hits = 0;
  for (let i = 0; i < 200; i++) if (wanted.includes(kinds[at(((i + 0.5) / 200) * TILE_SIZE, middle + off)]!)) hits++;
  return hits / 200;
};

describe('Feldwege', () => {
  it('erkennt nur unbefestigte Wege', () => {
    expect(isTrack({ cls: 'track' } as Road)).toBe(true);
    expect(isTrack({ cls: 'track', surface: 'asphalt' } as Road)).toBe(false);
    expect(isTrack(street)).toBe(false);
  });

  it('hat zwei Spuren aus Kies, dazwischen Gras und daneben Wiese', () => {
    const kinds = asphalt();
    applyTrackKinds(kinds, tile, [track], null);
    for (const side of [-0.95, 0.95]) expect(share(kinds, side, KIND['gravel-fine'], KIND['gravel-dark'])).toBeGreaterThan(0.95);
    expect(share(kinds, 0, KIND.meadow)).toBeGreaterThan(0.4);
    expect(share(kinds, 2.1, KIND.meadow)).toBeGreaterThan(0.6);
  });

  it('macht aus falschem Asphalt nur dort Wiese, wo das Luftbild dunkel ist', () => {
    const aerial = (tone: number) => ({ size: 4, data: new Uint8ClampedArray(64).fill(tone) });
    const dark = asphalt(), bright = asphalt();
    applyTrackKinds(dark, tile, [track], aerial(80));
    applyTrackKinds(bright, tile, [track], aerial(190));
    expect(share(dark, 8, KIND.meadow)).toBe(1);
    expect(share(bright, 8, KIND.asphalt)).toBe(1);
    expect(share(dark, 20, KIND.asphalt)).toBe(1);
  });

  it('lässt andere Straßen und Wasser unberührt', () => {
    const kinds = asphalt();
    const wet = at(10, middle + 0.9);
    kinds[wet] = KIND.water;
    applyTrackKinds(kinds, tile, [track, street], null);
    for (const x of [-3, 0, 3]) expect(kinds[at(middle + x, middle)]).toBe(KIND.asphalt);
    expect(kinds[wet]).toBe(KIND.water);
  });

  it('stellt niedriges Gras in die Mitte und lässt die Spuren frei', () => {
    const cover = new Uint8Array(N * N * 4);
    applyTrackCover(cover, tile, [track]);
    let grown = 0, bare = 0;
    for (let x = 1; x < TILE_SIZE; x += 2) {
      grown += cover[at(x, middle) * 4]!;
      bare += cover[at(x, middle + 0.85) * 4]!;
    }
    expect(grown).toBeGreaterThan(bare * 5);
    expect(cover[at(20, middle) * 4 + 2]).toBe(COVER.lawn);
  });
});
