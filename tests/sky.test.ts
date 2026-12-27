import * as THREE from 'three/webgpu';
import { expect, test } from 'vitest';
import { clearSky, elevationToV, LiveSky, skyIrradiance, skyTable } from '../src/sky/sky-table.ts';
import { MOODS } from '../src/sky/moods.ts';
import { sunDirection } from '../src/sky/sun.ts';

const { sky } = MOODS.abend;
const sun = sunDirection(MOODS.abend.sun.elevation, MOODS.abend.sun.azimuth);

test('die Sonne steht wie im Stilblatt', () => {
  expect(sun.x).toBeCloseTo(-0.889, 2);
  expect(sun.y).toBeCloseTo(0.454, 2);
  expect(sun.z).toBeCloseTo(-0.062, 2);
});

test('der Himmel ist oben blau und am Horizont hell und fast farblos', () => {
  const top = clearSky(sky, new THREE.Vector3(0, 1, 0), sun);
  const horizon = clearSky(sky, new THREE.Vector3(1, 0, 0), sun);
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
  const sh = skyIrradiance(sky, sun);
  const up = sh.getIrradianceAt(new THREE.Vector3(0, 1, 0), new THREE.Vector3());
  const down = sh.getIrradianceAt(new THREE.Vector3(0, -1, 0), new THREE.Vector3());
  expect(up.z).toBeGreaterThan(5 * Math.abs(down.z));
});

test('jede Stimmung steht über dem Horizont und hat gültige Himmelsfarben', () => {
  for (const mood of Object.values(MOODS)) {
    const at = sunDirection(mood.sun.elevation, mood.sun.azimuth);
    expect(at.y).toBeGreaterThan(0.1);
    for (const y of [0, 0.1, 0.5, 1]) {
      const color = clearSky(mood.sky, new THREE.Vector3(Math.sqrt(1 - y * y), y, 0), at);
      expect(Math.min(color.x, color.y, color.z)).toBeGreaterThan(0);
    }
  }
});

test('der laufende Himmel gilt erst, wenn er ganz gerechnet ist, und gleicht dann dem beim Start', () => {
  const { dunst, regen } = MOODS;
  const at = (mood: typeof dunst) => sunDirection(mood.sun.elevation, mood.sun.azimuth);
  const live = new LiveSky(dunst.sky, at(dunst));
  const pixels = () => Array.from(live.table.image.data as unknown as Uint16Array);
  const before = pixels();
  live.want(dunst.sky, at(dunst));
  expect(live.update()).toBe(false);

  live.want(regen.sky, at(regen));
  let frames = 1;
  while (!live.update()) {
    expect(pixels()).toEqual(before);
    expect(++frames).toBeLessThan(100);
  }
  expect(frames).toBeGreaterThan(1);
  expect(pixels()).toEqual(Array.from(skyTable(regen.sky, at(regen)).image.data as unknown as Uint16Array));
  const expected = skyIrradiance(regen.sky, at(regen)).coefficients;
  live.coefficients.forEach((c, i) => expect(c.distanceTo(expected[i]!)).toBeLessThan(1e-9));

  live.want(dunst.sky, at(dunst));
  expect(live.update(true)).toBe(true);
  expect(pixels()).toEqual(before);
});
