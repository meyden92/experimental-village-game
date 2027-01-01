import { readFileSync } from 'node:fs';
import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Matrix4, Vector3 } from 'three/webgpu';
import { describe, expect, test } from 'vitest';
import { Colliders } from '../src/cat/collision.ts';
import { CatMotion } from '../src/cat/motion.ts';
import { buildGrown, FORMS, readGrown } from '../src/ground/plants/shape.ts';
import { Gesture, type Spot } from '../src/territory/gesture.ts';
import { spotAt } from '../src/territory/index.ts';
import { Marks, MARKS, parseMarks, type Mark } from '../src/territory/marks.ts';
import type { Block } from '../src/ui/blocks.ts';
import { markNews, markText } from '../src/ui/hunt-hints.ts';
import { flatGround } from '../src/world/terrain.ts';
import { trunkSolid } from '../src/yard/trunk.ts';

const mark = (x: number, z = 0): Mark => ({ kind: 'rub', x, y: 0, z, facing: 0 });

function world(kind: 'post' | 'trunk' | 'low' | 'wall', x: number, z: number) {
  const colliders = new Colliders();
  const [geometry, height] = {
    post: [new BoxGeometry(0.1, 1, 0.1), 1], trunk: [new CylinderGeometry(0.15, 0.19, 3, 24), 3], low: [new BoxGeometry(1, 0.45, 0.1), 0.45], wall: [new BoxGeometry(4, 3, 0.2), 3],
  }[kind] as [BoxGeometry, number];
  colliders.add(kind, geometry, { matrix: new Matrix4().makeTranslation(x, height / 2, z), climbable: kind === 'trunk' || kind === 'low' });
  return { ground: flatGround, colliders };
}

/** Lässt die Katze die Bewegung ausführen und sammelt, was geschieht. */
function perform(place: ReturnType<typeof world>, spot: Spot, fps = 60) {
  const cat = new CatMotion(place);
  cat.place(0, 0, 0);
  const grip = (side: number, height: number, target: Vector3) => void target.copy(spot.point).setY(height).setX(spot.point.x + side);
  const gesture = new Gesture(spot, 0, grip);
  const told: string[] = [];
  gesture.tell = (event) => void told.push(event);
  let nearest = Infinity;
  let seconds = 0;
  for (; !gesture.done && seconds < 12; seconds += 1 / fps) {
    for (let i = 0; i < 120 / fps; i++) cat.step(1 / 120, { x: 0, z: 0, run: false, sneak: false, jump: false, guide: gesture.guide });
    gesture.update(1 / fps, cat.position);
    nearest = Math.min(nearest, Math.hypot(cat.position.x - spot.point.x, cat.position.z - spot.point.z));
  }
  return { cat, gesture, told, nearest, seconds };
}

describe('Stellen zum Markieren', () => {
  const cat = { x: 0, y: 0, z: 0, yaw: 0 };
  test('ein Pfosten neben dem Kopf ist zum Reiben, ein Stamm zum Kratzen', () => {
    expect(spotAt(world('post', 0.16, 0.36), cat)?.kind).toBe('rub');
    const trunk = spotAt(world('trunk', 0, 0.6), cat)!;
    expect(trunk.kind).toBe('scratch');
    expect(trunk.normal.z).toBeCloseTo(-1, 2);
  });
  test('an niedrigem Holz richtet sie sich nicht auf', () => expect(spotAt(world('low', 0, 0.45), cat)?.kind).toBe('rub'));
  test('weiter weg und hinter ihr ist nichts', () => {
    expect(spotAt(world('post', 0, 0.9), cat)).toBeNull();
    expect(spotAt(world('post', 0, -0.4), cat)).toBeNull();
  });
});

describe('Bäume des Dorfs', () => {
  const file = readFileSync('public/ground/plants.bin');
  const grown = readGrown(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer);
  const trees = FORMS.flatMap(({ species, shape, seed }, i) => (grown[i] && shape.crown !== 'bush' ? [{ name: `${species} ${i}`, shape, seed, plant: grown[i] }] : []));
  const still = { x: 0, z: 0, run: false, sneak: false, jump: false };

  test.each(trees)('$name lässt sich kratzen, sobald die Katze daran stößt', ({ shape, seed, plant }) => {
    const { position, index } = buildGrown(shape, seed, plant)[0]!.wood!;
    const wood = new BufferGeometry().setAttribute('position', new BufferAttribute(position, 3)).setIndex(new BufferAttribute(index, 1));
    const solid = trunkSolid(wood, new Matrix4(), shape.height * 0.72, 0.3);
    // Schlank, wie gebaut und breit, siehe plantTrees
    for (const wide of [0.68, 1, 1.5]) for (const from of [0.3, 1.9, 3.4, 5]) {
      const colliders = new Colliders();
      colliders.add('baum', solid, { climbable: true, matrix: new Matrix4().makeScale(wide, 1, wide) });
      const foot = colliders.closest(new Vector3(0, 0.24, 0), 1, 'climbable', true)!.point;
      const cat = new CatMotion({ ground: flatGround, colliders });
      const [dx, dz] = [Math.sin(from), Math.cos(from)];
      cat.place(foot.x + dx * 1.2, foot.z + dz * 1.2, from + Math.PI);
      const core = new Vector3();
      const touches = () => colliders.overlaps(core.copy(cat.position).setY(0.2), 0.16);
      for (let i = 0; i < 360 && !touches(); i++) cat.step(1 / 120, { ...still, x: -dx, z: -dz });
      for (let i = 0; i < 60; i++) cat.step(1 / 120, still);
      const { x, y, z } = cat.position;
      expect(spotAt({ ground: flatGround, colliders }, { x, y, z, yaw: cat.yaw })?.kind, `Breite ${wide}, Richtung ${from}`).toBe('scratch');
    }
  });
});

