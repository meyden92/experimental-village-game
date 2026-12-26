import { expect, test } from 'vitest';
import start from '../data/start.json';
import { loadCameras, selectCameras } from '../tools/lib/cameras.ts';
import { sunDirection } from '../src/sky/daylight.ts';

test('data/cameras.json ist gültig', () => {
  expect(loadCameras().length).toBeGreaterThan(0);
});

test('unbekannte Kamerapunkte werden mit Namen gemeldet', () => {
  expect(() => selectCameras(['gibt-es-nicht'])).toThrow('gibt-es-nicht');
});

test('der Startplatz liegt im Hof von Neuburger Straße 19a', () => {
  const house = [-598, -498] as const;
  expect(Math.hypot(start.position[0]! - house[0], start.position[2]! - house[1])).toBeLessThan(20);
});

test('die Abendsonne steht im Westen', () => {
  const sun = sunDirection(28.7, 272);
  expect(sun.x).toBeLessThan(-0.8);
  expect(sun.y).toBeCloseTo(0.48, 2);
});
