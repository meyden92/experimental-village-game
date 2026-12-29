import { afterEach, expect, test } from 'vitest';
import { depthAt, touchAt } from '../src/prints/shape.ts';
import { Tread, type Spot } from '../src/prints/tread.ts';
import { pools, puddleAt } from '../src/sky/wetness.ts';
import { WeatherSystem } from '../src/weather/weather.ts';

const paving: Spot = { footing: 'stone', up: 1, water: 0, snow: 0, damp: 0 };
afterEach(() => void (pools.value = 0));

test('trockene Pfoten hinterlassen auf Pflaster nichts', () => {
  expect(new Tread().step(0, paving)).toBeNull();
});

test('nach einer Pfütze werden die Tapser mit jedem Schritt schwächer und hören auf', () => {
  const tread = new Tread();
  expect(tread.step(1, { ...paving, water: 1 })).toBeNull();
  const steps = Array.from({ length: 30 }, () => tread.step(1, paving)?.strength ?? 0);
  expect(steps[0]).toBe(1);
  for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeLessThanOrEqual(steps[i - 1]!);
  const seen = steps.filter((s) => s > 0).length;
  expect(seen).toBeGreaterThan(8);
  expect(seen).toBeLessThan(20);
  // Nur die eine Pfote war nass.
  expect(tread.step(2, paving)).toBeNull();
});

test('Gras streift nasse Pfoten ab, ohne Spuren zu zeigen', () => {
  const tread = new Tread();
  tread.soak();
  for (let i = 0; i < 4; i++) expect(tread.step(0, { ...paving, footing: 'grass' })).toBeNull();
  expect(tread.step(0, paving)!.strength).toBeLessThan(0.2);
});

test('Schnee gibt nach, unter dem Vordach bleiben danach nasse Tapser', () => {
  const tread = new Tread();
  expect(tread.step(0, { ...paving, footing: 'grass', snow: 1 })).toEqual({ kind: 'snow', strength: 1 });
  expect(tread.step(0, paving)).toMatchObject({ kind: 'wet' });
  expect(new Tread().step(0, { ...paving, snow: 1, up: 0.6 })).toBeNull();
});

test('der Abdruck hat vier Zehen und einen Ballen, im Schnee mit Wulst am Rand', () => {
  expect(touchAt(0, -0.5)).toBe(1);
  for (const [x, y] of [[-1.16, 0.38], [-0.45, 1.12], [0.46, 1.17], [1.17, 0.44]] as const) expect(touchAt(x, y)).toBe(1);
  expect(touchAt(0, 0.45)).toBe(0);
  expect(touchAt(0, 1.2)).toBeLessThan(0.3);
  expect(depthAt(0, -0.5)).toBeGreaterThan(0.95);
  expect(depthAt(0, -2.35)).toBeLessThan(-0.05);
  expect(depthAt(0, 3.3)).toBeCloseTo(0, 1);
});

test('Pfützen stehen noch, wenn der Belag schon trocken ist', () => {
  const weather = new WeatherSystem(() => 0.5);
  weather.set('regen', true);
  weather.set('klar');
  for (let i = 0; i < 190; i++) weather.update(1, 14);
  expect(weather.now.wet).toBe(0);
  expect(weather.now.pools).toBeGreaterThan(0.7);
  for (let i = 0; i < 900; i++) weather.update(1, 14);
  expect(weather.now.pools).toBe(0);
});

test('Pfützen gibt es nur, wo das Rauschen Mulden hat und Wasser steht', () => {
  const noise = (v: number) => ({ width: 4, data: new Uint8Array(64).fill(v) });
  pools.value = 1;
  expect(puddleAt(-593.2, 41, noise(200))).toBe(1);
  expect(puddleAt(-593.2, 41, noise(60))).toBe(0);
  pools.value = 0;
  expect(puddleAt(-593.2, 41, noise(200))).toBe(0);
});
