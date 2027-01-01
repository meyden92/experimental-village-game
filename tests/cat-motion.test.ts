import { BoxGeometry, Matrix4, PerspectiveCamera, PlaneGeometry, Vector3 } from 'three/webgpu';
import { beforeAll, describe, expect, test } from 'vitest';
import { FollowCamera } from '../src/cat/camera.ts';
import { Colliders } from '../src/cat/collision.ts';
import { COURSE, CoursePilot, coursePieces } from '../src/cat/course.ts';
import { CatMotion, SPEED, type Intent } from '../src/cat/motion.ts';
import { flatGround, type Ground } from '../src/world/terrain.ts';

const DT = 1 / 120;
const idle: Intent = { x: 0, z: 0, run: false, sneak: false, jump: false };
const south: Intent = { ...idle, z: 1 };

function run(cat: CatMotion, seconds: number, intent: Intent): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) cat.step(DT, { ...intent, jump: intent.jump && i === 0 });
}

function boxes(...list: { size: [number, number, number]; at: [number, number, number]; climbable?: boolean }[]) {
  const colliders = new Colliders();
  list.forEach(({ size, at, climbable }, i) =>
    colliders.add(`box-${i}`, new BoxGeometry(...size), {
      matrix: new Matrix4().makeTranslation(at[0], at[1] + size[1] / 2, at[2]),
      climbable,
    }),
  );
  return colliders;
}

function catAt(colliders: Colliders, ground: Ground = flatGround): CatMotion {
  const cat = new CatMotion({ ground, colliders });
  cat.place(0, 0, 0);
  return cat;
}

