import { existsSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import places from '../data/orte.json';
import sources from '../data/quellen.json';
import { VOICES } from '../src/audio/ambience.ts';
import { cutGenerated, GENERATED, SAMPLES } from '../src/audio/samples.ts';
import { PAD, Pad, stick } from '../src/cat/gamepad.ts';
import { FrameCounter } from '../src/ui/frame-rate.ts';
import { footingAt, MAP_VERSION, pack, readMap, streetAt, unpack, type MapFile } from '../src/ui/map-data.ts';
import { openRows } from '../src/ui/key-hints.ts';
import { DEFAULTS, parseSettings } from '../src/ui/settings.ts';
import type { Road } from '../src/world/schema.ts';
import { joinRoads } from '../tools/map/build.ts';

afterEach(() => vi.unstubAllGlobals());

const road = (line: [number, number][], extra: Partial<Road> = {}): Road =>
  ({ id: 'r', cls: 'residential', surface: 'asphalt', name: 'Moosweg', width: 5, line: line.map(([x, z]) => [x, 0, z]), ...extra }) as Road;

const mapOf = (roads: Road[]) =>
  readMap({ version: MAP_VERSION, boundary: [], land: {}, roads: joinRoads(roads), buildings: [], trees: [] } satisfies MapFile);

test('gepackte Linien kommen auf Viertelmeter genau zurück', () => {
  const points = [[-597.8, -498.2], [-597.79, -498.2], [12.3, 400.1]];
  const line = unpack(pack(points));
  expect([...line]).toEqual([-597.75, -498.25, 12.25, 400]);
});

test('an Kachelgrenzen geschnittene Straßen werden wieder eine Linie', () => {
  const joined = joinRoads([road([[0, 0], [10, 0]]), road([[30, 0], [20, 0]]), road([[10, 0], [20, 0]])]);
  expect(joined).toHaveLength(1);
  const line = unpack(joined[0]!.p);
  expect([line[0], line.at(-2)].sort((a, b) => a! - b!)).toEqual([0, 30]);
});

test('Straßen mit anderem Namen bleiben getrennt, Ringe enden', () => {
  expect(joinRoads([road([[0, 0], [10, 0]]), road([[10, 0], [20, 0]], { name: 'Torfweg' })])).toHaveLength(2);
  expect(joinRoads([road([[0, 0], [10, 0], [10, 10]]), road([[10, 10], [0, 0]])])).toHaveLength(1);
});

test('Straßenname und Belag gelten auf der Fahrbahn, der Name auch knapp daneben', () => {
  const map = mapOf([road([[0, 0], [100, 0]])]);
  expect([streetAt(map, 50, 2), footingAt(map, 50, 2)]).toEqual(['Moosweg', 'asphalt']);
  expect([streetAt(map, 50, 6), footingAt(map, 50, 6)]).toEqual(['Moosweg', 'grass']);
  expect(streetAt(map, 50, 20)).toBeNull();
});

test('Einstellungen überstehen kaputten und veralteten Speicher', () => {
  for (const text of [null, '', '{', 'null', '3', '[]']) expect(parseSettings(text)).toEqual(DEFAULTS);
  // Die 60 aus älteren Spielständen war nur mitgespeichert, 30 war gewählt.
  expect(parseSettings('{"frameGoal":60}').frameGoal).toBe(DEFAULTS.frameGoal);
  expect(parseSettings('{"frameGoal":30}').frameGoal).toBe(30);
  expect(parseSettings('{"frameGoal":120,"chosenGoal":true}').frameGoal).toBe(120);
  expect(parseSettings('{"volume":900,"cat":-4,"mouseSpeed":"schnell","alt":1,"invertTilt":true}')).toEqual({
    ...DEFAULTS, volume: 100, cat: 0, invertTilt: true,
  });
});

test('der Stick ruht in der Mitte und erreicht den vollen Ausschlag', () => {
  expect(stick(0.1, -0.1)).toEqual([0, 0]);
  expect(stick(0, 1)).toEqual([0, 1]);
  expect(Math.hypot(...stick(1, 1))).toBeCloseTo(1);
});

test('eine Taste zählt nur in dem Bild als neu, in dem sie gedrückt wird', () => {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
  const gamepad = { index: 0, id: 'Test', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons };
  let present = true;
  vi.stubGlobal('navigator', { getGamepads: () => [null, present ? gamepad : null] });
  const pad = new Pad();
  const hits = () => (pad.poll(), pad.hit(PAD.a));
  expect(hits()).toBe(false);
  buttons[PAD.a]!.pressed = true;
  expect([hits(), hits()]).toEqual([true, false]);
  present = false;
  expect([hits(), pad.held(PAD.a), pad.connected]).toEqual([false, false, false]);
});

test('jede Aufnahme nennt Urheber, Lizenz und Fundort', () => {
  expect(new Set(SAMPLES.map((s) => s.file)).size).toBe(SAMPLES.length);
  for (const sample of SAMPLES) for (const value of Object.values(sample)) expect(value).toBeTruthy();
});

test('Orte und Quellen sind vollständig', () => {
  expect(JSON.stringify(sources)).toContain('Bayerische Vermessungsverwaltung – www.geodaten.bayern.de');
  expect(JSON.stringify(sources)).toContain('OpenStreetMap');
  expect(JSON.stringify(places)).toContain('Maibaum');
});

test('zu jedem Klang aus Aufnahmen gibt es eine Datei', () => {
  const sounds = new Set(SAMPLES.map((s) => s.sound));
  for (const sound of ['miauen', 'schnurren', 'glocke', ...VOICES.map((v) => v.sound)]) expect(sounds).toContain(sound);
  for (const { file } of SAMPLES) expect(existsSync(`src/audio/samples/${file}`)).toBe(true);
});

test('erzeugte Klänge haben Dateien und decken jeden Belag ab', () => {
  const sounds = new Set(GENERATED.map((entry) => entry.sound));
  for (const footing of ['asphalt', 'stone', 'gravel', 'soil', 'grass', 'water', 'wood', 'tile', 'metal']) expect(sounds).toContain(`pfote-${footing}`);
  for (const { file, slices, loop } of GENERATED) {
    expect(existsSync(`src/audio/generated/${file}`)).toBe(true);
    expect(loop || slices!.length > 0).toBe(true);
  }
});

test('Spielarten beginnen ohne Stille, Schleifen schließen nahtlos', () => {
  const rate = 1000;
  const data = new Float32Array(3000);
  data.fill(0.5, 220, 300);
  const [hit] = cutGenerated({ file: '', sound: '', slices: [[0.2, 0.1]] }, data, rate);
  expect(hit!.findIndex((value) => value > 0)).toBe(2);
  expect(hit!.filter((value) => value > 0)).toHaveLength(80);
  const ramp = Float32Array.from({ length: 3000 }, (_, i) => i / 3000);
  const [loop] = cutGenerated({ file: '', sound: '', loop: true }, ramp, rate);
  expect(loop).toHaveLength(2500);
  expect(Math.abs(loop![0]! - loop!.at(-1)!)).toBeLessThan(0.002);
});

test('die Bildrate zeigt Mittel und längstes Bild, Pausen zählen nicht', () => {
  const counter = new FrameCounter();
  let now = 0;
  const run = (gaps: number[]) => gaps.map((gap) => counter.add((now += gap))).findLast((rate) => rate !== null);
  counter.add(now);
  expect(run([20, 20, 20, 20, 120, 100, 100, 100])).toEqual({ fps: 16, frameMs: 62.5, worstMs: 120 });
  counter.restart();
  expect(run([9000, ...Array(25).fill(20)])).toEqual({ fps: 50, frameMs: 20, worstMs: 20 });
});

test('Tastenhinweise zeigen nur, was noch nicht ausprobiert ist', () => {
  const tips = (...args: Parameters<typeof openRows>) => openRows(...args).map(([tip]) => tip);
  expect(tips(new Set(['walk', 'map']), false, true)).toEqual(['run', 'jump', 'spring', 'eyes', 'travel', 'flight', 'weather', 'hour', 'menu']);
  expect(tips(new Set(), false, false)).not.toContain('weather');
  expect(tips(new Set(['walk', 'run', 'jump', 'spring', 'eyes', 'map', 'travel', 'menu']), true, true)).toEqual([]);
});
