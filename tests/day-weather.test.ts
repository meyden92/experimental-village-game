import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { collectLamps } from '../tools/props/lamps.ts';
import { birdsong, quietEvening } from '../src/audio/ambience.ts';
import { chimeBetween } from '../src/audio/clock.ts';
import { crickets, rainfall, thunder } from '../src/audio/synth.ts';
import { readHour, readParams } from '../src/core/params.ts';
import { LAMP_KINDS, SHADE, headOf, type LampFile, type DoorFile } from '../src/night/lamp-format.ts';
import { CELL, CELLS, chooseLamps, DOOR_REACH, LAMP_REACH, lampPower, NONE } from '../src/night/lamp-grid.ts';
import { clockText, DayClock, moonAt, START_HOUR, sunAt } from '../src/sky/clock.ts';
import { cloudOver, darkness, moodAt, outdoorLevel } from '../src/sky/day.ts';
import { MOODS } from '../src/sky/moods.ts';
import { setSunlight, sunlight } from '../src/sky/sunlight.ts';
import { SORT_NAMES, still, weatherOf, WeatherSystem, weatherText } from '../src/weather/weather.ts';

const mood = (hour: number, sort: Parameters<typeof weatherOf>[0] = null) => moodAt(hour / 24, weatherOf(sort));
const numbers = (value: unknown): number[] =>
  typeof value === 'number' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(numbers) : [];

describe('Uhr', () => {
  it('lässt die Sonne Anfang Juni zur richtigen Zeit auf- und untergehen', () => {
    // Karlshuld, 5. Juni: Aufgang etwa 5:14, Untergang etwa 21:10 Uhr, ohne Strahlenbrechung je ein paar Minuten enger
    expect(sunAt(4.9).elevation).toBeLessThan(0);
    expect(sunAt(5.6).elevation).toBeGreaterThan(0);
    expect(sunAt(20.8).elevation).toBeGreaterThan(0);
    expect(sunAt(21.4).elevation).toBeLessThan(0);
    expect(sunAt(13.24).elevation).toBeCloseTo(63.9, 0);
    expect(sunAt(13.24).azimuth).toBeCloseTo(180, -1);
  });

  it('stellt sich immer vorwärts und zählt die Tage weiter', () => {
    const clock = new DayClock();
    const days = clock.days;
    clock.hour = 6;
    expect(clock.days).toBeGreaterThan(days);
    expect(clock.hour).toBeCloseTo(6);
    clock.dayLength = 24;
    clock.update(60);
    expect(clock.hour).toBeCloseTo(7);
  });

  it('zeigt am ersten Abend einen fast vollen Mond, der nachts am Himmel steht', () => {
    const moon = moonAt(23.5 / 24);
    expect(moon.phase).toBeGreaterThan(0.4);
    expect(moon.elevation).toBeGreaterThan(10);
  });

  it.each([['22', 22], ['22:30', 22.5], ['22.5', 22.5], ['0', 0], ['24', null], ['abend', null], [null, null]])('liest %s', (text, hour) =>
    expect(readHour(text)).toBe(hour));

  it('schreibt die Zeit aus und liest Uhr und Wetter aus der Adresse', () => {
    expect(clockText(21.0834)).toBe('21:05 Uhr');
    expect(readParams('?uhr=6:15&wetter=nebel')).toMatchObject({ hour: 6.25, weather: 'nebel' });
    expect(readParams('?wetter=hagel').weather).toBeNull();
  });
});

describe('Bodennebel', () => {
  const fog = (hour: number, sort: Parameters<typeof weatherOf>[0] = 'klar') => mood(hour, sort).groundFog ?? 0;

  it('liegt an klaren Morgen und löst sich in der Sonne auf', () => {
    expect(fog(5)).toBeGreaterThan(0.9);
    expect(fog(5)).toBeGreaterThan(fog(7));
    for (const hour of [10, 13, 19.5, 23]) expect(fog(hour)).toBe(0);
  });

  it('weicht Regen und bleibt bei Nebel den ganzen Tag', () => {
    expect(fog(5, 'regen')).toBe(0);
    expect(fog(13, 'nebel')).toBeGreaterThan(0.5);
  });
});

