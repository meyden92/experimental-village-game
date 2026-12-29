import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { VeilView } from '../src/effects/veil.ts';

/** Kamera am Nullpunkt mit Blick nach -z. Links eine Wand in 10 m, rechts freie Sicht. */
function scene(): VeilView {
  const camera = new THREE.PerspectiveCamera(60, 1.6, 0.05, 8000);
  camera.updateMatrixWorld();
  const view = new VeilView();
  view.look(camera);
  view.zeroToOne = false;
  for (let r = 0; r < 30; r++) for (let c = 0; c < 48; c++) {
    const i = r * 48 + c;
    view.far[i] = c < 24 ? 10 : 8000;
    view.near[i] = c < 24 ? 10 : 50;
  }
  return view;
}

describe('Verdecktes', () => {
  const view = scene();
  it('verdeckt nur, was ganz hinter der Wand liegt', () => {
    expect(view.hidesSphere(-8, 0, -20, 2, 0)).toBe(true);
    expect(view.hidesSphere(-4, 0, -9, 2, 0)).toBe(false);
    expect(view.hidesSphere(8, 0, -20, 2, 0)).toBe(false);
    expect(view.hidesSphere(-1, 0, -20, 2, 0)).toBe(false);
    const box = (x: number, z: number) => new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(x, 0, z), new THREE.Vector3(3, 3, 3));
    expect(view.hidesBox(box(-8, -20), 0)).toBe(true);
    expect(view.hidesBox(box(0, -20), 0)).toBe(false);
  });

  it('zeigt, was damals nicht im Bild oder hinter der Kamera lag', () => {
    expect(view.hidesSphere(-30, 0, -20, 2, 0)).toBe(false);
    expect(view.hidesSphere(-8, 0, 20, 2, 0)).toBe(false);
  });

  it('wird mit dem Weg der Kamera vorsichtiger', () => {
    expect(view.hidesSphere(-5, 0, -20, 2, 0)).toBe(true);
    expect(view.hidesSphere(-5, 0, -20, 2, 2)).toBe(false);
  });

  it('rechnet rohe Tiefen in Entfernungen um', () => {
    const camera = new THREE.PerspectiveCamera(60, 1.6, 0.05, 8000);
    camera.updateMatrixWorld();
    const seen = new VeilView();
    seen.look(camera);
    seen.zeroToOne = false;
    const ndc = new THREE.Vector3(0, 0, -12).applyMatrix4(camera.projectionMatrix).z;
    const data = new Float32Array(48 * 30 * 4);
    for (let i = 0; i < 48 * 30; i++) data.set([ndc / 2 + 0.5, ndc / 2 + 0.5, (29.5 - Math.floor(i / 48)) / 30, 1], i * 4);
    seen.read(data);
    expect(seen.far[0]).toBeCloseTo(12, 1);
    expect(seen.near[47 + 29 * 48]).toBeCloseTo(12, 1);
  });

  it('verdeckt nichts mit dem, was sich bewegt', () => {
    const camera = new THREE.PerspectiveCamera(60, 1.6, 0.05, 8000);
    camera.updateMatrixWorld();
    const passing = new VeilView();
    passing.look(camera);
    passing.zeroToOne = false;
    const depth = new THREE.Vector3(0, 0, -10).applyMatrix4(camera.projectionMatrix).z / 2 + 0.5;
    const data = new Float32Array(48 * 30 * 4);
    for (let i = 0; i < 48 * 30; i++) data.set([depth, depth, (Math.floor(i / 48) + 0.5) / 30, 1], i * 4);
    passing.read(data);
    expect(passing.hidesSphere(-5, 0, -20, 1, 0)).toBe(true);
    passing.movers.push([-2.5, 0, -10, 2]);
    passing.read(data);
    expect(passing.hidesSphere(-5, 0, -20, 1, 0)).toBe(false);
    expect(passing.hidesSphere(8, 0, -20, 1, 0)).toBe(true);
  });
});
