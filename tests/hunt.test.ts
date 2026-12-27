import { describe, expect, test } from 'vitest';
import { CatPlayer } from '../src/cat/player.ts';
import { Colliders } from '../src/cat/collision.ts';
import { CatMotion, SPEED } from '../src/cat/motion.ts';
import { Hunt, HUNT, type CatState, type Field, type HuntEvent } from '../src/hunt/hunt.ts';
import { fieldOf } from '../src/hunt/index.ts';
import { parseScore } from '../src/hunt/score.ts';
import { alarmRate, Vole, VOLE } from '../src/hunt/vole.ts';
import { lessonText } from '../src/ui/hunt-hints.ts';
import { random as seeded } from '../src/audio/synth.ts';
import { flatGround, type Footing } from '../src/world/terrain.ts';
import { BoxGeometry, Group, Matrix4, PerspectiveCamera, Scene } from 'three/webgpu';

const DT = 1 / 60;
const DOOR = { x: 0, z: -30 };
const still: CatState = { x: 0, y: 0, z: 0, yaw: 0, mode: 'ground', speed: 0, low: true, swimming: false, leaping: false, bang: 0 };
const meadow = (seed = 1): Field => ({ random: seeded(seed), soft: () => true, open: () => true });

/** Katze und Maus wie im Spiel, die Katze von `play` gesteuert */
function scene(vole: Vole, field = meadow()) {
  const cat = new CatMotion({ ground: flatGround, colliders: new Colliders() });
  cat.place(0, 0, 0);
  const hunt = new Hunt(field, DOOR);
  hunt.voles.push(vole);
  const events: HuntEvent[] = [];
  hunt.tell = (event) => events.push(event);
  const state = (): CatState => ({ x: cat.position.x, y: 0, z: cat.position.z, yaw: cat.yaw, mode: cat.mode, speed: cat.speed, low: cat.low, swimming: false, leaping: cat.mode === 'leap' || cat.mode === 'air', bang: 0 });
  const step = (how: { sneak?: boolean; run?: boolean; go?: boolean; jump?: boolean }) => {
    const [dx, dz] = [vole.x - cat.position.x, vole.z - cat.position.z];
    const far = Math.hypot(dx, dz) || 1;
    const go = how.go ? 1 : 0;
    const prey = how.jump ? hunt.prey(state()) : null;
    if (prey) hunt.pounce();
    cat.step(DT / 2, { x: (dx / far) * go, z: (dz / far) * go, sneak: how.sneak ?? false, run: how.run ?? false, jump: how.jump ?? false, prey });
    cat.step(DT / 2, { x: (dx / far) * go, z: (dz / far) * go, sneak: how.sneak ?? false, run: how.run ?? false, jump: false });
    hunt.update(DT, state());
    return far;
  };
  return { cat, hunt, events, step, state };
}

const grazing = (x: number, z: number, seed = 1) => {
  const vole = new Vole({ x, z }, meadow(seed), 2);
  Object.assign(vole, { state: 'graze', out: 1, yaw: 0 });
  return vole;
};

/** Schleicht, hält still, solange die Maus lauscht, und springt aus der Nähe. */
function stalk(seed: number): HuntEvent[] {
  const vole = grazing(0, 5, seed);
  const { events, step, hunt } = scene(vole, meadow(seed));
  for (let t = 0; t < 60 && !events.includes('caught') && !events.includes('missed'); t += DT) {
    const near = step({ sneak: true, go: vole.alarm < 0.3 && vole.state !== 'freeze' });
    if (near < 1.05 && vole.state !== 'freeze' && vole.state !== 'flee') {
      step({ sneak: true, jump: true });
      for (let i = 0; i < 60; i++) step({});
      break;
    }
    if (!hunt.voles.includes(vole)) break;
  }
  return events;
}

