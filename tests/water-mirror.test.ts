import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { mirrorLevel, placeBelow } from '../src/water/mirror.ts';
import type { Waters } from '../src/water/waters.ts';

function camera(reversed: boolean, system: THREE.CoordinateSystem): THREE.PerspectiveCamera {
  const made = new THREE.PerspectiveCamera(55, 16 / 9, 0.05, 8000);
  made.coordinateSystem = system;
  (made as unknown as { _reversedDepth: boolean })._reversedDepth = reversed;
  made.position.set(3, 1.4, -2);
  made.lookAt(10, -0.5, -14);
  made.updateProjectionMatrix();
  made.updateMatrixWorld();
  return made;
}

const LEVEL = -0.6;

describe.each([
  ['WebGPU, umgekehrte Tiefe', true, THREE.WebGPUCoordinateSystem],
  ['WebGL, umgekehrte Tiefe', true, THREE.WebGLCoordinateSystem],
  ['WebGL', false, THREE.WebGLCoordinateSystem],
  ['WebGPU', false, THREE.WebGPUCoordinateSystem],
] as const)('Kamera unter dem Wasser: %s', (_name, reversed, system) => {
  const eye = camera(reversed, system);
  const below = new THREE.PerspectiveCamera();
  placeBelow(below, eye, LEVEL);
  const seen = (point: THREE.Vector3, from: THREE.PerspectiveCamera) => point.clone().applyMatrix4(from.matrixWorldInverse).applyMatrix4(from.projectionMatrix);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(below.projectionMatrix.clone().multiply(below.matrixWorldInverse), system, reversed);

  it('sieht Dinge dort, wo ihr Spiegelbild im Bild liegt', () => {
    const top = new THREE.Vector3(9, 6, -30);
    const image = new THREE.Vector3(9, 2 * LEVEL - 6, -30);
    const [mirrored, straight] = [seen(top, below), seen(image, eye)];
    expect(mirrored.x).toBeCloseTo(straight.x, 5);
    expect(mirrored.y).toBeCloseTo(-straight.y, 5);
    expect(below.matrixWorld.determinant()).toBeCloseTo(1, 6);
  });

  it('schneidet am Wasserspiegel ab', () => {
    const ahead = (height: number) => new THREE.Vector3(9, LEVEL + height, -13);
    expect(frustum.containsPoint(ahead(0.05))).toBe(true);
    expect(frustum.containsPoint(ahead(-0.05))).toBe(false);
  });

  it('behält auch ferne Bäume', () => {
    const direction = new THREE.Vector3(7, 0, -12).normalize();
    const far = new THREE.Vector3(3, LEVEL + 20, -2).addScaledVector(direction, 2000);
    expect(frustum.containsPoint(far)).toBe(true);
  });
});

describe('Welches Wasser sich spiegelt', () => {
  const pond = (x: number, level: number) => ({ level, rings: [[x, -20, x + 10, -20, x + 10, -10, x, -10]], box: [x, -20, x + 10, -10] as [number, number, number, number] });
  const waters: Waters = { lakes: [pond(-5, -1), pond(40, -2)], ditches: [{ half: 0.7, line: [-20, -6, -0.5, 20, -6, -0.5], box: [-20, -6, 20, -6] }] };
  const everywhere = new THREE.Frustum();
  for (const plane of everywhere.planes) plane.set(new THREE.Vector3(0, 1, 0), 1e6);
  const eye = new THREE.Vector3(0, 1, 0);

  it('nimmt das nächste', () => {
    expect(mirrorLevel(waters, eye, everywhere, { lakes: 100, ditches: 20 }, null)).toBe(-0.5);
    expect(mirrorLevel(waters, eye, everywhere, { lakes: 100, ditches: 2 }, null)).toBe(-1);
  });

  it('bleibt bei fast gleicher Entfernung beim alten', () => {
    expect(mirrorLevel(waters, new THREE.Vector3(21, 1, -15), everywhere, { lakes: 100, ditches: 1 }, -2)).toBe(-2);
    expect(mirrorLevel(waters, new THREE.Vector3(21, 1, -15), everywhere, { lakes: 100, ditches: 1 }, null)).toBe(-1);
  });

  it('übergeht Wasser, das hinter anderem verschwindet', () => {
    const hidden = (box: THREE.Box3) => box.max.y < -0.8 && box.max.y > -1;
    expect(mirrorLevel(waters, eye, everywhere, { lakes: 100, ditches: 2 }, null, hidden)).toBe(-2);
    expect(mirrorLevel(waters, eye, everywhere, { lakes: 100, ditches: 20 }, null, () => true)).toBeNull();
  });

  it('spiegelt nichts von unten und nichts in der Ferne', () => {
    expect(mirrorLevel(waters, new THREE.Vector3(0, -3, 0), everywhere, { lakes: 100, ditches: 20 }, null)).toBeNull();
    expect(mirrorLevel(waters, eye, everywhere, { lakes: 5, ditches: 2 }, null)).toBeNull();
  });
});
