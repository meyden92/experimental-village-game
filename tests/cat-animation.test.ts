import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { Colliders } from '../src/cat/collision.ts';
import { CoursePilot, coursePieces } from '../src/cat/course.ts';
import { Animator } from '../src/cat/model/animator.ts';
import type { Foot } from '../src/cat/model/feet.ts';
import { groundUnder } from '../src/cat/model/under.ts';
import { Rig } from '../src/cat/model/rig.ts';
import type { CatModel, CatPose } from '../src/cat/cat-model.ts';
import { CatPlayer } from '../src/cat/player.ts';
import { flatGround } from '../src/world/terrain.ts';
import { run, skeleton, type Trial } from '../tools/cat/haltung.ts';

const COURSE_SPAWN = { x: 0, z: 0, lookAt: { x: 0, z: 10 } };
/** Höhe des Ballens über dem Boden, bis zu der eine Pfote aufliegt */
const CONTACT = 0.018;
const PAWS = ['toesL', 'fingersL', 'toesR', 'fingersR'];
const footing = (animator: Animator) => (animator as unknown as { stepper: { feet: Foot[] } }).stepper.feet;

/** Größte Änderung der Drehung eines Beingelenks von Bild zu Bild, in Grad */
function snap(trial: Trial, from = 1) {
  const past = new Map<string, THREE.Quaternion[]>();
  let worst = 0;
  run({
    ...trial,
    each(t, _object, _animator, bones) {
      if (t < from) return;
      for (const [name, bone] of bones) {
        if (!/^(arm|forearm|hand|fingers|thigh|shin|foot|toes)[LR]$/.test(name)) continue;
        const seen = past.get(name) ?? past.set(name, []).get(name)!;
        seen.push(bone.getWorldQuaternion(new THREE.Quaternion()));
        if (seen.length < 3) continue;
        const [a, b, c] = seen as [THREE.Quaternion, THREE.Quaternion, THREE.Quaternion];
        const [first, second] = [b.clone().multiply(a.clone().invert()), c.clone().multiply(b.clone().invert())];
        worst = Math.max(worst, THREE.MathUtils.radToDeg(first.angleTo(second)));
        seen.shift();
      }
    },
  });
  return worst;
}

/** Größter Weg einer stehenden Pfote zwischen zwei Bildern und tiefste Lage unter dem Boden, in Millimetern */
function watch(trial: Trial, from = 1) {
  const last: (THREE.Vector3 | null)[] = PAWS.map(() => null);
  const steps = PAWS.map(() => 0);
  const floorAt = (p: THREE.Vector3) => trial.groundAt?.(p.x, p.z, p.y) ?? 0;
  let slip = 0;
  let sunk = 0;
  let contacts = 0;
  let slips = 0;
  run({
    ...trial,
    each(t, _object, animator, bones) {
      footing(animator).forEach((foot, i) => {
        const at = bones.get(PAWS[i]!)!.getWorldPosition(new THREE.Vector3());
        if (t >= from) {
          // Nur was den Boden berührt, kann rutschen.
          const touches = trial.pose?.mode === 'climb' || at.y - floorAt(at) < CONTACT;
          if (last[i] && foot.planted && touches) {
            const moved = at.distanceTo(last[i]!) * 1000;
            slip = Math.max(slip, moved);
            contacts++;
            if (moved > 4) slips++;
          }
          if (!last[i] && foot.planted) steps[i]!++;
          if (trial.pose?.mode !== 'climb') sunk = Math.max(sunk, (floorAt(at) - at.y) * 1000);
        }
        last[i] = foot.planted ? at : null;
      });
    },
  });
  return { slip, sunk, steps, share: slips / contacts };
}

/** Größte Änderung der Bewegung von Bild zu Bild, in Millimetern. Ab etwa 6 mm sieht man ein Zucken. */
function jerk(pose: Partial<CatPose>): number {
  const paths = ['hips', 'chest', 'head'].map((name) => ({ name, at: [] as THREE.Vector3[] }));
  let worst = 0;
  run({
    pose,
    seconds: 4,
    each(t, _object, _animator, bones) {
      for (const { name, at } of paths) {
        at.push(bones.get(name)!.getWorldPosition(new THREE.Vector3()));
        if (at.length < 3) continue;
        if (t > 1) worst = Math.max(worst, at[2]!.clone().addScaledVector(at[1]!, -2).add(at[0]!).length() * 1000);
        at.shift();
      }
    },
  });
  return worst;
}

