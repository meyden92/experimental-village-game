import * as THREE from 'three/webgpu';
import { expect, test } from 'vitest';
import { clearSky, elevationToV, skyIrradiance } from '../src/sky/sky-table.ts';
import { SUN, sunDirection } from '../src/sky/sun.ts';

const sun = sunDirection(SUN.elevation, SUN.azimuth);

test('die Sonne steht wie im Stilblatt', () => {
  expect(sun.x).toBeCloseTo(-0.889, 2);
  expect(sun.y).toBeCloseTo(0.454, 2);
  expect(sun.z).toBeCloseTo(-0.062, 2);
});

test('der Himmel ist oben blau und am Horizont hell und fast farblos', () => {
  const top = clearSky(new THREE.Vector3(0, 1, 0), sun);
  const horizon = clearSky(new THREE.Vector3(1, 0, 0), sun);
  expect(top.z / top.x).toBeGreaterThan(2);
  expect(horizon.z / horizon.x).toBeLessThan(1.2);
  expect(horizon.y).toBeGreaterThan(2 * top.y);
});

test('die Himmelstabelle ist am Horizont am dichtesten', () => {
  expect(elevationToV(0)).toBe(0.5);
  expect(elevationToV(1)).toBe(1);
  expect(elevationToV(0.01)).toBeCloseTo(0.55);
});

test('eine Fläche nach oben bekommt mehr Himmelslicht als eine nach unten', () => {
  const sh = skyIrradiance(sun);
  const up = sh.getIrradianceAt(new THREE.Vector3(0, 1, 0), new THREE.Vector3());
  const down = sh.getIrradianceAt(new THREE.Vector3(0, -1, 0), new THREE.Vector3());
  expect(up.z).toBeGreaterThan(5 * Math.abs(down.z));
});
