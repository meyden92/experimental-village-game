import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { distanceToSquare, levelFor, splitTile } from '../src/world/cells.ts';
import { houseGeometry } from '../src/world/plain/houses.ts';
import type { Building, TileEntry } from '../src/world/schema.ts';

const entry = { id: '-3_-2', ix: -3, iz: -2 } as TileEntry;

describe('Zellen', () => {
  it('decken die Kachel ohne Lücke und Überlappung', () => {
    const cells = splitTile(entry, 62.5);
    expect(cells).toHaveLength(16);
    for (const [x, z] of [[-750, -500], [-687.5, -437.5], [-500.01, -250.01], [-600, -300]] as const) {
      expect(cells.filter((c) => c.contains(x, z))).toHaveLength(1);
    }
    expect(cells.some((c) => c.contains(-500, -300))).toBe(false);
  });

  it('messen die Entfernung zum Rand', () => {
    expect(distanceToSquare(5, 5, 0, 0, 10)).toBe(0);
    expect(distanceToSquare(13, 14, 0, 0, 10)).toBe(5);
  });
});

describe('Stufen', () => {
  const levels = [{ until: 100 }, { until: 300 }];
  it('richten sich nach der Entfernung', () => {
    expect([0, 100, 101, 300, 301].map((d) => levelFor(levels, d, null))).toEqual([0, 0, 1, 1, null]);
  });
  it('werden sofort feiner und erst mit Abstand gröber', () => {
    expect(levelFor(levels, 99, 1)).toBe(0);
    expect(levelFor(levels, 110, 0)).toBe(0);
    expect(levelFor(levels, 120, 0)).toBe(1);
    expect(levelFor(levels, 310, 1)).toBe(1);
    expect(levelFor(levels, 400, 1)).toBe(null);
  });
});

it('Hausflächen zeigen nach außen, auch mit Loch', () => {
  const box: Pick<Building, 'surfaces' | 'roofColor' | 'kind'> = {
    kind: 'building',
    roofColor: null,
    surfaces: [
      {
        t: 'roof',
        ring: [[0, 3, 0], [0, 3, 10], [10, 3, 10], [10, 3, 0]],
        holes: [[[4, 3, 4], [6, 3, 4], [6, 3, 6], [4, 3, 6]]],
      },
      { t: 'wall', ring: [[0, 0, 10], [10, 0, 10], [10, 3, 10], [0, 3, 10]] },
      { t: 'wall', ring: [[0, 0, 0], [0, 0, 10], [0, 3, 10], [0, 3, 0]] },
      { t: 'wall', ring: [[10, 0, 0], [0, 0, 0], [0, 3, 0], [10, 3, 0]] },
      { t: 'wall', ring: [[10, 0, 10], [10, 0, 0], [10, 3, 0], [10, 3, 10]] },
    ],
  };
  const geometry = houseGeometry([box as Building], { x: 0, z: 0 })!;
  const { position, normal } = geometry.attributes;
  let area = 0;
  for (let i = 0; i < position!.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(position!, i + k)) as [
      THREE.Vector3,
      THREE.Vector3,
      THREE.Vector3,
    ];
    const face = b.sub(a).cross(c.sub(a));
    const expected = new THREE.Vector3().fromBufferAttribute(normal!, i);
    expect(face.dot(expected)).toBeGreaterThan(0);
    const center = a.sub(new THREE.Vector3(5, 1.5, 5));
    expect(center.dot(expected)).toBeGreaterThan(0);
    area += face.length() / 2;
  }
  expect(area).toBeCloseTo(4 * 30 + 100 - 4);
});
