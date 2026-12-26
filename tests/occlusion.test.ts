import * as THREE from 'three/webgpu';
import { expect, it } from 'vitest';
import { meetsTunnel, updateOcclusion } from '../src/cat/occlusion.ts';

const box = (x: number, z: number) => new THREE.Box3(new THREE.Vector3(x, 0, z), new THREE.Vector3(x + 2, 1, z + 2));

it('findet genau die Stücke zwischen Kamera und Katze', () => {
  updateOcclusion(new THREE.Vector3(0, 0.6, 0), new THREE.Vector3(10, 0.2, 0));
  expect(meetsTunnel(box(4, -1))).toBe(true);
  expect(meetsTunnel(box(-1, -1))).toBe(true);
  expect(meetsTunnel(box(9, -1))).toBe(true);
  // Streift nur den Rand des Schlauchs
  expect(meetsTunnel(box(4, 0.3))).toBe(true);
  expect(meetsTunnel(box(4, 1))).toBe(false);
  expect(meetsTunnel(box(11, -1))).toBe(false);
  expect(meetsTunnel(box(-4, -1))).toBe(false);
});

it('hält den Schlauch zu, wenn die Kamera der Katze nicht folgt', () => {
  updateOcclusion(new THREE.Vector3(0, 0.6, 0), new THREE.Vector3(30, 0.2, 0));
  expect(meetsTunnel(box(4, -1))).toBe(false);
});