describe('Bewegung', () => {
  test('geht, rennt und schleicht mit eigenem Tempo', () => {
    for (const [intent, speed] of [
      [south, SPEED.walk],
      [{ ...south, run: true }, SPEED.run],
      [{ ...south, sneak: true }, SPEED.sneak],
    ] as const) {
      const cat = catAt(new Colliders());
      run(cat, 1.5, intent);
      expect(cat.speed).toBeCloseTo(speed, 1);
    }
  });

  test('geht seitwärts und rückwärts, ohne sich vom Blick abzuwenden', () => {
    for (const [x, z] of [[1, 0], [-1, 0], [0, -1]] as const) {
      const cat = catAt(new Colliders());
      run(cat, 1.5, { ...idle, x, z, face: 0 });
      expect(Math.cos(cat.yaw)).toBeGreaterThan(0.6);
      expect(cat.position.x * x + cat.position.z * z).toBeGreaterThan(0.5);
      expect(Math.abs(cat.position.x * z) + Math.abs(cat.position.z * x)).toBeLessThan(0.3);
    }
  });

  test('folgt dem Gelände bergauf und bergab', () => {
    const hill: Ground = { heightAt: (_, z) => Math.sin(z / 3) };
    const cat = catAt(new Colliders(), hill);
    for (let i = 0; i < 1200; i++) {
      cat.step(DT, { ...south, run: true });
      expect(cat.mode).toBe('ground');
      expect(cat.position.y).toBeCloseTo(hill.heightAt(0, cat.position.z), 5);
    }
  });

  test('rennt nicht durch eine hauchdünne Wand', () => {
    const colliders = new Colliders();
    colliders.add('wand', new PlaneGeometry(4, 4), { matrix: new Matrix4().makeTranslation(0, 0, 3) });
    const cat = catAt(colliders);
    run(cat, 3, { ...south, run: true });
    expect(cat.position.z).toBeLessThan(2.95);
    expect(cat.position.z).toBeGreaterThan(2.6);
  });

  test('gleitet an einer Wand entlang', () => {
    const cat = catAt(boxes({ size: [10, 2, 0.2], at: [0, 0, 1] }));
    run(cat, 2, { ...idle, x: Math.SQRT1_2, z: Math.SQRT1_2 });
    expect(cat.position.x).toBeGreaterThan(1.5);
  });

  test('springt gezielt auf eine Kante und fällt auf der anderen Seite herunter', () => {
    const cat = catAt(boxes({ size: [3, 1.6, 1], at: [0, 0, 1] }));
    run(cat, 1.2, { ...idle, jump: true });
    expect(cat.position.y).toBeCloseTo(1.6, 2);
    run(cat, 2, south);
    expect(cat.position.y).toBe(0);
    expect(cat.impact).toBeGreaterThan(3);
  });

  test('springt ohne Ziel in die Luft und landet wieder', () => {
    const cat = catAt(boxes({ size: [3, 3, 1], at: [0, 0, 1] }));
    cat.step(DT, { ...idle, jump: true });
    expect(cat.mode).toBe('air');
    run(cat, 1, idle);
    expect(cat.mode).toBe('ground');
    expect(cat.position.y).toBe(0);
  });

  test('klettert nur an kletterbaren Flächen und springt wieder ab', () => {
    const cat = catAt(boxes({ size: [3, 6, 0.4], at: [0, 0, 0.6], climbable: true }));
    run(cat, 3, { ...south, jump: true });
    expect(cat.mode).toBe('climb');
    expect(cat.position.y).toBeGreaterThan(2);
    run(cat, 0.1, { ...idle, z: -1, jump: true });
    expect(cat.mode).toBe('air');
    run(cat, 2, idle);
    expect(cat.mode).toBe('ground');
  });

  test('klettert rückwärts bis auf den Boden', () => {
    const cat = catAt(boxes({ size: [3, 6, 0.4], at: [0, 0, 0.6], climbable: true }));
    run(cat, 2, { ...south, jump: true });
    run(cat, 4, { ...idle, z: -1 });
    expect(cat.mode).toBe('ground');
    expect(cat.position.y).toBe(0);
  });

  test('passt durch 19 cm hohe und 13 cm breite Durchgänge, nicht durch engere', () => {
    const under = (gap: number) => boxes({ size: [6, 1, 0.05], at: [0, gap, 1] });
    const between = (gap: number) =>
      boxes({ size: [3, 3, 1], at: [-1.5 - gap / 2, 0, 1.5] }, { size: [3, 3, 1], at: [1.5 + gap / 2, 0, 1.5] });
    for (const [colliders, passes] of [
      [under(0.19), true],
      [under(0.15), false],
      [between(0.13), true],
      [between(0.1), false],
    ] as const) {
      const cat = catAt(colliders);
      run(cat, 4, south);
      expect(cat.position.z > 2.5).toBe(passes);
    }
  });

  test.each([0, 0.3, 0.8, 1.4])('läuft einen 4 cm breiten Zaun entlang, gedreht um %f', (angle) => {
    const colliders = new Colliders();
    colliders.add('zaun', new BoxGeometry(0.04, 1, 6), {
      matrix: new Matrix4().makeRotationY(angle).setPosition(Math.sin(angle) * 3.5, 0.5, Math.cos(angle) * 3.5),
    });
    const cat = catAt(colliders);
    cat.place(0, 0, angle);
    run(cat, 1.2, { ...idle, jump: true });
    expect(cat.position.y).toBeCloseTo(1, 2);
    // Der Spieler trifft die Richtung nie genau.
    run(cat, 2.5, { ...idle, x: Math.sin(angle + 0.3), z: Math.cos(angle + 0.3) });
    expect(cat.position.y).toBeCloseTo(1, 2);
    expect(Math.hypot(cat.position.x, cat.position.z)).toBeGreaterThan(3);
  });

  test('kommt frei, wenn ein Gebäude auf ihr nachgeladen wird', () => {
    const colliders = new Colliders();
    const cat = catAt(colliders);
    colliders.add('mauer', new BoxGeometry(0.3, 1, 4), { matrix: new Matrix4().makeTranslation(0.05, 0.5, 0) });
    run(cat, 0.1, idle);
    expect(colliders.overlaps(cat.center(new Vector3()), cat.radius - 0.005)).toBe(false);
  });

  test('startet nicht im Inneren eines Hauses', () => {
    const cat = catAt(boxes({ size: [4, 5, 4], at: [0, 0, 0] }));
    expect(Math.max(Math.abs(cat.position.x), Math.abs(cat.position.z))).toBeGreaterThan(2);
  });
});

