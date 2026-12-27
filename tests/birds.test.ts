import { BoxGeometry, Matrix4 } from 'three/webgpu';
import { describe, expect, test } from 'vitest';
import { random as seeded } from '../src/audio/synth.ts';
import { BLACKBIRD, Flock, FLOCK, noticeReach, SPARROW, type BirdEvent, type Site, type Species, type Watched } from '../src/birds/flock.ts';
import { siteOf } from '../src/birds/index.ts';
import { Colliders } from '../src/cat/collision.ts';
import { Hunt } from '../src/hunt/hunt.ts';
import { Vole } from '../src/hunt/vole.ts';
import { flatGround } from '../src/world/terrain.ts';

const open = (seed: number): Site => ({
  random: seeded(seed),
  feeding: () => 0,
  perch: (x, z) => ({ x, y: 5, z, hidden: false }),
  sees: () => true,
  clear: () => true,
});
const away: Watched = { x: 0, y: 0, z: 0, speed: 0, low: false, leaping: false, bang: 0 };

/** Ein fressender Trupp und eine Katze, die geradewegs auf ihn zugeht */
function approach(species: Species, speed: number, low: boolean, fps = 60, seed = 1) {
  const flock = new Flock(species, open(seed));
  const events: BirdEvent[] = [];
  flock.tell = (event) => events.push(event);
  flock.update(0.01, away);
  const cat = { ...away, speed, low };
  const { x, z } = flock.birds[0]!;
  const far = Math.hypot(x, z);
  let left = 0;
  for (let t = 0; t < far / speed; t += 1 / fps) {
    [cat.x, cat.z] = [(x / far) * speed * t, (z / far) * speed * t];
    flock.update(1 / fps, cat);
    if (events.includes('flush')) {
      left = Math.min(...flock.birds.map((b) => Math.hypot(b.x - cat.x, b.z - cat.z)));
      break;
    }
  }
  return { flock, events, cat, left };
}

