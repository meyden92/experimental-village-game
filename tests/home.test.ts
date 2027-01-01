import { describe, expect, it } from 'vitest';
import { chooseHome, HOME, HOMES, homeSpawn } from '../src/home/index.ts';
import { blockAt } from '../src/ui/blocks.ts';
import { readPlace } from '../src/core/params.ts';

describe('Zuhause', () => {
  it('würfelt für neue Spieler und bleibt danach dabei', () => {
    expect(chooseHome(null, () => 0)).toBe(HOMES[0]);
    expect(chooseHome('gibt-es-nicht', () => 0.9999)).toBe(HOMES.at(-1));
    expect(chooseHome(HOMES[3]!.id, () => 0)).toBe(HOMES[3]);
  });

  it('verteilt die Plätze über das Dorf', () => {
    expect(HOMES.length).toBeGreaterThanOrEqual(15);
    expect(new Set(HOMES.map(({ id }) => id)).size).toBe(HOMES.length);
    expect(new Set(HOMES.map(({ cat }) => blockAt(cat[0], cat[1])?.nr)).size).toBeGreaterThan(5);
  });

  it('hat an jedem Platz alles für das erste Kapitel in der Nähe', () => {
    for (const { cat, bowl, table, pots, trail } of HOMES) {
      const way = ([x, z]: readonly [number, number]) => Math.hypot(x - cat[0], z - cat[1]);
      expect(way(bowl)).toBeLessThan(2);
      expect(trail).toHaveLength(3);
      for (const spot of trail) expect(way(spot)).toBeLessThan(35);
      for (const spot of [table, pots]) expect(way(spot)).toBeLessThan(200);
    }
  });

  it('nimmt in Tests und Werkzeugen immer denselben Platz', () => {
    expect(HOME).toBe(HOMES[0]);
    expect(homeSpawn()).toMatchObject({ x: HOME.cat[0], z: HOME.cat[1] });
  });

  it('liest einen festen Startplatz aus der Adresszeile', () => {
    expect(readPlace('331,357')).toEqual([331, 357]);
    expect(readPlace('1,2,3,4')).toEqual([1, 2, 3, 4]);
    for (const text of [null, '', '1', '1,2,3', 'a,b']) expect(readPlace(text)).toBeNull();
  });
});
