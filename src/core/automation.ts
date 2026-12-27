import type { App } from './app.ts';
import { measure, settle } from './loop.ts';
import { timePasses, type Measurement, type PassCost } from './metrics.ts';
import { ride, type RideResult } from './ride.ts';
import type { CameraPoint } from '../world/schema.ts';
import type { DayCycle } from '../sky/cycle.ts';
import { isSort } from '../weather/weather.ts';
import { readHour } from './params.ts';

type View = Pick<CameraPoint, 'position' | 'target' | 'fov'>;

/** Schnittstelle für tools/shot.ts und tools/measure.ts, nur mit ?manual aktiv. */
export interface Automation {
  /** Für Versuche in tools/probe.ts */
  app: App;
  backend: App['backend'];
  /** Stellt die Kamera um und zeichnet so lange, bis sich das Bild beruhigt hat. */
  goTo(at: string | View, frames: number): Promise<void>;
  /** Wie goTo, mit freiem Kamerapunkt. */
  look(point: View, frames: number): Promise<void>;
  /** Dasselbe wie look, für tools/shot.ts. */
  view(point: View, frames: number): Promise<void>;
  /** Stellt Uhr und Wetter ohne Übergang. Nur mit `uhr` oder `wetter` in der Adresszeile. */
  sky(hour: string, sort: string): void;
  measure(frames: number): Promise<Measurement>;
  /** Was die obersten Gruppen der Szene kosten: jede einmal ausgeblendet und neu gemessen. */
  parts(frames: number): Promise<PartCost[]>;
  /** GPU-Zeit jedes Durchgangs, siehe timePasses. */
  passes(frames: number): Promise<PassCost[]>;
  /** Fährt in Echtzeit die Strecke ab und zählt Ruckler. */
  /** `points`: eigene Strecke statt data/route.json */
  ride(from: number, speed: number, seconds: number, points?: readonly [number, number][]): Promise<RideResult>;
}

export interface PartCost {
  name: string;
  triangles: number;
  drawCalls: number;
  cpuMs: number;
  gpuMs: number | null;
}

async function parts(app: App, frames: number): Promise<PartCost[]> {
  const all = await measure(app, frames);
  const costs: PartCost[] = [];
  const open = [...app.scene.children];
  for (let child = open.shift(); child; child = open.shift()) {
    if (!child.visible) continue;
    // Namenlose Sammelgruppen helfen niemandem, dort zählen die Kinder.
    if (!child.name && child.children.length > 0 && child.type === 'Group') {
      open.push(...child.children);
      continue;
    }
    child.visible = false;
    const without = await measure(app, frames);
    child.visible = true;
    const triangles = all.triangles - without.triangles;
    if (triangles === 0) continue;
    costs.push({
      name: child.name || child.type, triangles, drawCalls: all.drawCalls - without.drawCalls,
      cpuMs: all.cpuMs.median - without.cpuMs.median, gpuMs: all.gpuMs && without.gpuMs ? all.gpuMs.median - without.gpuMs.median : null,
    });
  }
  return costs.sort((a, b) => b.triangles - a.triangles);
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

export function exposeAutomation(app: App, cameras: readonly CameraPoint[], cycle: DayCycle): void {
  const look: Automation['look'] = async (point, frames) => {
    await app.prepare(point.position[0], point.position[2]);
    app.placeCamera(point);
    app.still = true;
    try {
      await settle(app, frames);
    } finally {
      app.still = false;
    }
  };
  window.__game = {
    app,
    backend: app.backend,
    goTo: (at, frames) => look(typeof at === 'string' ? findCamera(cameras, at) : at, frames),
    look,
    view: look,
    sky: (text, sort) => {
      const hour = readHour(text);
      if (!cycle.running || hour === null || !isSort(sort)) throw new Error(`Himmel lässt sich nicht auf ${text}/${sort} stellen`);
      cycle.setHour(hour);
      cycle.setWeather(sort, true);
    },
    measure: (frames) => measure(app, frames),
    parts: (frames) => parts(app, frames),
    passes: (frames) => timePasses(app, () => settle(app, frames).then(() => frames)),
    ride: (from, speed, seconds, points) => ride(app, from, speed, seconds, points),
  };
}
