import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Shroud, VeilView } from '../src/effects/veil.ts';

const [WIDTH, HEIGHT] = [48, 30];

function cameraAt(x = 0, z = 0, turn = 0): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(60, 1.6, 0.05, 8000);
  camera.position.set(x, 0, z);
  camera.rotation.y = turn;
  camera.updateMatrixWorld();
  return camera;
}

/** Vom Nullpunkt nach -z gesehen: links bis zur Bildmitte eine Wand in 10 m, rechts freie Sicht. Liest wie aus der Grafikkarte. */
function scene(movers: VeilView['movers'] = []): VeilView {
  const camera = cameraAt();
  const view = new VeilView();
  view.look(camera);
  view.zeroToOne = false;
  view.movers.push(...movers);
  const raw = (distance: number) => new THREE.Vector3(0, 0, -distance).applyMatrix4(camera.projectionMatrix).z / 2 + 0.5;
  const data = new Float32Array(WIDTH * HEIGHT * 4);
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    const depth = raw(i % WIDTH < WIDTH / 2 ? 10 : 2000);
    data.set([depth, depth, (Math.floor(i / WIDTH) + 0.5) / HEIGHT, 1], i * 4);
  }
  view.read(data);
  return view;
}

function shroud(camera = cameraAt(), view = scene()): Shroud {
  const result = new Shroud();
  result.lay(camera, [view, view]);
  return result;
}

describe('Verdecktes', () => {
  it('verdeckt nur, was ganz hinter der Wand liegt', () => {
    const now = shroud();
    expect(now.hidesSphere(-8, 0, -20, 2)).toBe(true);
    expect(now.hidesSphere(-4, 0, -9, 2)).toBe(false);
    expect(now.hidesSphere(8, 0, -20, 2)).toBe(false);
    expect(now.hidesSphere(-1, 0, -20, 2)).toBe(false);
    const box = (x: number, z: number) => new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(x, 0, z), new THREE.Vector3(3, 3, 3));
    expect(now.hidesBox(box(-8, -20))).toBe(true);
    expect(now.hidesBox(box(0, -20))).toBe(false);
    expect(now.hidesSphere(-8, 0, 20, 2)).toBe(false);
  });

  it('hält Himmel bei kurzer Sichtweite nicht für eine Wand', () => {
    const camera = cameraAt();
    camera.far = 300;
    camera.updateProjectionMatrix();
    const view = new VeilView();
    view.look(camera);
    view.zeroToOne = false;
    view.read(new Float32Array(WIDTH * HEIGHT * 4).map((_, i) => (i % 4 === 2 ? (Math.floor(i / 4 / WIDTH) + 0.5) / HEIGHT : 1)));
    expect(shroud(cameraAt(0, -5), view).hidesSphere(0, 0, -400, 2)).toBe(false);
  });

  it('vergisst nach einem Sprung, was vorher verdeckt war', () => {
    expect(shroud(cameraAt(0, 9)).hidesSphere(-9, 0, -40, 1)).toBe(true);
    expect(shroud(cameraAt(0, 11)).hidesSphere(-9, 0, -40, 1)).toBe(false);
  });

  it('wandert mit der Kamera', () => {
    // Einen halben Meter weiter vorn und seitlich verdeckt die Wand noch, was tief dahinter liegt.
    const near = shroud(cameraAt(-0.4, -0.5));
    expect(near.hidesSphere(-9, 0, -20, 2)).toBe(true);
    // Drei Meter nach rechts sieht man hinter die Kante, die vorher bei x = 0 lag.
    const beside = shroud(cameraAt(3));
    expect(shroud().hidesSphere(-4, 0, -30, 1)).toBe(true);
    expect(beside.hidesSphere(-4, 0, -30, 1)).toBe(false);
    expect(beside.hidesSphere(-14, 0, -20, 1)).toBe(true);
  });

  it('zeigt, was beim Drehen neu ins Bild kommt', () => {
    const turned = shroud(cameraAt(0, 0, 0.5));
    expect(turned.hidesSphere(-9, 0, -20, 1.5)).toBe(true);
    expect(turned.hidesSphere(-21, 0, -17, 1.5)).toBe(false);
  });

  it('verdeckt nichts mit dem, was sich bewegt', () => {
    const now = shroud(cameraAt(), scene([[-2.5, 0, -10, 1.5]]));
    expect(now.hidesSphere(-5, 0, -20, 1)).toBe(false);
    expect(now.hidesSphere(-15, 0, -20, 1)).toBe(true);
  });
});
