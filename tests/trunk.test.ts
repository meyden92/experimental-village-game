import { readFileSync } from 'node:fs';
import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Matrix4, TubeGeometry, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { expect, test } from 'vitest';
import { Colliders } from '../src/cat/collision.ts';
import { buildGrown, FORMS, readGrown } from '../src/ground/plants/shape.ts';
import { trunkSolid } from '../src/yard/trunk.ts';

const tube = (points: number[][], r: number): BufferGeometry => new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p))), 40, r, 9);

/** Abstand der Körperfläche von einem Punkt in der Höhe y, von Westen her */
function gap(solid: BufferGeometry, x: number, y: number): number {
  const colliders = new Colliders();
  colliders.add('baum', solid);
  const hit = colliders.closest(new Vector3(x - 0.3, y, 0), 0.6, 'all', true)!;
  return x - hit.point.x;
}

test('der Körper folgt einem krummen Stamm und übergeht Äste', () => {
  const stem = tube([[0, -0.2, 0], [0.02, 1, 0], [0.4, 2.2, 0], [0.5, 4, 0]], 0.06);
  const branch = tube([[0.03, 1.1, 0], [0.5, 1.4, 0.4], [1.2, 1.6, 1]], 0.02);
  const solid = trunkSolid(mergeGeometries([stem, branch])!, new Matrix4(), 3);
  expect(gap(solid, 0, 0.5)).toBeCloseTo(0.06, 1);
  expect(gap(solid, 0.4, 2.2)).toBeGreaterThan(0.02);
  // In der Biegung liegt zwischen zwei Ringen eine Sehne, deshalb einige Zentimeter Spiel.
  expect(gap(solid, 0.4, 2.2)).toBeLessThan(0.12);
  solid.computeBoundingBox();
  expect(solid.boundingBox!.max.x).toBeLessThan(0.65);
});

test('mehrere Stämme aus einer Wurzel bleiben einzeln, dazwischen kommt die Katze durch', () => {
  const pair = [-0.25, 0.25].map((x) => tube([[x, -0.2, 0], [x * 1.2, 1, 0], [x * 2, 3, 0]], 0.05));
  const colliders = new Colliders();
  colliders.add('baum', trunkSolid(mergeGeometries(pair)!, new Matrix4(), 2));
  expect(colliders.overlaps(new Vector3(0, 0.3, 0), 0.1)).toBe(false);
  expect(colliders.overlaps(new Vector3(0.27, 0.3, 0), 0.1)).toBe(true);
});

test('die Laubbäume des Dorfs sind so dick wie gezeichnet', () => {
  const file = readFileSync('public/ground/plants.bin');
  const grown = readGrown(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer);
  let trees = 0;
  for (const [i, { shape, seed }] of FORMS.entries()) {
    if (!grown[i] || shape.crown === 'bush') continue;
    const { position, index } = buildGrown(shape, seed, grown[i])[0]!.wood!;
    const wood = new BufferGeometry().setAttribute('position', new BufferAttribute(position, 3)).setIndex(new BufferAttribute(index, 1));
    const started = performance.now();
    const solid = trunkSolid(wood, new Matrix4(), shape.height * 0.72, 0.3);
    if (process.env['LAUT']) process.stdout.write(`${i} ${shape.trunk} ${(performance.now() - started).toFixed(0)} ms ${solid.index!.count / 3}\n`);
    // Auf Krallenhöhe liegt der Körper überall an der Rinde.
    const colliders = new Colliders();
    colliders.add('baum', solid);
    const [low, high] = grown[i].limbs[0]!.flatMap((p, k, all) => (all[k + 1] && p.at[1] <= 0.46 && all[k + 1]!.at[1] > 0.46 ? [p, all[k + 1]!] : []));
    const t = (0.46 - low!.at[1]) / (high!.at[1] - low!.at[1]);
    const mix = (a: number, b: number) => a + (b - a) * t;
    const [x, z, r] = [mix(low!.at[0], high!.at[0]), mix(low!.at[2], high!.at[2]), mix(low!.radius, high!.radius)];
    for (let a = 0; a < 6; a++) {
      const out = new Vector3(x + Math.sin(a) * (r + 0.2), 0.46, z + Math.cos(a) * (r + 0.2));
      const hit = colliders.closest(out, 0.4, 'all', true)!;
      expect(Math.abs(hit.point.distanceTo(out) - 0.2)).toBeLessThan(0.05);
    }
    trees++;
  }
  expect(trees).toBeGreaterThan(5);
});