describe('Flimmernde Hitze', () => {
  const heat = (hour: number, sort: Parameters<typeof weatherOf>[0] = 'klar') => mood(hour, sort).heat ?? 0;

  it('gibt es nur an sonnigen Mittagen', () => {
    expect(heat(13)).toBe(1);
    for (const hour of [0, 6, 9, 19.5]) expect(heat(hour)).toBe(0);
    expect(heat(13, 'wolkig')).toBeGreaterThan(0.4);
    for (const sort of ['bedeckt', 'regen', 'nebel', 'schnee'] as const) expect(heat(13, sort)).toBe(0);
  });
});

describe('Wolkenschatten', () => {
  const shade = (hour: number, sort: Parameters<typeof weatherOf>[0]) => {
    setSunlight(mood(hour, sort));
    return sunlight.cloudShade.value;
  };

  it('gibt es nur, wo Wolken einzeln vor der Sonne ziehen', () => {
    expect(shade(14, 'wolkig')).toBeGreaterThan(0.6);
    expect(shade(14, 'klar')).toBe(0);
    expect(shade(14, 'bedeckt')).toBeLessThan(0.15);
    expect(shade(0, 'wolkig')).toBeLessThan(0.05);
  });
});

describe('Licht über den Tag', () => {
  it('beginnt mit der Stimmung dunst', () => {
    const { sun, sky, look } = mood(START_HOUR);
    const { dunst } = MOODS;
    expect(sun.elevation).toBeCloseTo(dunst.sun.elevation, 0);
    expect(Math.abs(sun.azimuth - dunst.sun.azimuth)).toBeLessThan(3);
    expect(sun.intensity / dunst.sun.intensity).toBeCloseTo(1, 1);
    expect(sky.saturated[2] / dunst.sky.saturated[2]).toBeCloseTo(1, 1);
    expect(look.exposure / dunst.look.exposure).toBeCloseTo(1, 1);
  });

  it('bleibt bei jeder Uhrzeit und jedem Wetter gültig', () => {
    for (const sort of [null, ...SORT_NAMES]) {
      for (let hour = 0; hour < 24; hour += 0.25) {
        const now = mood(hour, sort);
        expect(numbers(now).every(Number.isFinite), `${hour} Uhr, ${sort}`).toBe(true);
        expect(now.sun.intensity).toBeGreaterThanOrEqual(0);
        expect(now.sun.elevation).toBeGreaterThan(0);
        expect(Math.min(...now.sky.saturated)).toBeGreaterThan(0);
      }
    }
  });

  it('springt nicht, auch nicht beim Wechsel von Sonne auf Mond', () => {
    const step = 1 / 60;
    for (let hour = 0; hour < 24; hour += step) {
      const [a, b] = [mood(hour), mood(hour + step)];
      expect(Math.abs(Math.log(outdoorLevel(b) / outdoorLevel(a))), `${hour.toFixed(2)} Uhr`).toBeLessThan(0.12);
      if (Math.abs(a.sun.azimuth - b.sun.azimuth) > 5 && Math.abs(a.sun.azimuth - b.sun.azimuth) < 355) expect(a.sun.intensity + b.sun.intensity).toBeLessThan(0.2);
    }
  });

  it('wird nachts dunkel, und klares Wetter ändert nichts am Licht', () => {
    expect(darkness(sunAt(23.5).elevation)).toBe(1);
    expect(darkness(sunAt(14).elevation)).toBe(0);
    expect(outdoorLevel(mood(23.5))).toBeLessThan(outdoorLevel(mood(14)) / 20);
    expect(cloudOver(MOODS.dunst, still())).toBe(MOODS.dunst);
  });
});