test('an einem fahrenden Auto haftet keine Marke', () => {
  const place = { ground: flatGround, colliders: new Colliders() };
  place.colliders.add('auto', new BoxGeometry(4, 1.5, 1.8), { matrix: new Matrix4().makeTranslation(0, 0.75, 1.3), roams: true });
  expect(spotAt(place, { x: 0, y: 0, z: 0, yaw: 0 })).toBeNull();
});

describe('Bewegung', () => {
  test.each([20, 60])('beim Reiben kommt sie dicht am Pfosten vorbei und hinterlässt eine Marke, bei %s Bildern je Sekunde', (fps) => {
    const place = world('post', 0.16, 0.36);
    const spot = spotAt(place, { x: 0, y: 0, z: 0, yaw: 0 })!;
    const { cat, gesture, told, nearest, seconds } = perform(place, spot, fps);
    expect(gesture.done).toBe(true);
    expect(told).toEqual(['mark']);
    expect(nearest).toBeLessThan(0.13);
    expect(cat.position.z).toBeGreaterThan(0.3);
    expect(seconds).toBeLessThan(4.5);
  });

  test('beim Kratzen zieht sie mehrmals abwechselnd und steht danach frei', () => {
    const place = world('trunk', 0, 0.6);
    const { cat, told, gesture } = perform(place, spotAt(place, { x: 0, y: 0, z: 0, yaw: 0 })!);
    expect(gesture.done).toBe(true);
    expect(told.filter((e) => e === 'pull')).toHaveLength(8);
    expect(told.filter((e) => e === 'mark')).toHaveLength(1);
    expect(cat.position.z).toBeLessThan(0.16);
  });

  test('eine Stelle an einer Wand hält sie nicht fest, wenn der Weg versperrt ist', () => {
    const place = world('wall', 0, 0.42);
    place.colliders.add('sperre', new BoxGeometry(0.2, 2, 2), { matrix: new Matrix4().makeTranslation(0.3, 1, 0) });
    const { gesture } = perform(place, spotAt(place, { x: 0, y: 0, z: 0, yaw: 0.4 })!);
    expect(gesture.done).toBe(true);
  });
});

describe('Revier', () => {
  const blocks = [{ nr: 1, name: 'Hof' }, { nr: 2, name: 'Nachbarn' }] as Block[];
  const blockOf = (x: number) => blocks[x < 100 ? 0 : 1]!;
  test('meldet jeden Block nur einmal', () => {
    const marks = new Marks();
    expect(marks.add(mark(0), blockOf)?.name).toBe('Hof');
    expect(marks.add(mark(50), blockOf)).toBeNull();
    expect(marks.add(mark(150), blockOf)?.name).toBe('Nachbarn');
  });
  test('zählt Überlappungen einmal', () => {
    const circle = Math.PI * MARKS.reach ** 2;
    expect(new Marks([mark(0)]).area() / circle).toBeCloseTo(1, 1);
    expect(new Marks([mark(0), mark(1)]).area() / circle).toBeLessThan(1.15);
    expect(new Marks([mark(0), mark(100)]).area() / circle).toBeCloseTo(2, 1);
  });
  test('wo es schon nach ihr riecht, markiert sie nicht noch einmal', () => {
    const marks = new Marks([mark(0)]);
    expect(marks.near(5, 0)).toBe(true);
    expect(marks.near(MARKS.apart + 1, 0)).toBe(false);
  });
  test('ein verdorbener Stand hält das Spiel nicht auf', () => {
    expect(parseMarks('{')).toEqual([]);
    expect(parseMarks('{"a":1}')).toEqual([]);
    expect(parseMarks(JSON.stringify([mark(3), null, { kind: 'x' }]))).toEqual([mark(3)]);
  });
  test('Hinweise gibt es nur beim Lernen', () => {
    expect(markText('scratch', 0, false)).toContain('[E]');
    expect(markText('rub', 0, true)).toContain('{x}');
    expect(markText('rub', 5, false)).toBeNull();
    expect(markNews(1, null)).toContain('Karte');
    expect(markNews(7, null)).toBeNull();
    expect(markNews(7, blocks[1]!)).toContain('Nachbarn');
  });
});
