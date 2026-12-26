import type { App } from './app.ts';
import { measure, settle } from './loop.ts';
import type { Measurement } from './metrics.ts';
import { ride, type RideResult } from './ride.ts';
import type { CameraPoint } from '../world/schema.ts';

type View = Pick<CameraPoint, 'position' | 'target' | 'fov'>;

/** Schnittstelle für tools/shot.ts und tools/measure.ts, nur mit ?manual aktiv. */
export interface Automation {
  backend: App['backend'];
  /** Stellt die Kamera um und zeichnet so lange, bis sich das Bild beruhigt hat. */
  goTo(at: string | View, frames: number): Promise<void>;
  /** Wie goTo, mit freiem Kamerapunkt. */
  look(point: View, frames: number): Promise<void>;
  /** Dasselbe wie look, für tools/shot.ts. */
  view(point: View, frames: number): Promise<void>;
  measure(frames: number): Promise<Measurement>;
  /** Fährt in Echtzeit die Strecke ab und zählt Ruckler. */
  ride(from: number, speed: number, seconds: number): Promise<RideResult>;
}

declare global {
  interface Window {
    __game?: Automation;
    /** Text, wenn der Start gescheitert ist */
    __gameError?: string;
  }
}

export function findCamera(cameras: readonly CameraPoint[], id: string): CameraPoint {
  const point = cameras.find((c) => c.id === id);
  if (!point) {
    throw new Error(`Kamerapunkt "${id}" fehlt. Vorhanden: ${cameras.map((c) => c.id).join(', ')}`);
  }
  return point;
}

export function exposeAutomation(app: App, cameras: readonly CameraPoint[]): void {
  const look: Automation['look'] = async (point, frames) => {
    await app.prepare(point.position[0], point.position[2]);
    app.placeCamera(point);
    await settle(app, frames);
  };
  window.__game = {
    backend: app.backend,
    goTo: (at, frames) => look(typeof at === 'string' ? findCamera(cameras, at) : at, frames),
    look,
    view: look,
    measure: (frames) => measure(app, frames),
    ride: (from, speed, seconds) => ride(app, from, speed, seconds),
  };
}