describe('Wetter', () => {
  it('stellt sich langsam um und macht den Boden nass, der später trocknet', () => {
    const weather = new WeatherSystem(() => 0.5);
    weather.set('regen');
    weather.update(1, 14);
    expect(weather.now.rain).toBeLessThan(0.2);
    for (let i = 0; i < 90; i++) weather.update(1, 14);
    expect(weather.now).toMatchObject({ rain: 0.8, wet: 1 });
    weather.set('klar');
    for (let i = 0; i < 60; i++) weather.update(1, 14);
    expect(weather.now.rain).toBe(0);
    expect(weather.now.wet).toBeGreaterThan(0.3);
    for (let i = 0; i < 200; i++) weather.update(1, 14);
    expect(weather.now.wet).toBe(0);
  });

  it('zeigt altes und neues Wetter, den Fortschritt und den Boden', () => {
    const weather = new WeatherSystem(() => 0.5);
    expect(weatherText(weather)).toBe('Klar');
    weather.set('schnee', true);
    expect(weatherText(weather)).toBe('Schnee   Boden 100 % weiß');
    weather.set('klar');
    expect(weatherText(weather)).toMatch(/^Schnee → Klar 0 %/);
    for (let i = 0; i < 40; i++) weather.update(0.1, 14);
    expect(weatherText(weather)).toMatch(/^Schnee → Klar 4\d %   Boden \d+ % weiß/);
    // Schnell weitergeschaltet, war von „Klar“ noch kaum etwas zu sehen.
    weather.set('wolkig');
    expect(weather).toMatchObject({ from: 'schnee', sort: 'wolkig', progress: 0 });
    for (let i = 0; i < 1000; i++) weather.update(0.1, 14);
    expect(weatherText(weather)).toBe('Wolkig');
  });

  it('jeder Wechsel zwischen zwei Lagen ergibt bei Tag und Nacht nur brauchbare Zahlen', () => {
    for (const from of SORT_NAMES) for (const to of SORT_NAMES) for (const hour of [1, 5, 14, 21]) {
      const weather = new WeatherSystem();
      weather.set(from, true);
      weather.set(to);
      for (let i = 0; i < 80; i++) {
        weather.update(0.7, hour);
        const all = [...numbers(weather.now), ...numbers(moodAt(hour / 24, weather.now))];
        expect(all.every(Number.isFinite), `${from} → ${to}, ${hour} Uhr`).toBe(true);
      }
      expect(weather.progress).toBe(1);
    }
  });

  it('schneit von selbst nicht im Juni und blitzt nur im Gewitter', () => {
    const weather = new WeatherSystem();
    weather.changing = true;
    let strikes = 0;
    weather.onFlash = (distance) => {
      strikes++;
      expect(weather.now.storm).toBeGreaterThan(0.5);
      expect(distance).toBeGreaterThan(200);
    };
    const seen = new Set<string>();
    for (let i = 0; i < 40000; i++) {
      weather.update(0.5, (i / 600) % 24);
      seen.add(weather.sort);
    }
    expect(seen.has('schnee')).toBe(false);
    expect(seen.has('nebel') && seen.has('regen') && seen.has('gewitter')).toBe(true);
    expect(strikes).toBeGreaterThan(5);
  });
});

