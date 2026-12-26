import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import type { CatPose } from '../src/cat/cat-model.ts';
import type { Rig } from '../src/cat/model/rig.ts';
import { Shapes } from '../src/cat/model/shapes.ts';
import { run, type Trial } from '../tools/cat/haltung.ts';

const bytes = readFileSync('public/cat/shapes.bin');
const file = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
const POINTS = 40000;

/** Größte Verschiebung und größter Sprung eines Punkts zwischen zwei Bildern, in Millimetern */
function measure(trial: Trial): { shift: number; jump: number } {
  const geometry = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(POINTS * 3), 3));
  let shapes: Shapes | undefined;
  let last: Float32Array | undefined;
  let [shift, jump] = [0, 0];
  run({ ...trial, each(t, _object, animator) {
    shapes ??= new Shapes(file, geometry, (animator as unknown as { rig: Rig }).rig);
    shapes.update();
    const now = geometry.getAttribute('position').array as Float32Array;
    if (t > 1) {
      for (let i = 0; i < now.length; i++) {
        shift = Math.max(shift, Math.abs(now[i]!));
        if (last) jump = Math.max(jump, Math.abs(now[i]! - last[i]!));
      }
      last = Float32Array.from(now);
    }
  } });
  return { shift: shift * 1000, jump: jump * 1000 };
}

describe('Korrekturformen der Hüfte', () => {
  // Im Galopp schwingt der Oberschenkel bis zu 40 Grad je Bild, die Haut muss mit.
  const gaits: [string, Partial<CatPose>, number][] = [
    ['Gehen', { speed: 0.8 }, 12], ['Traben', { speed: 2.2 }, 20], ['Rennen', { speed: 6.5 }, 40], ['Kurvenlaufen', { speed: 2.2, yawRate: 2 }, 28], ['Fallen', { mode: 'air', speed: 2, verticalSpeed: -3 }, 28],
  ];
  it.each(gaits)('verschieben die Haut beim %s sichtbar, aber nie sprunghaft', (_name, pose, most) => {
    const { shift, jump } = measure({ pose, seconds: 2 });
    expect(shift).toBeGreaterThan(1);
    expect(shift).toBeLessThan(70);
    expect(jump).toBeLessThan(most);
  });
  it('lassen die Katze im Stand fast unverändert', () => {
    expect(measure({ seconds: 2, rest: 'stand' }).shift).toBeLessThan(15);
  });
});
