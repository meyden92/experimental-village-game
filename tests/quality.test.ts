import { describe, expect, it, vi } from 'vitest';
import { assemble, chosenQuality, parseParts, PART_LEVELS, QUALITIES, quality, qualityFor } from '../src/core/quality.ts';

describe('Grafikstufe', () => {
  it.each([
    ['ANGLE (Apple, ANGLE Metal Renderer: Apple M5, Unspecified Version)', 'mac'],
    ['ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Max, Unspecified Version)', 'hoch'],
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 (0x00002D05) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'hoch'],
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 (0x00002F04) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'hoch'],
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 5090 (0x00002B85) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'hoch'],
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 Laptop GPU (0x00002F04) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'hoch'],
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 2060 (0x00001F08) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'mac'],
    ['ANGLE (AMD, AMD Radeon RX 9070 XT Direct3D11 vs_5_0 ps_5_0, D3D11)', 'hoch'],
    ['ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)', 'hoch'],
    ['ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'mac'],
    ['', 'mac'],
  ])('passt zu %s', (card, name) => expect(qualityFor(card)).toBe(name));

  it('ist in Tests die für das MacBook', () => expect(quality.name).toBe('mac'));

  it('nimmt einzeln gewählte Teile und lässt den Rest der Stufe', () => {
    const mixed = assemble('hoch', { grass: 'mac', shadows: 'niedrig' });
    expect(mixed).toMatchObject({ name: 'hoch', grass: QUALITIES.mac.grass, detail: QUALITIES.hoch.detail, drawnPixels: QUALITIES.hoch.drawnPixels });
    expect(mixed.shadows.samples).toBeLessThan(QUALITIES.mac.shadows.samples);
    expect(assemble('mac', {})).toEqual(QUALITIES.mac);
  });

  it('übergeht gespeicherte Teile, die es nicht gibt', () => {
    expect(parseParts('{"grass":"hoch","detail":"riesig","katze":"hoch"}')).toEqual({ grass: 'hoch' });
    expect(parseParts('kaputt')).toEqual({});
  });

  it('macht aus dem früheren „Maximal“ „Hoch“', () => {
    expect(parseParts('{"grass":"max"}')).toEqual({ grass: 'hoch' });
    vi.stubGlobal('localStorage', { getItem: () => 'max' });
    expect(chosenQuality()).toBe('hoch');
    vi.unstubAllGlobals();
  });

  it('zeigt in höheren Stufen nirgends weniger', () => {
    const values = PART_LEVELS.map((level) => assemble(level === 'niedrig' ? 'mac' : level, { shadows: level, grass: level, detail: level }));
    for (const [i, next] of values.slice(1).entries()) {
      const last = values[i]!;
      const pairs = [
        [last.shownPixels, next.shownPixels], [last.drawnPixels, next.drawnPixels], [last.occlusion, next.occlusion],
        [last.grass.reach, next.grass.reach], [last.grass.density, next.grass.density], [last.detail, next.detail], [last.shadows.samples, next.shadows.samples],
        ...last.shadows.size.map((size, map) => [size, next.shadows.size[map]!]),
        ...last.shadows.frames.map((frames, map) => [next.shadows.frames[map]!, frames]),
      ];
      for (const [low, high] of pairs) expect(high).toBeGreaterThanOrEqual(low!);
    }
  });
});