describe('Mäusejagd', () => {
  test('eine rennende Katze verscheucht die Maus, bevor sie da ist', () => {
    const vole = grazing(0, 7);
    const { events, step } = scene(vole);
    for (let t = 0; t < 3; t += DT) step({ run: true, go: true });
    expect(events).toContain('squeak');
    expect(events).toContain('gone');
    expect(events).not.toContain('caught');
  });

  test('wer schleicht, wartet und aus der Nähe springt, fängt meistens', () => {
    const results = Array.from({ length: 30 }, (_, i) => stalk(i + 1).includes('caught'));
    const share = results.filter(Boolean).length / results.length;
    expect(share).toBeGreaterThan(0.6);
  });

  test('der Satz endet mit den Pfoten bei der Maus, die gewarnte ist schon fort', () => {
    for (const [alarm, caught] of [[0, true], [0.6, false]] as const) {
      const vole = grazing(0.2, 0.9);
      vole.home.z = 3;
      Object.assign(vole, { alarm, state: alarm ? 'freeze' : 'graze', yaw: Math.PI });
      const { events, step, hunt } = scene(vole);
      step({ jump: true });
      for (let t = 0; t < 1; t += DT) step({});
      expect(events.includes('caught')).toBe(caught);
      expect(hunt.carrying).toBe(caught);
    }
  });

  test.each([10, 17, 30, 60])('eine ahnungslose Maus am eigenen Loch wird gefangen, bei %s Bildern je Sekunde', (fps) => {
    for (const far of [0.7, 1, 1.3]) {
      const app = { ground: flatGround, colliders: new Colliders(), scene: new Scene(), camera: new PerspectiveCamera() };
      const model = { object: new Group(), update() {}, dispose() {} };
      const player = new CatPlayer(app as never, { model, spawn: { x: 0, z: 0, lookAt: { x: 0, z: 9 } }, playable: false });
      const hunt = new Hunt({ ...meadow(), soft: () => false }, DOOR);
      const vole = grazing(0, far);
      vole.home.z = vole.z;
      Object.assign(vole, { wait: 99 });
      hunt.voles.push(vole);
      const state = (): CatState => {
        const { position: { x, z }, mode, yaw, speed, low } = player.motion;
        return { x, y: 0, z, yaw, mode, speed, low, swimming: false, leaping: mode === 'leap' || mode === 'air', bang: 0 };
      };
      player.hunter = {
        gaze: null, stalk: 0, carrying: false, dip: 0, act: () => false, meowed() {},
        prey(heading) {
          const prey = hunt.prey(state(), heading);
          if (prey) hunt.pounce();
          return prey;
        },
      };
      let t = 0;
      let jumped = false;
      player.pilot = () => {
        const jump = !jumped && t > 0.5;
        jumped ||= jump;
        return { x: 0, z: 0, run: false, sneak: true, jump };
      };
      for (; t < 2; t += 1 / fps) {
        player.update(1 / fps);
        hunt.update(1 / fps, state());
      }
      expect(hunt.carrying).toBe(true);
    }
  });

  test('Ohren und Augen: Rennen hört sie weit, Schleichen erst nah, hinter ihr sieht sie nichts', () => {
    const vole = { x: 0, z: 0, yaw: 0 };
    const cat = { x: 0, z: -5, speed: SPEED.run, low: false, leaping: false, bang: 0 };
    expect(alarmRate(vole, cat)).toBeGreaterThan(1);
    expect(alarmRate(vole, { ...cat, speed: SPEED.sneak, low: true })).toBe(0);
    const near = { ...cat, z: 1, speed: SPEED.sneak, low: true };
    expect(alarmRate(vole, near)).toBeGreaterThan(alarmRate(vole, { ...near, z: -1 }));
  });

  test('ohne Störung bleibt die Maus in der Nähe ihres Lochs und wandert dort umher', () => {
    const vole = new Vole({ x: 0, z: 0 }, meadow(5), 0);
    let far = 0;
    const seen = new Set<string>();
    for (let t = 0; t < 90; t += DT) {
      vole.update(DT, { ...still, x: 20 });
      far = Math.max(far, Math.hypot(vole.x, vole.z));
      seen.add(vole.state);
      expect(Number.isFinite(vole.x + vole.z + vole.yaw)).toBe(true);
    }
    expect(far).toBeGreaterThan(0.6);
    expect(far).toBeLessThan(VOLE.range + 0.1);
    expect([...seen].sort()).toEqual(['dart', 'emerge', 'graze']);
  });

  test('auch bei 10 Bildern je Sekunde kommt die Fliehende im Loch an', () => {
    const vole = grazing(0, 0);
    Object.assign(vole, { x: 1.5, z: 0.7 });
    for (let i = 0; i < 20; i++) vole.update(0.1, { ...still, bang: i ? 0 : 9 });
    expect(vole.state).toBe('below');
  });

  test('abgelegt vor der Tür zählt die Maus, anderswo lässt sie sich wieder aufnehmen', () => {
    const hunt = new Hunt(meadow(), DOOR);
    hunt.carrying = true;
    expect(hunt.act(still)).toBe(true);
    expect([hunt.carrying, hunt.score.brought, hunt.canPick(still)]).toEqual([false, 0, true]);
    hunt.dipped = 1;
    expect(hunt.act(still)).toBe(true);
    expect(hunt.carrying).toBe(true);
    const home = { ...still, ...DOOR };
    for (let i = 0; i < 12; i++) {
      hunt.carrying = true;
      hunt.dipped = 1;
      hunt.act({ ...home, x: i * 0.05 });
    }
    expect(hunt.score.brought).toBe(12);
    expect(hunt.score.gifts).toHaveLength(HUNT.gifts);
    hunt.dipped = 1;
    // Geschenke bleiben liegen, dort miaut die Katze wieder.
    expect(hunt.act(home)).toBe(false);
  });

  test('Löcher entstehen um die Katze, mit Abstand und nur auf weichem Boden', () => {
    const field = { ...meadow(3), soft: (x: number) => x > 0 };
    const hunt = new Hunt(field, DOOR);
    for (let t = 0; t < 30; t += DT) hunt.update(DT, still);
    expect(hunt.voles).toHaveLength(HUNT.voles);
    for (const { home } of hunt.voles) {
      expect(home.x).toBeGreaterThan(0);
      expect(Math.hypot(home.x, home.z)).toBeGreaterThanOrEqual(HUNT.ring[0]);
    }
    for (let t = 0; t < 1; t += DT) hunt.update(DT, { ...still, x: 200 });
    expect(hunt.voles.every(({ home }) => home.x > 180)).toBe(true);
  });

  test('Mäuse leben auf Gras, nicht in Wänden und Hecken, und laufen nicht hindurch', () => {
    const colliders = new Colliders();
    colliders.add('wand', new BoxGeometry(4, 1, 0.1), { matrix: new Matrix4().makeTranslation(0, 0.5, 1) });
    const ground = { ...flatGround, footingAt: (x: number) => (x < 5 ? 'grass' : 'asphalt') as Footing };
    colliders.add('hecke', new BoxGeometry(2, 1.5, 2), { matrix: new Matrix4().makeTranslation(-6, 0.75, 0) });
    const field = fieldOf({ ground, colliders });
    expect([0, 5.5, -6].map((x) => field.soft(x, 0))).toEqual([true, false, false]);
    expect([field.soft(0, 1), field.soft(0, 0.6), field.soft(0, 0.2)]).toEqual([false, false, true]);
    expect(field.open({ x: 0, z: 0 }, { x: 0, z: 2 })).toBe(false);
    expect(field.open({ x: 0, z: 0 }, { x: 1, z: 0 })).toBe(true);
  });

  test('ein verdorbener Spielstand schadet nicht', () => {
    const empty = { caught: 0, brought: 0, gifts: [] };
    for (const text of [null, '', 'x', 'null', '3', '{"gifts":[null,{"x":"a"}],"caught":-1}']) expect(parseScore(text)).toEqual(empty);
    expect(parseScore('{"caught":4,"brought":2,"gifts":[{"x":1,"z":2,"yaw":0}]}')).toEqual({ caught: 4, brought: 2, gifts: [{ x: 1, z: 2, yaw: 0, gift: true }] });
  });

  test('Hinweise verstummen nach den ersten Mäusen, nur das Ablegen bleibt', () => {
    expect(lessonText('sneak', 0, false)).toContain('[C]');
    expect(lessonText('sneak', 0, true)).toContain('{b}');
    expect(lessonText('sneak', 2, false)).toBeNull();
    expect(lessonText('lay', 9, false)).toContain('[E]');
  });
});