test('Kollisionskörper lassen sich entfernen und teilen sich Geometrie', () => {
  const colliders = new Colliders();
  const geometry = new BoxGeometry(1, 1, 1);
  const at = (x: number) => ({ matrix: new Matrix4().makeRotationY(0.5).setPosition(x, 0.5, 0).scale(new Vector3(2, 2, 2)) });
  colliders.add('a', geometry, at(0));
  colliders.add('b', geometry, at(100));
  expect(colliders.surfacesBelow(100, 0, 5, 0)[0]!.y).toBeCloseTo(1.5);
  expect(colliders.closest(new Vector3(100, 2, 0), 1)!.distance).toBeCloseTo(0.5);
  colliders.remove('b');
  expect(colliders.closest(new Vector3(100, 2, 0), 1)).toBeNull();
  expect(colliders.overlaps(new Vector3(0, 0.5, 0), 5)).toBe(true);
});

describe('Testparcours', () => {
  const colliders = new Colliders();
  beforeAll(() => {
    for (const piece of coursePieces()) colliders.add(piece.id, piece.geometry, piece);
  });

  test('läuft bis ins Ziel, ohne hängen zu bleiben', () => {
    const cat = catAt(colliders);
    const pilot = new CoursePilot(cat);
    while (!pilot.done) cat.step(DT, pilot.next(DT));
    expect(pilot.leg).toBe(COURSE.length);
  });

  test('hält die Kamera frei und hinter der Blickrichtung', () => {
    const cat = catAt(colliders);
    const pilot = new CoursePilot(cat);
    const camera = new PerspectiveCamera();
    const view = new FollowCamera(camera, { ground: flatGround, colliders });
    const subject = () => ({ position: cat.position, core: cat.center(new Vector3()), yaw: cat.yaw, speed: cat.speed });
    const look = new Vector3();
    view.snap(subject());
    while (!pilot.done) {
      cat.step(DT, pilot.next(DT));
      view.update(DT, subject(), { turn: 0, tilt: 0, zoom: 0 });
      const where = `Kamera ${camera.position.toArray()} bei Abschnitt ${pilot.leg}`;
      camera.getWorldDirection(look);
      expect(look.x * Math.sin(view.yaw) + look.z * Math.cos(view.yaw), where).toBeGreaterThan(0.6);
      expect(camera.position.y, where).toBeGreaterThan(0.1);
      expect(colliders.overlaps(camera.position, 0.03, 'camera'), where).toBe(false);
    }
  });

  /** Kommt die Katze von hier in irgendeiner Richtung wenigstens einen halben Meter weit? */
  function canLeave(cat: CatMotion): boolean {
    const { x, y, z } = cat.position;
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2;
      const from = cat.position.clone();
      const intent = { ...idle, x: Math.sin(angle), z: Math.cos(angle) };
      run(cat, 1.2, { ...intent, jump: i % 2 === 1 });
      if (Math.hypot(cat.position.x - x, cat.position.y - y, cat.position.z - z) > 0.5) return true;
      if (from.distanceTo(cat.position) > 0.5) return true;
    }
    return false;
  }

  test.each([1, 2, 3, 4, 5, 6])('hält zufälligen Eingaben stand (%i)', (seed) => {
    let state = seed * 7919;
    const random = () => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state / 2147483648;
    };
    const cat = catAt(colliders);
    const center = new Vector3();
    for (let round = 0; round < 200; round++) {
      if (round % 8 === 0) cat.place((random() - 0.5) * 3, random() * 68, random() * 6.3);
      const angle = random() * Math.PI * 2;
      const size = random() < 0.15 ? 0 : 1;
      const intent = { x: Math.sin(angle) * size, z: Math.cos(angle) * size, run: random() < 0.4, sneak: random() < 0.2, jump: false };
      const steps = 20 + Math.floor(random() * 160);
      for (let i = 0; i < steps; i++) {
        cat.step(DT, { ...intent, jump: random() < 0.02 });
        expect(Number.isFinite(cat.position.x + cat.position.y + cat.position.z)).toBe(true);
        expect(cat.position.y).toBeGreaterThan(-0.001);
        // Im Sprung sind die Beine angezogen, dort prüft die Bahn selbst.
        if (cat.mode !== 'leap') {
          const free = !colliders.overlaps(cat.center(center), cat.radius - 0.005);
          expect(free, `steckt bei ${cat.position.toArray()} (${cat.mode})`).toBe(true);
        }
      }
      if (round % 4 === 3) {
        const at = cat.position.toArray().map((v) => v.toFixed(2));
        const mode = cat.mode;
        expect(canLeave(cat), `kommt nicht weg von ${at} (${mode})`).toBe(true);
      }
    }
  });
});
