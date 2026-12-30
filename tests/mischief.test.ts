import { readdirSync, readFileSync } from 'node:fs';
import { GOALS, inGoal } from '../src/mischief/goals.ts';
import { Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Body, shapeOf, shove, STEP, type Surroundings } from '../src/mischief/body.ts';

/** Topf: unten 11 cm, oben 16 cm Halbmesser, 30 cm hoch */
function pot(): Body {
  const points: number[] = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    points.push(Math.cos(a) * 0.115, 0, Math.sin(a) * 0.115, Math.cos(a) * 0.17, 0.3, Math.sin(a) * 0.17);
  }
  return new Body(shapeOf(points, [], 0.42), 3.5);
}
const flat: Surroundings = { floor: () => 0 };
const table: Surroundings = { floor: (x, _z, top) => (x < 0 && top > 0.74 ? 0.74 : 0) };

function run(body: Body, world: Surroundings, seconds: number): void {
  for (let i = 0; i < seconds * 60; i++) {
    body.sense(world);
    body.step(world, STEP);
    body.step(world, STEP);
  }
}
const up = (body: Body) => new Vector3(0, 1, 0).applyQuaternion(body.quaternion).y;

describe('Umwerfen', () => {
  it('lässt einen Topf stehen, den niemand anfasst', () => {
    const body = pot();
    body.place(new Vector3(0, 0, 0), new Quaternion());
    run(body, flat, 2);
    expect(up(body)).toBeGreaterThan(0.999);
    expect(body.foot(new Vector3()).length()).toBeLessThan(0.004);
    expect(body.asleep).toBe(true);
  });

  it('kippt ihn um, wenn die Katze dagegenrennt, und er bleibt liegen', () => {
    const body = pot();
    body.place(new Vector3(0, 0, 0), new Quaternion());
    const cat = new Vector3(-0.6, 0.22, 0);
    for (let i = 0; i < 40; i++) {
      cat.x += 4.5 / 60;
      shove(body, cat, 0.09, new Vector3(4.5, 0, 0));
      run(body, flat, 1 / 60);
    }
    run(body, flat, 5);
    expect(up(body)).toBeLessThan(0.45);
    expect(body.asleep).toBe(true);
    expect(body.impact).toBeGreaterThan(1.15);
    // Er liegt auf dem Boden, weder darüber noch darin.
    const lowest = Math.min(...body.shape.points.map((p) => p.clone().applyQuaternion(body.quaternion).y + body.position.y));
    expect(Math.abs(lowest)).toBeLessThan(0.006);
  });

  it('fällt vom Tisch, sobald er über die Kante geschoben ist', () => {
    const body = pot();
    body.place(new Vector3(-0.3, 0.74, 0), new Quaternion());
    run(body, table, 1);
    expect(body.position.y).toBeGreaterThan(0.8);
    body.hit(new Vector3(8, 0, 0), body.position.clone());
    run(body, table, 5);
    expect(body.position.y).toBeLessThan(0.3);
    expect(body.position.x).toBeGreaterThan(0);
    expect(body.impact).toBeGreaterThan(2);
  });
});

describe('Tore', () => {
  it('stehen dort, wo die Ausstattung sie hinstellt', () => {
    const placed = readdirSync('data/props').flatMap((file) => {
      const data = JSON.parse(readFileSync(`data/props/${file}`, 'utf8')) as { items?: { model: string; x: number; z: number; yaw: number; scale?: number }[] };
      return (data.items ?? []).filter(({ model }) => model === 'fussballtor' || model === 'kleinfeldtor');
    });
    const key = ({ x, z, yaw, scale = 1 }: { x: number; z: number; yaw: number; scale?: number }) => [x, z, yaw, scale].join(' ');
    expect(GOALS.map(key).sort()).toEqual(placed.map(key).sort());
  });

  it('zählen nur, wenn der Ball ganz hinter der Linie liegt', () => {
    // Offen nach Südosten: davor, auf der Linie, drin, daneben
    const at = (ahead: number, across = 0): [number, number, number] => [-561.3 + (ahead + across) * Math.SQRT1_2, 0.11, 33.1 - (ahead - across) * Math.SQRT1_2];
    expect(inGoal(...at(1))).toBe(false);
    expect(inGoal(...at(0))).toBe(false);
    expect(inGoal(...at(-0.6))).toBe(true);
    expect(inGoal(-561.3 - 0.42 - 3.2, 0.11, 33.1 + 0.42 - 3.2)).toBe(false);
  });
});
