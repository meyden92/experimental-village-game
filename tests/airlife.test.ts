import { describe, expect, test } from 'vitest';
import { activityOf } from '../src/airlife/activity.ts';
import { Butterfly, FLIGHT, type Meadow } from '../src/airlife/butterfly.ts';
import { Moth } from '../src/airlife/moth.ts';
import { waterPlaces } from '../src/airlife/places.ts';
import { Seats } from '../src/airlife/seats.ts';
import { random as seeded } from '../src/audio/synth.ts';
import { inLake, waters } from '../src/water/waters.ts';
import { weatherOf } from '../src/weather/weather.ts';

const meadow = (seed: number, more: Partial<Meadow> = {}): Meadow => ({
  random: seeded(seed), green: () => 'lawn', floor: () => 0, seat: () => 0, blocked: () => false, ...more,
});
const eye = { x: 0, z: 0 };
const evening = { height: 14, sun: 7.9, dark: 0 };
const noon = { height: 60, sun: 10, dark: 0 };
const night = { height: -20, sun: 0.1, dark: 1 };

describe('Leben in der Luft', () => {
  test('Tageszeit und Wetter bestimmen, was fliegt', () => {
    const dry = activityOf({ ...evening, weather: weatherOf(null) });
    expect(dry.dust).toBeGreaterThan(0.9);
    expect(dry.midges).toBeGreaterThan(0.9);
    expect(dry.butterflies).toBeGreaterThan(0.9);
    expect(dry.moths).toBe(0);
    expect(activityOf({ ...noon, weather: weatherOf(null) }).midges).toBeLessThan(0.5);
    const dark = activityOf({ ...night, weather: weatherOf(null) });
    expect(dark).toMatchObject({ dust: 0, midges: 0, butterflies: 0, moths: 1 });
    for (const at of [evening, noon, night]) {
      for (const sort of ['regen', 'gewitter', 'schnee'] as const) expect(Object.values(activityOf({ ...at, weather: weatherOf(sort) })).every((v) => v === 0)).toBe(true);
    }
  });

  test('Schwärme stehen über Gräben und Seen, nicht an Land', () => {
    const places = waterPlaces(waters);
    expect(places.length).toBeGreaterThan(500);
    for (const lake of waters.lakes) {
      for (const p of waterPlaces({ lakes: [lake], ditches: [] })) expect(inLake(lake, p.x, p.z)).toBe(true);
    }
    expect(places.every((p) => Number.isFinite(p.x + p.y + p.z))).toBe(true);
  });

  test('Plätze bleiben belegt, solange die Stelle in Reichweite ist', () => {
    const seats = new Seats<string>(2);
    seats.offer(['a', 'b', 'c']);
    seats.update(5);
    seats.offer(['c', 'b', 'a']);
    expect(seats.list.map(({ thing }) => thing)).toEqual(['a', 'b']);
    seats.offer(['c', 'b']);
    expect(seats.list[0]!.thing).toBe('a');
    seats.update(5);
    seats.offer(['c', 'b']);
    expect(seats.list.map(({ thing }) => thing)).toEqual(['c', 'b']);
    expect(seats.list[0]!.shown).toBe(0);
  });
});

describe('Schmetterlinge', () => {
  test.each([10, 30, 60])('sie bleiben über dem Boden und in der Nähe und setzen sich, bei %s Bildern je Sekunde', (fps) => {
    let sat = 0;
    for (let seed = 1; seed < 8; seed++) {
      const fly = new Butterfly(meadow(seed));
      for (let t = 0; t < 90; t += 1 / fps) {
        fly.update(1 / fps, eye, null, true);
        if (fly.state === 'gone') continue;
        expect(fly.y).toBeGreaterThanOrEqual(0);
        expect(fly.y).toBeLessThan(4);
        expect(Math.hypot(fly.x, fly.z)).toBeLessThan(FLIGHT.gone + 12);
        if (fly.state === 'sit') sat++;
      }
    }
    expect(sat).toBeGreaterThan(0);
  });

  test('ein sitzender Falter flieht vor der Katze', () => {
    const fly = new Butterfly(meadow(2));
    for (let i = 0; i < 20000 && fly.state !== 'sit'; i++) fly.update(1 / 30, eye, null, true);
    expect(fly.state).toBe('sit');
    const cat = { x: fly.x + 0.5, y: 0.15, z: fly.z, speed: 0.5 };
    for (let i = 0; i < 25; i++) fly.update(1 / 30, eye, cat, true);
    expect(fly.state).toBe('fly');
    expect(Math.hypot(fly.x - cat.x, fly.y - cat.y, fly.z - cat.z)).toBeGreaterThan(1);
  });

  test('wo nichts Grünes ist, taucht keiner auf, und im Regen verschwinden alle', () => {
    const none = new Butterfly(meadow(3, { green: () => null }));
    for (let i = 0; i < 900; i++) none.update(1 / 30, eye, null, true);
    expect(none.state).toBe('gone');
    const fly = new Butterfly(meadow(4));
    for (let i = 0; i < 300; i++) fly.update(1 / 30, eye, null, true);
    for (let i = 0; i < 300; i++) fly.update(1 / 30, eye, null, false);
    expect(fly.state).toBe('gone');
  });
});

test('Nachtfalter bleiben vor der Wand ihrer Lampe und setzen sich nur, wo eine ist', () => {
  const lamp = { position: [5, 2, 3], color: [1, 1, 1], row: 0, door: [0, 1] } as const;
  for (const solid of [true, false]) {
    const moth = new Moth(6, seeded(5));
    let rested = false;
    for (let i = 0; i < 6000; i++) {
      moth.update(1 / 30, lamp, { solid: () => solid });
      expect(moth.z - 3).toBeGreaterThan(-0.17);
      expect(Math.hypot(moth.x - 5, moth.y - 2, moth.z - 3)).toBeLessThan(1);
      rested ||= moth.rest === 1;
    }
    expect(rested).toBe(solid);
  }
});
