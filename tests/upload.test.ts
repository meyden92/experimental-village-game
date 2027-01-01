import { globSync, readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { expect, test } from 'vitest';
import { measure, uploadsOf } from '../src/world/upload.ts';

test('Die schnelle Hüllkugel stimmt mit der von three.js überein', () => {
  const quick = new THREE.TorusKnotGeometry(2, 0.4, 60, 9).translate(31, -4, 170);
  const slow = quick.clone();
  measure(quick);
  slow.computeBoundingSphere();
  expect(quick.boundingSphere!.center.distanceTo(slow.boundingSphere!.center)).toBeLessThan(1e-4);
  expect(quick.boundingSphere!.radius).toBeCloseTo(slow.boundingSphere!.radius, 4);
});

test('Geteilte und schon hochgeladene Netze gehen nicht doppelt zur Grafikkarte', () => {
  const there = new Set<object>();
  const known = new Set<object>();
  const renderer = {
    _attributes: { has: (a: object) => there.has(a), update: (a: object) => void there.add(a) },
    _geometries: { has: (g: object) => known.has(g), initGeometry: (g: object) => void known.add(g) },
  } as unknown as THREE.WebGPURenderer;
  const geometry = new THREE.BoxGeometry();
  const group = new THREE.Group().add(new THREE.Mesh(geometry), new THREE.Mesh(geometry));
  const uploads = uploadsOf(renderer, group);
  // Lage, Normale, uv, Index und Hüllkugel
  expect(uploads).toHaveLength(5);
  expect(uploads.reduce((sum, { bytes }) => sum + bytes, 0)).toBe(24 * 8 * 4 + 36 * 2);
  for (const { run } of uploads) run();
  expect(known).toEqual(new Set([geometry]));
  expect(uploadsOf(renderer, group)).toHaveLength(0);
});

test('Kein Puffer gilt als ständig geändert', () => {
  // three.js r188 schickt Puffer mit DynamicDrawUsage bei jedem Zeichnen ganz zur Grafikkarte, auch unverändert. Das waren 18 MB je Bild.
  const found = globSync('src/**/*.ts').filter((file) => readFileSync(file, 'utf8').includes('DynamicDrawUsage'));
  expect(found).toEqual([]);
});
