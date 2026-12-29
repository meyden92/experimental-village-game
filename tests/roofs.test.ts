import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Drips, spoutsNear } from '../src/roofs/drips.ts';
import { CHIMNEY_SIZE, decodeRoofs, encodeRoofs, GUTTER_SIZE } from '../src/roofs/format.ts';
import { heating, RoofWater } from '../src/roofs/heating.ts';
import { smoking } from '../src/roofs/smoke.ts';
import { weatherOf } from '../src/weather/weather.ts';

const file = readFileSync('public/roofs/roofs.bin');
const roofs = decodeRoofs(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);

describe('Rauch', () => {
  it('kommt an klaren Morgen und bei Schnee, nicht an einem Sommernachmittag', () => {
    expect(heating(6, weatherOf('klar'))).toBeGreaterThan(0.4);
    expect(heating(6, weatherOf('regen'))).toBeLessThan(heating(6, weatherOf('klar')) / 2);
    expect(heating(15, weatherOf('klar'))).toBe(0);
    expect(heating(15, weatherOf('schnee'))).toBeGreaterThan(0.9);
  });

  it('zieht erst aus wenigen Schornsteinen, dann kommen weitere dazu', () => {
    const [few, many] = [0.2, 1].map((heat) => smoking(roofs.chimneys, -593, -508, heat, 300, 1000));
    expect(few!.length).toBeGreaterThan(0);
    expect(many!.length).toBeGreaterThan(few!.length * 2);
    expect(many).toEqual(expect.arrayContaining(few!));
    expect(smoking(roofs.chimneys, -593, -508, 0, 300, 1000)).toEqual([]);
  });
});

describe('Dachrinnen', () => {
  it('tropfen nach dem Regen immer langsamer und hören auf', () => {
    const water = new RoofWater();
    expect(water.pause).toBe(Infinity);
    water.update(1, weatherOf('regen'));
    const early = water.pause;
    water.update(100, weatherOf('klar'));
    expect(water.pause).toBeGreaterThan(early);
    expect(water.pause).toBeLessThan(10);
    water.update(RoofWater.LASTS, weatherOf('klar'));
    expect(water.pause).toBe(Infinity);
  });

  it('tropfen immer an denselben Stellen und behalten ihren Takt', () => {
    const first = spoutsNear(roofs.gutters, -593, -508, 15);
    expect(first.size).toBeGreaterThan(5);
    const [id, spout] = [...first][0]!;
    spout.wait = 123;
    expect(spoutsNear(roofs.gutters, -592, -508, 15, first).get(id)).toBe(spout);
  });

  it('lassen Tropfen am Boden zerspringen', () => {
    const meshes: { visible: boolean }[] = [];
    const attributes = new Map<string, { getY(i: number): number }>();
    const falling = {
      particles: () => ({ visible: false, geometry: { setAttribute: (name: string, value: never) => attributes.set(name, value), instanceCount: 0 } }),
      join: (mesh: never) => meshes.push(mesh),
    };
    const app = { ground: { heightAt: () => 0 }, colliders: { surfacesBelow: () => [] } };
    // Das Zeichnen braucht den Grafikkontext, hier zählt nur der Fall.
    const proto = Drips.prototype as unknown as { material: () => null };
    const real = proto.material;
    proto.material = () => null;
    try {
      const drips = new Drips(app as never, falling as never, new Float32Array([0, 0, 4, 0, 3]), () => 0.5);
      drips.look(0, 0);
      let least = Infinity;
      for (let i = 0; i < 300; i++) {
        drips.update(1 / 60, 0.6);
        if (meshes[0]!.visible) least = Math.min(least, attributes.get('place')!.getY(0));
      }
      expect(least).toBeLessThan(1);
      expect(least).toBeGreaterThanOrEqual(0);
    } finally {
      proto.material = real;
    }
  });
});

describe('roofs.bin', () => {
  it('enthält alle Schornsteine und Rinnen über dem Boden', () => {
    expect(roofs.chimneys.length / CHIMNEY_SIZE).toBeGreaterThan(2000);
    expect(roofs.gutters.length / GUTTER_SIZE).toBeGreaterThan(10000);
    expect([...roofs.chimneys, ...roofs.gutters].every(Number.isFinite)).toBe(true);
    const again = decodeRoofs(encodeRoofs(roofs).buffer as ArrayBuffer);
    expect(again.gutters).toEqual(roofs.gutters);
  });
});
