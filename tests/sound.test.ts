import { expect, test } from 'vitest';
import { chimeBetween } from '../src/audio/clock.ts';
import { firing } from '../src/audio/cars.ts';
import { footfalls } from '../src/audio/paws.ts';
import { clawScratch, horn, motor, pawStep, windNoise } from '../src/audio/synth.ts';
import { footingOf, type Footing } from '../src/world/terrain.ts';

const RATE = 48000;
const FOOTINGS: Footing[] = ['asphalt', 'stone', 'gravel', 'soil', 'grass', 'water', 'wood', 'tile', 'metal'];
const peak = (data: Float32Array) => data.reduce((max, v) => Math.max(max, Math.abs(v)), 0);

test.each(FOOTINGS)('Pfote auf %s ist hörbar, übersteuert nicht und endet still', (footing) => {
  for (let seed = 0; seed < 6; seed++) {
    const step = pawStep(footing, seed, RATE);
    expect(step.every(Number.isFinite)).toBe(true);
    expect(peak(step)).toBeGreaterThan(0.05);
    expect(peak(step)).toBeLessThan(1);
    expect(Math.abs(step.at(-1)!)).toBeLessThan(0.001);
  }
});

test('gleiche Zahl ergibt denselben Schritt, eine andere einen neuen', () => {
  expect(pawStep('gravel', 1, RATE)).toEqual(pawStep('gravel', 1, RATE));
  expect(pawStep('gravel', 1, RATE)).not.toEqual(pawStep('gravel', 2, RATE));
});

test('Krallen und Wind bleiben im zulässigen Bereich', () => {
  expect(peak(clawScratch(1, RATE))).toBeLessThan(1);
  expect(peak(windNoise(1, RATE, 3))).toBeLessThan(1);
});

test('der Wind läuft ohne Sprung in seinen Anfang zurück', () => {
  const wind = windNoise(3, RATE, 3);
  const steps = wind.slice(1).map((v, i) => Math.abs(v - wind[i]!));
  expect(Math.abs(wind[0]! - wind.at(-1)!)).toBeLessThanOrEqual(peak(steps));
});

test('je Schrittzyklus setzen im Gehen und im Galopp genau vier Pfoten auf', () => {
  for (const speed of [0.5, 4, 7]) {
    let count = 0;
    for (let i = 0; i < 1000; i++) count += footfalls(i / 100, (i + 1) / 100, speed);
    expect(count).toBe(40);
  }
});

test('die Kirchturmuhr schlägt Viertel und Stunden', () => {
  expect(chimeBetween(18 * 60 + 10, 18 * 60 + 14.9)).toBeNull();
  expect(chimeBetween(18 * 60 + 14.9, 18 * 60 + 15)).toEqual({ quarters: 1, hours: 0 });
  expect(chimeBetween(18 * 60 + 59.9, 19 * 60)).toEqual({ quarters: 4, hours: 7 });
  expect(chimeBetween(24 * 60 - 0.1, 24 * 60)).toEqual({ quarters: 4, hours: 12 });
});

test('unbekannte Bodenarten haben keinen Belag', () => {
  expect(footingOf('gibt es nicht')).toBeNull();
});

test('Motor und Hupe laufen ohne Übersteuern, der Motor ohne Naht', () => {
  const loop = motor(1, RATE, 1, 0.5);
  for (const data of [loop, horn(RATE, 0.3)]) {
    expect(peak(data)).toBeGreaterThan(0.2);
    expect(peak(data)).toBeLessThan(1);
  }
  expect(Math.abs(loop[0]! - loop.at(-1)!)).toBeLessThan(0.15);
});

test('Autos schalten: Die Drehzahl bleibt vom Stand bis zur Landstraße im üblichen Bereich', () => {
  for (let speed = 0; speed < 29; speed += 0.5) {
    expect(firing(speed)).toBeGreaterThanOrEqual(27);
    expect(firing(speed)).toBeLessThanOrEqual(84);
  }
});
