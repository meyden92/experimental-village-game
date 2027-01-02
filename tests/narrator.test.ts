import { existsSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import clips from '../src/narrator/clips.json' with { type: 'json' };
import { Director } from '../src/narrator/director.ts';
import lines from '../src/narrator/lines.json' with { type: 'json' };
import { TOPICS, type Topic } from '../src/narrator/topics.ts';
import { hourTopic, SPOTS, spotAt, Watch, weatherTopic, type Stance } from '../src/narrator/watch.ts';
import { storyTexts } from '../src/story/texts.ts';

const director = (heard = {}) => new Director(lines, heard, () => 0);
/** Lässt `seconds` vergehen und sammelt, was gesagt wird. */
function pass(who: Director, seconds: number, free = true): string[] {
  const said: string[] = [];
  for (let t = 0; t < seconds; t += 0.25) said.push(...[who.next(0.25, free)].filter((text) => text !== null));
  return said;
}

describe('Aufnahmen des Erzählers', () => {
  const spoken = new Set(clips.map(({ text }) => text));

  it('gibt es zu jedem Kommentar und jedem Gedanken der Geschichte', () => {
    const texts = [...Object.values(lines).flat(), ...storyTexts()];
    expect(texts.filter((text) => !spoken.has(text))).toEqual([]);
  });

  it('liegen alle bereit, und keine ist übrig', () => {
    const folder = new URL('../src/narrator/clips/', import.meta.url);
    for (const { file, seconds } of clips) {
      expect(existsSync(new URL(file, folder)), file).toBe(true);
      expect(seconds).toBeGreaterThan(0.3);
    }
    expect(readdirSync(folder)).toHaveLength(clips.length);
  });

  it('haben zu jedem Anlass Sätze', () => {
    expect(Object.keys(lines).toSorted()).toEqual(Object.keys(TOPICS).toSorted());
  });
});

describe('Wann der Erzähler spricht', () => {
  it('kommentiert, was die Katze tut, und wiederholt sich nicht gleich', () => {
    const who = director();
    pass(who, 5);
    who.notice('umwerfen');
    expect(pass(who, 1)).toEqual([lines.umwerfen[0]]);
    who.notice('umwerfen');
    expect(pass(who, 5)).toEqual([]);
    pass(who, 20);
    who.notice('umwerfen');
    expect(pass(who, 2)).toEqual([lines.umwerfen[1]]);
  });

  it('wartet, bis niemand mehr spricht, und vergisst Altes', () => {
    const who = director();
    who.notice('klauen');
    expect(pass(who, 6, false)).toEqual([]);
    expect(pass(who, 6)).toEqual([]);
  });

  it('nimmt das Wichtigere zuerst', () => {
    const who = director();
    pass(who, 12);
    who.notice('strasse');
    who.notice('sturz');
    expect(pass(who, 1)).toEqual([lines.sturz[0]]);
  });

  it('denkt laut nach, wenn lange nichts passiert', () => {
    expect(pass(director(), 120).every((text) => lines.gedanken.includes(text))).toBe(true);
    expect(pass(director(), 120).length).toBeGreaterThan(1);
  });

  it('bringt jeden Satz einmal, bevor einer wiederkommt', () => {
    const who = new Director(lines);
    const said = pass(who, 80 * lines.gedanken.length * 1.5);
    expect(new Set(said.slice(0, lines.gedanken.length)).size).toBe(lines.gedanken.length);
  });
});

describe('Was der Erzähler bemerkt', () => {
  const still: Stance = { x: 0, y: 0, z: 0, ground: 0, speed: 0, size: 1, mode: 'ground', swimming: false, lying: false };
  const during = (watch: Watch, seconds: number, now: Partial<Stance>) => {
    const topics = new Set<Topic>();
    for (let t = 0; t < seconds; t += 0.1) for (const topic of watch.update(0.1, { ...still, ...now })) topics.add(topic);
    return [...topics];
  };

  it('Rennen, Schleichen, Klettern und Warten', () => {
    expect(during(new Watch(), 5, { speed: 6 })).toEqual(['rennen']);
    expect(during(new Watch(), 5, { speed: 0.6 })).toEqual(['schleichen']);
    expect(during(new Watch(), 2, { mode: 'climb', y: 1 })).toEqual(['klettern']);
    expect(during(new Watch(), 30, {})).toEqual([]);
    expect(during(new Watch(), 80, {})).toEqual(['warten']);
  });

  it('den Sprung vom Dach, aber nicht den auf dem Rasen', () => {
    const watch = new Watch();
    during(watch, 0.1, { y: 5 });
    during(watch, 0.5, { mode: 'air', y: 5 });
    expect(during(watch, 0.1, {})).toEqual(['sturz']);
    during(watch, 0.5, { mode: 'leap', y: 1 });
    expect(during(watch, 0.1, {})).toEqual([]);
  });

  it('eine Reise, aber keinen schnellen Lauf', () => {
    const watch = new Watch();
    watch.update(0.1, still);
    expect(watch.update(0.1, { ...still, x: 3, speed: 6 })).toEqual([]);
    expect(watch.update(0.1, { ...still, x: 900 })).toEqual(['reise']);
  });

  it('Orte, Uhrzeit und Wetter', () => {
    for (const { x, z, topic } of SPOTS) expect(spotAt(x, z)).toBe(topic);
    expect(spotAt(1500, 1500)).toBeNull();
    expect([hourTopic(0.1, 1), hourTopic(2, 1), hourTopic(7, 0), hourTopic(12, 0), hourTopic(15, 0), hourTopic(20, 0.3)]).toEqual(['mitternacht', 'nacht', 'morgen', 'mittag', null, 'abend']);
    expect(weatherTopic({ rain: 1, snow: 0, storm: 1, fog: 0 })).toBe('gewitter');
    expect(weatherTopic({ rain: 0, snow: 0, storm: 0, fog: 0 })).toBeNull();
  });
});
