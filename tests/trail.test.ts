import { expect, test } from 'vitest';
import type { App } from '../src/core/app.ts';
import type { CatMotion } from '../src/cat/motion.ts';
import { GrassTrail, TRAIL } from '../src/ground/trail.ts';

function walk() {
  const position = { x: 0, y: 0, z: 0 };
  const motion = { position, mode: 'ground', swimming: false, size: 1 };
  const trail = new GrassTrail({ ground: { heightAt: () => 0 } } as unknown as App, motion as unknown as CatMotion);
  const go = (x: number, z: number, seconds: number) => {
    const steps = Math.max(1, Math.round(seconds * 30));
    const [ax, az] = [position.x, position.z];
    for (let i = 1; i <= steps; i++) {
      position.x = ax + ((x - ax) * i) / steps;
      position.z = az + ((z - az) * i) / steps;
      trail.update(1 / 30);
    }
  };
  trail.update(1 / 30);
  return { trail, motion, go };
}

test('hinter der Katze liegt das Gras in Laufrichtung, daneben steht es', () => {
  const { trail, go } = walk();
  go(6, 0, 1);
  // Auch im Rennen ohne Lücken
  for (let x = 0.2; x < 5.8; x += 0.1) expect(trail.at(x, 0.02).press).toBeGreaterThan(0.9);
  expect(trail.at(3, 0.02).x).toBeGreaterThan(0.95);
  expect(trail.at(3, 0.13).z).toBeGreaterThan(0.2);
  expect(trail.at(3, -0.13).z).toBeLessThan(-0.2);
  expect(trail.at(3, 0.4).press).toBe(0);
});

test('die Spur richtet sich langsam wieder auf', () => {
  const { trail, go } = walk();
  go(3, 0, 2);
  go(3, 0, TRAIL.lasts / 2);
  expect(trail.at(1, 0.02).press).toBeGreaterThan(0.4);
  expect(trail.at(1, 0.02).press).toBeLessThan(0.6);
  go(3, 0, TRAIL.lasts / 2);
  expect(trail.at(1, 0.02).press).toBe(0);
});

test('im Sprung, auf Mauern und nach einem Ortswechsel bleibt keine Spur', () => {
  const { trail, motion, go } = walk();
  motion.mode = 'leap';
  go(1, 0, 0.5);
  expect(trail.at(0.5, 0).press).toBe(0);
  motion.mode = 'ground';
  motion.position.y = 0.5;
  go(2, 0, 1);
  expect(trail.at(1.5, 0).press).toBe(0);
  motion.position.y = 0;
  go(3, 0, 1);
  go(300, 0, 0.01);
  expect(trail.at(150, 0).press).toBe(0);
  expect(trail.at(2.5, 0).press).toBe(0);
});

test('weit weg vergisst die Karte, statt die Spur an anderer Stelle zu zeigen', () => {
  const { trail, go } = walk();
  go(2, 0, 1);
  go(60, 0, 10);
  expect(trail.at(1, 0).press).toBe(0);
  expect(trail.at(1 + TRAIL.cells * TRAIL.cell, 0.3).press).toBe(0);
});
