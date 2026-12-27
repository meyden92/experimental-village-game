import { expect, test } from 'vitest';
import * as THREE from 'three/webgpu';
import sprigs from '../tools/yard/plants/sprigs.json';
import { leavesFromCards } from '../src/yard/leaves.ts';

/** Eine Zweigkarte im oberen linken Viertel des Bogens, 0,4 m hoch, aufrecht in der Ebene z = 0 */
function card(): THREE.BufferGeometry {
  const rows = [0, 0.5, 1];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(rows.flatMap((t) => [-0.2, t * 0.4, 0, 0.2, t * 0.4, 0]), 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(rows.flatMap(() => [0, 0, 1, 0, 0, 1]), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(rows.flatMap((t) => [0, 0.5 - t * 0.5, 0.5, 0.5 - t * 0.5]), 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(rows.flatMap(() => [0.5, 0.3, 0.7, 1, 0.5, 0.3, 0.7, 1]), 4));
  geometry.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5]);
  return geometry;
}

test('aus einer Karte werden einzelne Blätter an ihrer Stelle', () => {
  for (const plan of Object.values(sprigs)) {
    for (const round of [true, false]) {
      const leaves = leavesFromCards(card(), plan, { take: 10, size: 1, round });
      const corners = round ? 6 : 4;
      expect(leaves.getAttribute('position').count).toBe(10 * corners);
      expect(leaves.getIndex()!.count).toBe(10 * (corners - 2) * 3);
      expect(Math.max(...leaves.getIndex()!.array)).toBe(10 * corners - 1);
      leaves.computeBoundingBox();
      const { min, max } = leaves.boundingBox!;
      // Blätter dürfen kippen und hängen, aber nicht vom Zweig wegfliegen
      expect(min.x).toBeGreaterThan(-0.35);
      expect(max.x).toBeLessThan(0.35);
      expect(min.y).toBeGreaterThan(-0.15);
      expect(max.y).toBeLessThan(0.5);
      expect(max.z - min.z).toBeGreaterThan(0.03);
    }
  }
});

test('Bildvorlagen liegen ganz in einem Viertel des Bogens', () => {
  for (const { pictures } of Object.values(sprigs)) {
    expect(pictures.length).toBeGreaterThan(20);
    for (const [x0, y0, x1, y1] of pictures as number[][]) {
      expect(Math.floor(x0! * 2)).toBe(Math.floor(x1! * 2));
      expect(Math.floor(y0! * 2)).toBe(Math.floor(y1! * 2));
    }
  }
});