describe('Rumpf und Kopf', () => {
  it.each([0.4, 0.8, 1.2, 1.6, 2.2, 4, 6.5])('zucken nicht bei %s m/s', (speed) => {
    // Im vollen Lauf federt der Körper stärker.
    expect(jerk({ speed })).toBeLessThan(speed > 5 ? 8 : 6);
  });
});

describe('Pfoten', () => {
  const gaits: [string, Partial<CatPose>][] = [
    ['Schleichen', { speed: 0.6, low: true }],
    ['langsam', { speed: 0.4 }],
    ['Gehen', { speed: 0.8 }],
    ['schnelles Gehen', { speed: 1.4 }],
    ['Trab', { speed: 2.2 }],
    ['schneller Trab', { speed: 4 }],
    ['Galopp', { speed: 6.5 }],
    ['Kurve', { speed: 1.4, yawRate: 2 }],
    ['Klettern', { mode: 'climb', speed: 1 }],
  ];
  it.each(gaits)('rutschen nicht: %s', (_name, pose) => {
    const { slip, sunk, steps } = watch({ pose, seconds: 4 });
    expect(slip).toBeLessThan(1);
    expect(sunk).toBeLessThan(1);
    expect(Math.min(...steps)).toBeGreaterThan(1);
  });

  it('stehen am Hang auf der Fläche', () => {
    const slope = (_x: number, z: number) => z * 0.3;
    const hill = watch({ pose: { speed: 0.8, pitch: Math.atan(0.3) }, seconds: 4, groundAt: slope });
    expect(hill.slip).toBeLessThan(3);
    expect(hill.sunk).toBeLessThan(12);
  });

  it.each([0.6, 1.2, 2.2])('stehen auf Treppen auf und ab fest: %s m/s', (speed) => {
    for (const rise of [0.16, -0.16, 0.1]) {
      // Auf hohen Stufen reicht ein Bein für einzelne Bilder nicht ganz.
      const { share } = watch({ pose: { speed }, seconds: 5, groundAt: (_x, z) => Math.floor(z / 0.3) * rise });
      expect(share).toBeLessThan(0.05);
    }
  });

  it('bleiben im Sitzen, Liegen und Putzen liegen', () => {
    for (const rest of ['sit', 'lie', 'groom'] as const) expect(watch({ seconds: 8, rest }, 6).sunk).toBeLessThan(15);
  });
});

describe('Jagd', () => {
  /** Lauert auf eine Maus schräg vor sich, packt sie nach 2 s und trägt sie dann. */
  const during = (t: number): Partial<CatPose> => ({
    gaze: t < 2.6 ? new THREE.Vector3(0.25, 0.02, 0.6) : null,
    stalk: t < 2 ? 1 : 0,
    low: t < 2,
    dip: t > 2 && t < 2.5 ? 1 : 0,
    carry: t > 2.3,
  });

  const mouthHeights = (fps: number) => {
    const heights: number[] = [];
    let slack = 0;
    run({
      seconds: 4,
      fps,
      during,
      each(t, object, animator) {
        const { y } = new THREE.Vector3().setFromMatrixPosition(animator.mouth).applyMatrix4(object.matrixWorld);
        heights.push(y);
        // Das Becken pendelt nur über den Pfoten, sie bleiben stehen.
        if (t > 0.8 && t < 2) slack = Math.max(slack, ...footing(animator).map((foot) => (foot.planted ? 0 : 1)));
      },
    });
    return { lowest: Math.min(...heights), last: heights.at(-1)!, slack };
  };

  it.each([10, 17, 30, 60])('packt die Maus am Boden und hebt sie an, bei %s Bildern je Sekunde', (fps) => {
    const { lowest, last, slack } = mouthHeights(fps);
    expect(lowest).toBeGreaterThan(0);
    expect(lowest).toBeLessThan(0.07);
    expect(last).toBeGreaterThan(0.15);
    expect(Math.abs(last - mouthHeights(60).last)).toBeLessThan(0.01);
    expect(slack).toBe(0);
  });
});

