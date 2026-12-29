import { expect, it } from 'vitest';
import walks from '../data/gehwege.json';
import { surveySurfaces } from '../src/ground/survey-kinds.ts';
import type { Road } from '../src/world/schema.ts';
import { distanceToLine, ontoCenterline, surveyRoads } from '../src/world/survey.ts';

const road = (cls: string, line: Road['line']) => ({ id: 'x', cls, name: null, width: 7, surface: 'asphalt', line }) as unknown as Road;

it('Die Hauptstraße am Klosterplatz liegt auf der gemalten Linie, Einmündungen hängen weiter daran', () => {
  const [main, side] = surveyRoads([
    road('secondary', [[-107.8, 0, -101.6], [-110.8, 0, -105], [-113.6, 0, -108.6], [-121.2, 0, -117.6], [-127, 0, -122.9], [-144.8, 0, -138], [-147.5, 0, -139.9], [-149.8, 0, -142.1]]),
    road('residential', [[-180.9, 0, -113.5], [-154.7, 0, -138.1], [-149.8, 0, -142.1]]),
  ]);
  const line = main!.line.map(([x, , z]) => [x, z] as [number, number]);
  for (const [x, z] of [[-146.6, -140], [-137.9, -129.7], [-128.2, -120.2], [-118.5, -111]] as const) expect(distanceToLine(x, z, line)).toBeLessThan(0.3);
  expect(side!.line.at(-1)).toEqual(main!.line.at(-1));
  expect(side!.line[0]).toEqual([-180.9, 0, -113.5]);
});

it('Abseits einer gemalten Linie bleibt alles, an ihrem Ende springt nichts', () => {
  const line: [number, number][] = [[0, 0], [40, 0]];
  expect(ontoCenterline(20, 9, [line])).toEqual([20, 9]);
  expect(ontoCenterline(20, 2, [line])[1]).toBeCloseTo(0);
  expect(ontoCenterline(0.2, 2, [line])[1]).toBeGreaterThan(1.9);
});

it('Helle erfasste Erde ist trocken, Beete bleiben dunkel', () => {
  const kind = (id: string) => surveySurfaces.find((s) => s.id === id)!.kind;
  expect(kind('hpt-41-hof-hinten')).toBe('earth');
  expect(kind('hpt-60-acker')).toBe('soil');
  expect(kind('park-mulch-1')).toBe('soil');
});

it('Eine teils verschobene Straße behält auch die Ecken, die liegen bleiben, sonst fehlt dort der Asphalt', () => {
  const line: Road['line'] = [[-1, 0, 0], [-40, 0, -60], [-86, 0, -83], [-107.8, 0, -101.6], [-127, 0, -122.9], [-149.8, 0, -142.1]];
  const [after] = surveyRoads([road('secondary', line)]);
  expect(after!.line.slice(0, 2)).toEqual(line.slice(0, 2));
});

it('Gehwege folgen dem Luftbild, nicht der Schätzung der Kacheln', () => {
  const gone = walks.find(({ walk }) => !Math.max(...walk))!;
  const kept = walks.find(({ walk }) => Math.max(...walk))!;
  const [without, narrowed, other] = surveyRoads([gone, kept, { id: 'x', was: [2, 1] }].map(({ id, was }) =>
    ({ ...road('residential', [[9000, 0, 9000], [9050, 0, 9000]]), id, sidewalk: was as [number, number] })));
  expect(without!.sidewalk).toBeUndefined();
  expect(narrowed!.sidewalk).toEqual(kept.walk);
  expect(other!.sidewalk).toEqual([2, 1]);
});
