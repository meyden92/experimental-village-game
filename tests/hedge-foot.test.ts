import { describe, expect, it } from 'vitest';
import { hedgeFoot } from '../src/ground/hedge-foot.ts';
import { besideHedge, soilUnderHedges, stretches } from '../src/ground/hedge-soil.ts';
import { KIND } from '../src/ground/kinds.ts';
import { GROUND_PIXELS } from '../src/world/grid.ts';

const TILE = { ix: 0, iz: 0 };
const N = GROUND_PIXELS;
const hedge = { line: [[20, 0, 50], [60, 0, 50]], w: 1, h: 1.5 } as never;
const at = (kinds: Uint8Array, x: number, z: number) => kinds[Math.floor(z * 4) * N + Math.floor(x * 4)];

describe('Heckenfuß', () => {
  it('legt Erde unter die Hecke und lässt den Belag daneben und die Fahrbahn', () => {
    const kinds = new Uint8Array(N * N).fill(KIND.gravel);
    for (let r = 0; r < N; r++) kinds.fill(KIND.asphalt, r * N + 50 * 4, r * N + 60 * 4);
    soilUnderHedges(kinds, TILE, [hedge]);
    for (let x = 21; x < 49; x++) expect(at(kinds, x, 50)).toBe(KIND.soil);
    expect(at(kinds, 55, 50)).toBe(KIND.asphalt);
    expect(at(kinds, 30, 51.2)).toBe(KIND.gravel);
    expect(at(kinds, 30, 48.8)).toBe(KIND.gravel);
  });

  it('streut nur an Hecken, an derselben Stelle immer gleich', () => {
    const kinds = new Uint8Array(N * N).fill(KIND.gravel);
    const field = () => hedgeFoot(kinds, [hedge], TILE, 8, 12, 4, () => 0);
    const places = [...field().values()].flatMap((own) => Array.from({ length: own.length / 8 }, (_, i) => [own[i * 8]!, own[i * 8 + 2]!] as const));
    expect(places.length).toBeGreaterThan(100);
    expect(places.every(([x, z]) => besideHedge(stretches([hedge]), x, z) <= 0.6)).toBe(true);
    expect(field()).toEqual(field());
    expect(hedgeFoot(kinds, [hedge], TILE, 8, 30, 4, () => 0).size).toBe(0);
  });
});
