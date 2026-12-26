import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { SPEED } from '../src/cat/motion.ts';
import { skeleton } from '../tools/cat/haltung.ts';
import { lake } from '../tools/cat/spiel.ts';
import { play } from '../tools/cat/spielen.ts';

/** Kinn, vom Kopfgelenk aus */
const CHIN = (() => {
  const { root, bones } = skeleton();
  root.updateMatrixWorld(true);
  return new THREE.Vector3(0, 0.275, 0.25).applyMatrix4(bones.get('head')!.matrixWorld.clone().invert());
})();

interface Moment { z: number; speed: number; swim: boolean; chin: number; paws: THREE.Vector3[] }
function cross(rate: number, stop = false): Moment[] {
  const moments: Moment[] = [];
  let time = 0;
  play(9, (_t, object, animator, bones) => {
    const inverse = object.matrixWorld.clone().invert();
    const at = (name: string) => bones.get(name)!.getWorldPosition(new THREE.Vector3());
    const { walk, swimming } = animator as unknown as { walk: { speed: number }; swimming: boolean };
    moments.push({ z: object.position.z, speed: walk.speed, swim: swimming, chin: CHIN.clone().applyMatrix4(bones.get('head')!.matrixWorld).y, paws: ['toesL', 'fingersL', 'toesR', 'fingersR'].map((name) => at(name).applyMatrix4(inverse)) });
  }, { ground: lake, rate, pilot: (dt) => ({ x: 0, z: stop && (time += dt) > 3.5 ? 0 : 1, run: false, sneak: false, jump: false }) });
  return moments;
}

describe('Schwimmen', () => {
  it.each([12, 30, 60])('durch den See und wieder an Land bei %s Bildern je Sekunde', (rate) => {
    const moments = cross(rate);
    const wet = moments.filter(({ swim }) => swim);
    expect(wet.length).toBeGreaterThan(rate);
    expect(moments.at(-1)!.swim).toBe(false);
    expect(moments.at(-1)!.z).toBeGreaterThan(6);
    const settled = wet.slice(rate);
    expect(Math.max(...settled.map(({ speed }) => speed))).toBeLessThanOrEqual(SPEED.swim + 0.01);
    // Das Kinn bleibt knapp über Wasser.
    expect(Math.min(...settled.map(({ chin }) => chin))).toBeGreaterThan(0);
    expect(Math.max(...settled.map(({ chin }) => chin))).toBeLessThan(0.06);
  });
  it('bewegt die Pfoten auch am Ufer ohne Ruck', () => {
    const moments = cross(60);
    let worst = 0;
    for (let i = 31; i < moments.length; i++) moments[i]!.paws.forEach((paw, k) => (worst = Math.max(worst, paw.distanceTo(moments[i - 1]!.paws[k]!))));
    // Im Trab sind es bis zu 6 cm je Bild.
    expect(worst).toBeLessThan(0.07);
  });
  it('tritt auf der Stelle Wasser, statt still zu stehen', () => {
    const last = cross(60, true).slice(-60);
    expect(last.every(({ swim, speed }) => swim && speed < 0.05)).toBe(true);
    const path = last.map(({ paws }) => paws[1]!.z);
    expect(Math.max(...path) - Math.min(...path)).toBeGreaterThan(0.05);
  });
});
