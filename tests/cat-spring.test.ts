import { BoxGeometry, Matrix4, Vector3 } from 'three/webgpu';
import { describe, expect, test } from 'vitest';
import { Colliders } from '../src/cat/collision.ts';
import { CatMotion, type Aim, type Intent } from '../src/cat/motion.ts';
import { flatGround, type Ground } from '../src/world/terrain.ts';
import { play } from '../tools/cat/spielen.ts';

const DT = 1 / 120;
const idle: Intent = { x: 0, z: 0, run: false, sneak: false, jump: false };
type Box = [size: [number, number, number], at: [number, number, number], turn?: number];

function catAmong(boxes: Box[], { ground = flatGround, size = 1 }: { ground?: Ground; size?: number } = {}): { cat: CatMotion; colliders: Colliders } {
  const colliders = new Colliders();
  boxes.forEach(([size, at, turn = 0], i) => colliders.add(`box-${i}`, new BoxGeometry(...size), { matrix: new Matrix4().makeRotationY(turn).setPosition(at[0], at[1] + size[1] / 2, at[2]) }));
  const cat = new CatMotion({ ground, colliders });
  cat.size = size;
  cat.place(0, 0, 0);
  return { cat, colliders };
}

const aim = (cat: CatMotion, more: Partial<Aim> = {}): Aim => ({ heading: 0, eye: cat.position.clone().add(new Vector3(0, 0.5, -1.5)), rise: -0.1, power: 1, ...more });

/** Springt und meldet, welche Arten der Bewegung vorkamen. Steckt die Katze dabei in etwas Festem, schlägt es fehl. */
function spring(cat: CatMotion, colliders: Colliders, target: Aim, seconds = 2.5): string[] {
  const wanted = cat.aim(target);
  const modes = new Set<string>();
  const center = new Vector3();
  const last = cat.position.clone();
  for (let t = 0; t < seconds; t += DT) {
    cat.step(DT, { ...idle, jump: t === 0, spring: wanted });
    modes.add(cat.mode);
    expect(cat.position.distanceTo(last), `Ruck bei ${t.toFixed(2)} s`).toBeLessThan(12 * DT);
    last.copy(cat.position);
    center.copy(cat.position).y += 0.19 * cat.size;
    expect(colliders.overlaps(center, 0.045 * cat.size), `steckt bei ${cat.position.toArray()} (${cat.mode})`).toBe(false);
  }
  return [...modes];
}

describe('Großer Satz', () => {
  test.each([[1.9, 1], [2.6, 1], [3.2, 1], [3.1, 0.8], [3.1, 1.25]])('zieht sich auf eine %f m hohe Mauer, Größe %f', (height, size) => {
    const { cat, colliders } = catAmong([[[4, height, 2], [0, 0, 1.9]]], { size });
    expect(spring(cat, colliders, aim(cat))).toEqual(['leap', 'hang', 'ground']);
    expect(cat.position.y).toBeCloseTo(height, 2);
  });

  test('springt auf eine niedrige Mauer, ohne sich hochzuziehen', () => {
    const { cat, colliders } = catAmong([[[4, 1.2, 2], [0, 0, 2.5]]]);
    expect(spring(cat, colliders, aim(cat))).toEqual(['leap', 'ground']);
    expect(cat.position.y).toBeCloseTo(1.2, 2);
  });

  test('kommt auf einen schmalen Zaun und auf eine schräg stehende Mauer', () => {
    for (const box of [[[4, 2.2, 0.04], [0, 0, 1]], [[4, 2.6, 1], [0, 0, 1.6], 0.5]] as Box[]) {
      const { cat, colliders } = catAmong([box]);
      expect(spring(cat, colliders, aim(cat))).toContain('hang');
      expect(cat.position.y).toBeCloseTo(box[0][1], 2);
    }
  });

  test('zieht sich unter einem Vordach hervor auf das Dach', () => {
    const { cat, colliders } = catAmong([[[4, 2.5, 2], [0, 0, 1.4]], [[4, 0.15, 3], [0, 2.5, 1.2]]]);
    expect(spring(cat, colliders, aim(cat))).toContain('hang');
    expect(cat.position.y).toBeCloseTo(2.65, 2);
  });

  test('reicht ohne Kraft weniger hoch und nie über die Grenze', () => {
    expect(catAmong([[[4, 2.6, 2], [0, 0, 1.9]]]).cat.aim(aim(catAmong([]).cat, { power: 0 }))?.ledge ?? null).toBeNull();
    expect(catAmong([[[4, 3.6, 2], [0, 0, 1.9]]]).cat.aim(aim(catAmong([]).cat))?.ledge ?? null).toBeNull();
  });

  test('springt weit, auch über einen Graben und vom Dach auf die Straße', () => {
    const open = catAmong([]);
    expect(spring(open.cat, open.colliders, aim(open.cat))).toEqual(['leap', 'ground']);
    expect(open.cat.position.z).toBeGreaterThan(3);
    const ditch: Ground = { heightAt: (_, z) => (z > 0.3 && z < 2.8 ? -2 : 0) };
    const over = catAmong([], { ground: ditch });
    spring(over.cat, over.colliders, aim(over.cat));
    expect(over.cat.position.z).toBeGreaterThan(2.8);
    expect(over.cat.position.y).toBe(0);
    const roof = catAmong([[[2, 3, 2], [0, 0, 0]]]);
    roof.cat.position.y = 3;
    spring(roof.cat, roof.colliders, aim(roof.cat, { rise: -0.6 }));
    expect(roof.cat.position.y).toBe(0);
  });

  test('wählt nach dem Blick zwischen Auto und Dach dahinter', () => {
    const boxes: Box[] = [[[4, 1, 0.8], [0, 0, 1.2]], [[4, 2.6, 2], [0, 0, 2.7]]];
    const { cat } = catAmong(boxes);
    expect(cat.aim(aim(cat, { rise: -0.1 }))!.landing.y).toBeCloseTo(1, 2);
    expect(cat.aim(aim(cat, { rise: 0.5 }))!.landing.y).toBeCloseTo(2.6, 2);
  });
});

