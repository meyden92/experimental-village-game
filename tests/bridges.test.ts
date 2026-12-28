import * as THREE from 'three/webgpu';
import { expect, test } from 'vitest';
import { bridgeGeometry } from '../src/water/bridges.ts';
import { officialBridge } from '../tools/water/crossings.ts';

test('eine Brücke schließt oben an beide Ufer an und zeigt mit allen Flächen nach außen', () => {
  const geometry = bridgeGeometry({ at: [10, 20], along: [0.6, 0.8], half: 2, left: 2, right: 3, heights: [1, 1, 1.5, 1.5] });
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  const top = (across: number) => {
    const from = new THREE.Vector3(10 - 0.8 * across, 9, 20 + 0.6 * across);
    return new THREE.Raycaster(from, new THREE.Vector3(0, -1, 0)).intersectObject(mesh)[0]?.point.y;
  };
  expect(top(-1.99)).toBeCloseTo(1.05, 1);
  expect(top(2.99)).toBeCloseTo(1.5, 1);
  expect(top(4)).toBeUndefined();
  const below = new THREE.Raycaster(new THREE.Vector3(10, -9, 20), new THREE.Vector3(0, 1, 0)).intersectObject(mesh)[0]!;
  expect(below.point.y).toBeGreaterThan(0.9);
});

test('eine amtliche Brücke liegt längs über ihrem Umriss, von Weg zu Weg', () => {
  // 6 x 16 m, der Weg läuft nach Süden, der Graben ist 2 m tief.
  const ring = [[0, 0], [6, 0], [6, 16], [0, 16]] as const;
  const bridge = officialBridge(ring, () => 'gravel', (_, z) => (z > 1 && z < 15 ? -2 : 1));
  expect(bridge.at).toEqual([3, 8]);
  expect(Math.abs(bridge.along[0])).toBe(1);
  expect(bridge.half).toBeCloseTo(2.7);
  expect(bridge.left).toBe(8);
  expect(bridge.heights).toEqual([1, 1, 1, 1]);
  expect(bridge.asphalt).toBeUndefined();
});