describe('Laternen', () => {
  const { lamps } = JSON.parse(readFileSync('public/night/lamps.json', 'utf8')) as LampFile;

  it('stehen in der Liste genau dort, wo die Ausstattung sie hinstellt. Sonst: node tools/props/lamps.ts', () => {
    const place = ([kind, x, , z, yaw]: LampFile['lamps'][number]) => [kind, x, z, yaw];
    expect(lamps.map(place)).toEqual(collectLamps('public/props').map(place));
    expect(readFileSync('public/night/lamps.bin').length).toBe(lamps.length * SHADE.bins * 2);
    expect(lamps.length).toBeGreaterThan(900);
    for (const lamp of lamps) {
      expect(LAMP_KINDS[lamp[0]]).toBeDefined();
      const [x, y, z] = headOf(lamp);
      expect(Math.hypot(x - lamp[1], z - lamp[3])).toBeLessThan(1.6);
      expect(y - lamp[2]).toBeGreaterThan(3.5);
    }
  });

  it('steht jede nahe Laterne in den Zellen, die sie erreicht, bis die Zelle voll ist', () => {
    const all = lamps.map((row, i) => ({ position: headOf(row), color: [1, 1, 1] as const, row: i }));
    const perCell = 6;
    const { chosen, origin, cells } = chooseLamps(all, -590, -580, 160, perCell);
    expect(chosen.length).toBeGreaterThan(20);
    for (let cell = 0; cell < CELLS * CELLS; cell++) {
      const [x, z] = [origin[0] + ((cell % CELLS) + 0.5) * CELL, origin[1] + (Math.floor(cell / CELLS) + 0.5) * CELL];
      const inside = [...cells.slice(cell * perCell, (cell + 1) * perCell)].filter((slot) => slot !== NONE);
      const reaching = chosen.map((i, slot) => [Math.hypot(all[i]!.position[0] - x, all[i]!.position[2] - z), slot] as const).filter(([d]) => d < LAMP_REACH);
      expect(new Set(inside).size).toBe(inside.length);
      if (reaching.length <= perCell && inside.length < perCell) for (const [, slot] of reaching) expect(inside).toContain(slot);
    }
  });

  it('Lampen an Haustüren verdrängen keine Laterne und stehen nur in ihrer Nähe im Raster', () => {
    const { doors } = JSON.parse(readFileSync('public/night/doors.json', 'utf8')) as DoorFile;
    expect(doors.length).toBeGreaterThan(500);
    const street = lamps.map((row, i) => ({ position: headOf(row), color: [1, 1, 1] as const, row: i }));
    const atDoors = doors.map(([x, y, z]) => ({ position: [x, y, z] as const, color: [1, 1, 1] as const, row: 0, door: [0, 1] as const }));
    const all = [...street, ...atDoors];
    const { chosen, origin, cells } = chooseLamps(all, -590, -580, 48, 8, 24);
    const alone = chooseLamps(street, -590, -580, 48, 8).chosen;
    expect(chosen.slice(0, alone.length)).toEqual(alone);
    expect(chosen.length).toBe(alone.length + 24);
    cells.forEach((slot, i) => {
      if (slot < alone.length || slot === NONE) return;
      const cell = Math.floor(i / 8);
      const [x, z] = [origin[0] + ((cell % CELLS) + 0.5) * CELL, origin[1] + (Math.floor(cell / CELLS) + 0.5) * CELL];
      const [lx, , lz] = all[chosen[slot]!]!.position;
      expect(Math.hypot(lx - x, lz - z)).toBeLessThan(DOOR_REACH + CELL * 0.75);
    });
  });

  it('gehen nacheinander an und sind nachts alle an', () => {
    const on = (dark: number) => lamps.filter((_, i) => lampPower(dark, i, 0) >= 1).length;
    expect(on(0.2)).toBe(0);
    expect(on(0.45)).toBeGreaterThan(100);
    expect(on(0.45)).toBeLessThan(lamps.length - 100);
    expect(on(1)).toBe(lamps.length);
  });
});

describe('Klang', () => {
  it('Regen, Grillen und Donner übersteuern nicht und enden still oder laufen rund', () => {
    for (const data of [rainfall(1, 24000, 2), crickets(1, 24000, 3), thunder(1, 24000, 0), thunder(2, 24000, 1)]) {
      const peak = data.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
      expect(peak).toBeGreaterThan(0.05);
      expect(peak).toBeLessThan(1);
    }
    expect(Math.abs(thunder(1, 24000, 0.5).at(-1)!)).toBeLessThan(0.01);
  });

  it('Vögel singen am Morgen am meisten, nachts und im Regen kaum', () => {
    const at = (hour: number, dark: number, rain = 0) => birdsong({ minutes: hour * 60, dark, rain, snow: 0, wind: 1 });
    expect(birdsong(quietEvening(0))).toBe(1);
    expect(at(5.2, 0.4)).toBeGreaterThan(1.3);
    expect(at(1, 1)).toBe(0);
    expect(at(14, 0, 1)).toBeLessThan(0.3);
  });

  it('nach einem Sprung der Uhr schlägt die Glocke nicht nach', () => expect(chimeBetween(60, 300)).toBeNull());
});