describe('Testparcours', () => {
  it('läuft mit dem Skelett durch, ohne dass etwas reißt oder rutscht', () => {
    const colliders = new Colliders();
    for (const piece of coursePieces()) colliders.add(piece.id, piece.geometry, piece);
    const app = { ground: flatGround, colliders, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() };
    const { root, bones } = skeleton();
    const object = new THREE.Group();
    const tilt = new THREE.Group();
    tilt.matrixAutoUpdate = false;
    object.add(tilt.add(root));
    const animator = new Animator(new Rig(root, bones), { groundAt: (x, z, y) => groundUnder(app, x, z, y), random: () => 0.5 });
    let mode = '';
    const model: CatModel = {
      object,
      update(dt, pose) {
        animator.update(dt, pose, object);
        tilt.matrix.copy(animator.tilt);
        mode = pose.mode;
      },
      dispose() {},
    };
    const player = new CatPlayer(app as never, { model, spawn: COURSE_SPAWN, playable: false });
    const pilot = new CoursePilot(player.motion);
    player.pilot = (dt) => pilot.next(dt);
    const last: (THREE.Vector3 | null)[] = PAWS.map(() => null);
    const slips: string[] = [];
    let planted = 0;
    let lowest = Infinity;
    while (!pilot.done) {
      player.update(1 / 60);
      object.updateMatrixWorld(true);
      const where = `Abschnitt ${pilot.leg}, ${pilot.state()}`;
      for (const [name, bone] of bones) if (!Number.isFinite(bone.matrixWorld.elements[13])) throw new Error(`${name} reißt: ${where}`);
      // Der Rumpf darf nicht im Boden versinken.
      for (const name of ['hips', 'chest']) {
        const { x, y, z } = bones.get(name)!.getWorldPosition(new THREE.Vector3());
        if (mode === 'ground') lowest = Math.min(lowest, y - groundUnder(app, x, z, object.position.y));
      }
      footing(animator).forEach((foot, i) => {
        const at = bones.get(PAWS[i]!)!.getWorldPosition(new THREE.Vector3());
        const touches = mode === 'climb' || at.y - groundUnder(app, at.x, at.z, at.y) < CONTACT;
        if (last[i] && foot.planted && touches) {
          planted++;
          const slip = at.distanceTo(last[i]!) * 1000;
          if (slip > 4) slips.push(`${slip.toFixed(0)} mm ${PAWS[i]} ${mode} ${where}`);
        }
        last[i] = foot.planted ? at : null;
      });
    }
    expect(lowest).toBeGreaterThan(0);
    // Beim Landen und an Kanten darf eine Pfote kurz nachgreifen.
    expect(slips.length / planted, slips.join('\n')).toBeLessThan(0.02);
  });
});

describe('Beine', () => {
  // Früher knickten die Pfoten beim Abheben und Aufsetzen in einem Bild um bis zu 90 Grad um.
  it.each([0.4, 0.8, 1.4, 2.2])('knicken bei %s m/s nicht in einem Bild um', (speed) => {
    expect(snap({ pose: { speed }, seconds: 3 })).toBeLessThan(40);
  });
  it('bleiben beim Losgehen und Anhalten weich', () => {
    const { smoothstep } = THREE.MathUtils;
    expect(snap({ seconds: 4, during: (t) => ({ speed: 0.8 * smoothstep(t, 0.8, 1.2) * (1 - smoothstep(t, 2.4, 2.7)) }) }, 0.5)).toBeLessThan(40);
  });
});

describe('Maul beim Miauen', () => {
  /** Kieferwinkel über die Zeit, in Grad */
  function jaw(mouthing: CatPose['mouthing']): number[] {
    const angles: number[] = [];
    let called = false;
    let rest: THREE.Quaternion | null = null;
    run({
      seconds: 4,
      pose: { mouthing },
      during(t) {
        const meow = t >= 1 && !called;
        called ||= meow;
        return { meow };
      },
      each(t, _object, _animator, bones) {
        const { quaternion } = bones.get('jaw')!;
        rest ??= quaternion.clone();
        if (t >= 1) angles.push(THREE.MathUtils.radToDeg(quaternion.angleTo(rest)));
      },
    });
    return angles;
  }
  const open = (angles: number[]) => angles.filter((a) => a > 3).length / 60;

  it('bleibt so lange offen, wie der Laut dauert', () => {
    expect(open(jaw({ seconds: 0.6, open: 1, flutter: 0 }))).toBeCloseTo(0.6, 0);
    expect(open(jaw({ seconds: 2, open: 1, flutter: 0 }))).toBeGreaterThan(1.6);
  });

  it('zittert beim Schnattern und geht dabei weniger weit auf', () => {
    const chatter = jaw({ seconds: 1.6, open: 0.45, flutter: 6.5 });
    const peaks = chatter.filter((a, i) => a > 3 && a > chatter[i - 1]! && a >= chatter[i + 1]!).length;
    expect(peaks).toBeGreaterThan(6);
    expect(Math.max(...chatter)).toBeLessThan(Math.max(...jaw({ seconds: 1.6, open: 1, flutter: 0 })) * 0.6);
  });
});
