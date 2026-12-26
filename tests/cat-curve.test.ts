import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { skeleton } from '../tools/cat/haltung.ts';
import { play } from '../tools/cat/spielen.ts';
import { curve } from '../tools/cat/spiel.ts';

const atRest = skeleton().bones;
/** Wohin ein Knochen zeigt, in der Ruhehaltung nach vorn */
const heading = (bone: THREE.Object3D) => {
  const rest = atRest.get(bone.name)!.getWorldQuaternion(new THREE.Quaternion()).invert();
  const at = new THREE.Vector3(0, 0, 1).applyQuaternion(rest).applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()));
  return Math.atan2(at.x, at.z);
};
const between = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** Größte Biegung zwischen Becken und Kopf in Grad, größter Ruck des Kopfes und größter Abstand einer Hinterpfote zur Seite */
function measure(turns: number[], hold: number, how: 'walk' | 'run' | 'sneak', rate: number) {
  let bend = 0;
  let sideways = 0;
  let whip = 0;
  let last: [number, number] | null = null;
  play(1 + turns.length * hold + 0.5, (t, object, _animator, bones) => {
    if (t < 0.9) return;
    const head = heading(bones.get('head')!);
    bend = Math.max(bend, between(head, heading(bones.get('hips')!)));
    for (const name of ['toesL', 'toesR']) {
      const local = object.worldToLocal(bones.get(name)!.getWorldPosition(new THREE.Vector3()));
      sideways = Math.max(sideways, Math.abs(local.x));
    }
    const turned = last ? Math.atan2(Math.sin(head - last[0]), Math.cos(head - last[0])) * rate : 0;
    if (last) whip = Math.max(whip, Math.abs(turned - last[1]));
    last = [head, turned];
  }, { pilot: curve(turns, hold, how), rate });
  return { bend: THREE.MathUtils.radToDeg(bend), sideways, whip };
}

describe('Kurven', () => {
  const ways: [string, number[], number][] = [['rechtwinklig', [90], 1], ['Kehrtwende', [180], 1.2], ['Zickzack', [60, -60, 60, -60], 0.35], ['Kreis', [40, 80, 120, 160, 200, 240, 280], 0.2]];
  for (const how of ['sneak', 'walk', 'run'] as const) {
    it.each(ways)(`verrenken die Katze nicht: ${how}, %s`, (_name, turns, hold) => {
      for (const rate of [17, 60]) {
        const { bend, sideways } = measure(turns, hold, how, rate);
        expect(bend, `Biegung bei ${rate} Bildern`).toBeLessThan(46);
        expect(sideways, `Hinterpfote zur Seite bei ${rate} Bildern`).toBeLessThan(0.2);
      }
      expect(measure(turns, hold, how, 60).whip, 'Ruck des Kopfes in rad/s je Bild').toBeLessThan(2.2);
    });
  }
});