describe('Vögel am Boden', () => {
  test('sie fressen in der Nähe der Katze, dicht beisammen', () => {
    const flock = new Flock(SPARROW, open(3));
    flock.update(0.01, away);
    for (const bird of flock.birds) {
      expect(bird.state).toBe('feed');
      expect(Math.hypot(bird.x, bird.z)).toBeGreaterThan(FLOCK.ring[0] - 2);
      expect(Math.hypot(bird.x - flock.birds[0]!.x, bird.z - flock.birds[0]!.z)).toBeLessThan(2.5);
    }
  });

  test.each([10, 17, 30, 60])('sie fliegen auf, bevor eine rennende Katze da ist, bei %s Bildern je Sekunde', (fps) => {
    for (const species of [SPARROW, BLACKBIRD]) {
      for (let seed = 1; seed < 6; seed++) {
        const { events, left } = approach(species, 5, false, fps, seed);
        expect(events).toContain('flush');
        expect(left).toBeGreaterThan(1.5);
      }
    }
  });

  test('wer schleicht, kommt viel näher heran, aber nicht bis zum Vogel', () => {
    const mean = (speed: number, low: boolean) => [1, 2, 3, 4, 5].reduce((sum, seed) => sum + approach(SPARROW, speed, low, 60, seed).left / 5, 0);
    const [sneaking, walking] = [mean(0.6, true), mean(1.2, false)];
    expect(sneaking).toBeGreaterThan(0.3);
    expect(sneaking).toBeLessThan(walking * 0.6);
    expect(noticeReach({ speed: 0.6, low: true, leaping: false })).toBeLessThan(noticeReach({ speed: 0.6, low: false, leaping: false }));
  });

  test('erst schauen sie auf, dann fliegen alle, und später kommen sie wieder herunter', () => {
    const { flock, events, cat } = approach(SPARROW, 1.2, false);
    expect(events.indexOf('alert')).toBeLessThan(events.indexOf('flush'));
    for (let t = 0; t < 6; t += 1 / 30) flock.update(1 / 30, { ...cat, speed: 0 });
    expect(flock.birds.map((b) => b.state)).toEqual(Array(5).fill('sit'));
    for (const bird of flock.birds) expect(bird.y).toBeCloseTo(5);
    const gone = { ...away, x: cat.x + 14 };
    let back = false;
    for (let t = 0; t < 40 && !back; t += 1 / 30) {
      flock.update(1 / 30, gone);
      back = flock.birds.every((b) => b.state === 'feed');
    }
    expect(back).toBe(true);
    for (const bird of flock.birds) expect(bird.y).toBeCloseTo(0);
  });

  test('ein sitzender Vogel lässt die Katze nicht an sich heran', () => {
    const { flock, cat } = approach(SPARROW, 1.2, false);
    for (let t = 0; t < 6; t += 1 / 30) flock.update(1 / 30, { ...cat, speed: 0 });
    const bird = flock.birds[2]!;
    flock.update(1 / 30, { ...away, x: bird.x + 1, y: 5, z: bird.z });
    flock.update(1 / 30, { ...away, x: bird.x + 1, y: 5, z: bird.z });
    expect(bird.state).toBe('fly');
  });

  test('läuft die Katze in eine neue Gegend, kommen sie dorthin geflogen und tauchen nicht vor ihr auf', () => {
    const flock = new Flock(SPARROW, open(5));
    flock.update(0.01, away);
    const cat = { ...away, x: 200 };
    const seen = new Set<string>();
    let before = flock.birds.map((b) => b.state);
    for (let t = 0; t < 30; t += 1 / 30) {
      flock.update(1 / 30, cat);
      flock.birds.forEach((b, i) => {
        if (b.state === 'feed' && Math.hypot(b.x - cat.x, b.z - cat.z) < 40) seen.add(before[i]!);
      });
      before = flock.birds.map((b) => b.state);
    }
    expect(flock.state).toBe('feed');
    expect([...seen].sort()).toEqual(['feed', 'fly']);
  });

  test('sie fliegen nicht durch Wände und setzen sich auf das Dach', () => {
    const colliders = new Colliders();
    colliders.add('haus', new BoxGeometry(8, 5, 8), { matrix: new Matrix4().makeTranslation(0, 2.5, 12) } as never);
    const site = siteOf({ ground: { ...flatGround, footingAt: () => 'grass' }, colliders }, seeded(2));
    expect(site.feeding(0, 0, true)).toBe(0);
    expect(site.feeding(0, 12, true)).toBeNull();
    expect(site.feeding(0, 8.05, true)).toBeNull();
    expect(site.perch(0, 12, false)?.y).toBeCloseTo(5);
    const low = (x: number, z: number, y = 0) => ({ x, y, z });
    expect(site.sees(low(0, 0), low(0, 24))).toBe(false);
    expect(site.sees(low(0, 0), low(7, 0))).toBe(true);
    expect(site.clear({ from: low(0, 0), over: low(0, 12, 1), to: low(0, 24) })).toBe(false);
    expect(site.clear({ from: low(0, 0), over: low(0, 4, 8), to: low(0, 12, 5) })).toBe(true);
  });

  test('ihr Warnruf lässt nahe Mäuse erstarren, ferne nicht', () => {
    const field = { random: seeded(1), soft: () => false, open: () => true };
    const hunt = new Hunt(field, { x: 0, z: 0 });
    for (const x of [3, 20]) {
      const vole = new Vole({ x, z: 0 }, field, 1);
      Object.assign(vole, { state: 'graze', out: 1 });
      hunt.voles.push(vole);
    }
    const [near, far] = hunt.voles as [Vole, Vole];
    hunt.warn({ x: 0, z: 0 }, 5);
    hunt.voles.forEach((v) => v.update(1 / 60, { x: 50, z: 50, speed: 0, low: true, leaping: false, bang: 0 }));
    expect(near.state).toBe('freeze');
    expect(far.state).not.toBe('freeze');
  });
});
