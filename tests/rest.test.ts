import { BoxGeometry, Matrix4, PlaneGeometry, Vector3 } from 'three/webgpu';
import { describe, expect, test } from 'vitest';
import { Colliders } from '../src/cat/collision.ts';
import { cosyAt, type Site } from '../src/rest/cosy.ts';
import { RestSystem } from '../src/rest/index.ts';
import { parsePlaces, Places, type Place } from '../src/rest/places.ts';
import { restNews, restText } from '../src/ui/hunt-hints.ts';
import { flatGround } from '../src/world/terrain.ts';

/** Sonne im Süden, 20 Grad hoch */
const SUN = new Vector3(0, Math.sin(0.35), Math.cos(0.35));
const site = (boxes: [size: [number, number, number], at: [number, number, number]][] = [], more: Partial<Site> = {}): Site => {
  const colliders = new Colliders();
  boxes.forEach(([size, at], i) => colliders.add(`k${i}`, new BoxGeometry(...size), { matrix: new Matrix4().makeTranslation(...at) }));
  return { ground: flatGround, colliders, sun: SUN, crowns: () => [], ...more };
};
const HERE = { x: 0, y: 0, z: 0 };

describe('Was gemütlich ist', () => {
  test('freie Fläche liegt in der Sonne', () => expect(cosyAt(site(), HERE)).toBe('sun'));
  test('hinter einem Haus nicht', () => expect(cosyAt(site([[[8, 6, 1], [0, 3, 6]]]), HERE)).toBeNull());
  test('auch eine dünne Wand wirft Schatten, egal wie weit weg', () => {
    const wall = (z: number) => {
      const place = site();
      place.colliders.add('wand', new PlaneGeometry(8, 9).translate(0, 4.5, 0), { matrix: new Matrix4().makeTranslation(0, 0, z) });
      return place;
    };
    for (let z = 1; z < 9; z += 0.07) expect(cosyAt(wall(z), HERE)).toBeNull();
  });
  test('ein Haus im Rücken stört nicht', () => expect(cosyAt(site([[[8, 6, 1], [0, 3, -3]]]), HERE)).toBe('sun'));
  test('im Schatten zählt eine Mauer als Aussicht', () => {
    const shade = site([[[8, 9, 1], [0, 4.5, 6]], [[4, 1, 0.5], [0, 0.5, 0]]]);
    expect(cosyAt(shade, { x: 0, y: 1, z: 0 })).toBe('high');
  });
  test('und ein Vordach als Schutz', () => expect(cosyAt(site([[[4, 0.1, 4], [0, 2, 0]], [[8, 2, 0.2], [0, 1, 2]]]), HERE)).toBe('roof'));
  test('eine Baumkrone vor der Sonne wirft Schatten, eine dahinter nicht', () => {
    const tree = (z: number) => () => [{ x: 0, z, h: 8, r: 3 }];
    expect(cosyAt(site([], { crowns: tree(12) }), HERE)).toBeNull();
    expect(cosyAt(site([], { crowns: tree(-12) }), HERE)).toBe('sun');
  });
});

/** So viel vom Spieler, wie das Hinlegen braucht */
function lying(sunny = true) {
  const { ground, colliders } = site();
  const motion = { mode: 'ground', swimming: false, low: false, speed: 0, surfaceNormal: new Vector3(0, 1, 0), position: new Vector3() };
  const player = { motion, rester: null };
  const rest = new RestSystem({ ground, colliders } as never, player as never, sunny ? SUN : null, new Places());
  const wait = (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.05) rest.update(0.05);
  };
  return { rest, motion, wait };
}

describe('Hinlegen', () => {
  test('erst treten, dann liegen, dann schlafen', () => {
    const { rest, wait } = lying();
    const found: number[] = [];
    rest.listeners.add((_place, count) => found.push(count));
    expect(rest.act()).toBe(true);
    expect(rest.pose).toBe('knead');
    wait(4);
    expect(rest.pose).toBe('lie');
    expect(rest.content).toBe(false);
    wait(4);
    expect(rest.content).toBe(true);
    wait(20);
    expect(rest.pose).toBe('sleep');
    expect(found).toEqual([1]);
    rest.act();
    expect(rest.pose).toBeNull();
    expect(rest.content).toBe(false);
  });
  test('am bekannten Platz schnurrt sie wieder, ohne ihn doppelt zu zählen', () => {
    const { rest, wait } = lying();
    for (let i = 0; i < 2; i++) {
      rest.act();
      wait(9);
      expect(rest.content).toBe(true);
      rest.stop();
    }
    expect(rest.places.list).toHaveLength(1);
  });
  test('ohne Sonne und Schutz ist es nur eine Stelle', () => {
    const { rest, wait } = lying(false);
    rest.act();
    wait(9);
    expect(rest.content).toBe(false);
    expect(rest.places.list).toHaveLength(0);
  });
  test('nicht im Lauf und nicht am steilen Hang', () => {
    const { rest, motion } = lying();
    motion.speed = 3;
    expect(rest.act()).toBe(false);
    motion.speed = 0;
    motion.surfaceNormal.set(0, 0.8, 0.6);
    expect(rest.act()).toBe(false);
  });
  test('der Hinweis kommt, wenn sie eine Weile stillsteht', () => {
    const { rest, motion, wait } = lying();
    wait(1);
    expect(rest.offer).toBeNull();
    wait(2);
    expect(rest.offer).toBe('sun');
    motion.speed = 1;
    wait(0.1);
    expect(rest.offer).toBeNull();
  });
});

test('ein verdorbener Stand hält nichts auf', () => {
  const good: Place = { cosy: 'sun', x: 1, y: 2, z: 3 };
  expect(parsePlaces(JSON.stringify([good, { cosy: 'bett', x: 1, y: 1, z: 1 }, null]))).toEqual([good]);
  expect(parsePlaces('{')).toEqual([]);
  expect(parsePlaces(null)).toEqual([]);
});

test('Hinweise gibt es nur am Anfang', () => {
  expect(restText('sun', 0, false)).toContain('[R]');
  expect(restText('sun', 3, false)).toBeNull();
  expect(restNews('high', 1)).toContain('erster');
  expect(restNews('high', 2)).toContain('2.');
});
