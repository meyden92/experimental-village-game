import { describe, expect, it } from 'vitest';
import { QUALITIES, quality, QUALITY_NAMES, qualityFor } from '../src/core/quality.ts';

describe('Grafikstufe', () => {
  it.each([
    ['ANGLE (Apple, ANGLE Metal Renderer: Apple M5, Unspecified Version)', 'mac'],
    ['ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Max, Unspecified Version)', 'hoch'],
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 (0x00002D05) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'hoch'],
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 (0x00002F04) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'max'],
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 5090 (0x00002B85) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'max'],
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 Laptop GPU (0x00002F04) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'hoch'],
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 2060 (0x00001F08) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'mac'],
    ['ANGLE (AMD, AMD Radeon RX 9070 XT Direct3D11 vs_5_0 ps_5_0, D3D11)', 'max'],
    ['ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)', 'hoch'],
    ['ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'mac'],
    ['', 'mac'],
  ])('passt zu %s', (card, name) => expect(qualityFor(card)).toBe(name));

  it('ist in Tests die für das MacBook', () => expect(quality.name).toBe('mac'));

  it('zeigt in höheren Stufen nirgends weniger', () => {
    const values = QUALITY_NAMES.map((name) => QUALITIES[name]);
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