describe('Kurzer Druck', () => {
  test('zieht sich an einer 2,1 m hohen Mauer hoch', () => {
    const { cat } = catAmong([[[4, 2.1, 2], [0, 0, 1.6]]]);
    for (let t = 0; t < 2.5; t += DT) cat.step(DT, { ...idle, jump: t === 0 });
    expect(cat.position.y).toBeCloseTo(2.1, 2);
  });

  test('fasst im Flug nach einer Kante, die knapp zu hoch ist', () => {
    const { cat } = catAmong([[[2, 1.2, 1], [0, 0, -0.4]], [[4, 1, 2], [0, 0, 1.8]]]);
    cat.position.set(0, 1.2, -0.7);
    const modes = new Set<string>();
    for (let t = 0; t < 2.5; t += DT) {
      cat.step(DT, { ...idle, z: cat.position.z < 1.2 ? 1 : 0 });
      modes.add(cat.mode);
    }
    expect([...modes]).toEqual(['ground', 'air', 'hang']);
    expect(cat.position.y).toBeCloseTo(1, 2);
  });
});

describe('Großer Satz mit der Taste', () => {
  test.each([10, 17, 60])('hält, zielt, springt und zieht sich hoch bei %i Bildern je Sekunde', (rate) => {
    const colliders = new Colliders();
    colliders.add('mauer', new BoxGeometry(4, 2.4, 2).translate(0, 1.2, 1.9));
    let time = 0;
    const input = { blocked: false, read: () => ({ right: 0, forward: 0, run: false, sneak: false, jump: time === 0, hold: time < 0.9, meow: false, rest: false, turn: 0, tilt: 0, zoom: 0 }), dispose() {} };
    const last = new Map<string, Vector3>();
    let end = 0;
    play(3.5, (t, object, _animator, bones) => {
      time = t + 1 / rate;
      end = object.position.y;
      for (const name of ['chest', 'head']) {
        const at = bones.get(name)!.getWorldPosition(new Vector3());
        expect(Number.isFinite(at.y)).toBe(true);
        const before = last.get(name);
        // So schnell wie der Absprung, mehr nicht
        if (before) expect(at.distanceTo(before), `${name} springt bei ${t.toFixed(2)} s`).toBeLessThan(0.05 + 9 / rate);
        last.set(name, at);
      }
    }, { rate, colliders, input: input as never, step: (_t, _player, camera) => {
      camera.position.set(0, 0.6, -1.5);
      camera.lookAt(0, 1, 1);
      camera.updateMatrixWorld();
    } });
    expect(end).toBeCloseTo(2.4, 1);
  });
});
