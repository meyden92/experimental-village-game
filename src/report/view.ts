import * as THREE from 'three/webgpu';
import type { App } from '../core/app.ts';
import { viewText, type View } from './format.ts';

const QUALITY = 0.9;
/** Blickpunkt so weit (m) vor der Kamera */
const AHEAD = 5;
/** Ab dieser Bewegung (m) oder Drehung (rad) ist es eine andere Ansicht und braucht ein eigenes Bild. */
const SAME = { distance: 0.02, angle: 0.004 };
const SIGN = { fill: '#f7b500', ink: '#16191a' };

/** Ein Bild aus dem Spiel und die Kamera dazu */
export interface Snapshot {
  canvas: HTMLCanvasElement;
  view: Omit<View, 'image' | 'marked'>;
  position: THREE.Vector3;
  turn: THREE.Quaternion;
}

export function snapshot(app: App): Snapshot {
  const { camera, renderer, ground } = app;
  // Der Browser leert die Zeichenfläche nach jedem Bild, deshalb unmittelbar davor noch einmal zeichnen.
  app.draw();
  const source = renderer.domElement;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [source.width, source.height];
  canvas.getContext('2d')!.drawImage(source, 0, 0);
  const overGround = ({ x, y, z }: THREE.Vector3): [number, number, number] =>
    [x, y - ground.heightAt(x, z), z].map((n) => Number(n.toFixed(3))) as [number, number, number];
  const target = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(AHEAD).add(camera.position);
  const point = { position: overGround(camera.position), target: overGround(target), fov: Number(camera.fov.toFixed(2)) };
  return {
    canvas,
    view: { camera: point, at: viewText(point), size: [innerWidth, innerHeight] },
    position: camera.position.clone(),
    turn: camera.quaternion.clone(),
  };
}

export const isSameView = ({ position, turn }: Snapshot, camera: THREE.Camera): boolean =>
  position.distanceTo(camera.position) < SAME.distance && turn.angleTo(camera.quaternion) < SAME.angle;

export const toJpeg = (canvas: HTMLCanvasElement): string => canvas.toDataURL('image/jpeg', QUALITY);

/** Das Bild mit nummerierten Pins. Der Ring lässt die Stelle selbst frei. */
export function withPins(source: HTMLCanvasElement, pins: readonly { number: number; screen: readonly [number, number] }[]): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [source.width, source.height];
  const g = canvas.getContext('2d')!;
  g.drawImage(source, 0, 0);
  const unit = canvas.height / 40;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${unit * 1.1}px sans-serif`;
  for (const { number, screen } of pins) {
    const [x, y] = [screen[0] * canvas.width, screen[1] * canvas.height];
    // Am oberen Rand hängt das Schild nach unten.
    const side = y < unit * 4 ? 1 : -1;
    for (const [color, width] of [[SIGN.ink, 0.28], [SIGN.fill, 0.14]] as const) {
      g.strokeStyle = color;
      g.lineWidth = unit * width;
      g.beginPath();
      g.arc(x, y, unit * 0.6, 0, Math.PI * 2);
      g.moveTo(x, y + side * unit * 0.6);
      g.lineTo(x, y + side * unit * 1.6);
      g.stroke();
    }
    g.beginPath();
    g.arc(x, y + side * unit * 2.4, unit * 0.9, 0, Math.PI * 2);
    g.fillStyle = SIGN.fill;
    g.fill();
    g.strokeStyle = SIGN.ink;
    g.stroke();
    g.fillStyle = SIGN.ink;
    g.fillText(String(number), x, y + side * unit * 2.4);
  }
  return canvas;
}
