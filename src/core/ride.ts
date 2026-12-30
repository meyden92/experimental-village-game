import route from '../../data/route.json' with { type: 'json' };
import type { App } from './app.ts';
import { warmUp } from './warm-up.ts';
import { LoadTrace, type LoadEvents } from './load-trace.ts';
import { FrameMeter, type Measurement } from './metrics.ts';

/** Kamerafahrt auf Augenhöhe der Katze über data/route.json oder eine eigene Strecke, zum Messen des Nachladens. */
const EYE = 0.55;
const LOOK_AHEAD = 12;
/** So viel länger als üblich darf ein Bild dauern, bevor es als Ruckler zählt. */
const HITCH = 1.6;

export interface RideResult extends Measurement {
  meters: number;
  hitches: number;
  /** Höchstwerte während der Fahrt */
  peakDrawCalls: number;
  peakTriangles: number;
  /** Die längsten Bilder: Sekunde, Dauer, davon Hauptthread, und was dabei nachgeladen wurde */
  worst: RideFrame[];
  /** Was die ganze Fahrt an Shadern und Daten brauchte */
  pipelines: string[];
  uploadedMB: number;
  /** So lange dauerte das Übersetzen aller Shader vor der Fahrt. */
  warmUpMs: number;
}

interface RideFrame extends LoadEvents {
  second: number;
  frameMs: number;
  cpuMs: number;
}

type Point = [number, number];

/** Stelle auf der Strecke nach `meters`, am Ende bleibt sie stehen. */
export function along(points: readonly Point[], meters: number): Point {
  let rest = meters;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1]!;
    const [bx, bz] = points[i]!;
    const length = Math.hypot(bx - ax, bz - az);
    if (rest < length) return [ax + ((bx - ax) * rest) / length, az + ((bz - az) * rest) / length];
    rest -= length;
  }
  return points.at(-1)!;
}

export async function ride(app: App, from: number, speed: number, seconds: number, points: readonly Point[] = route as Point[]): Promise<RideResult> {
  const { camera, renderer } = app;
  const place = (meters: number) => {
    const [x, z] = along(points, meters);
    const [tx, tz] = along(points, meters + LOOK_AHEAD);
    camera.position.set(x, app.ground.heightAt(x, z) + EYE, z);
    camera.lookAt(tx, app.ground.heightAt(tx, tz) + EYE, tz);
  };
  await app.prepare(...along(points, from), 1000);
  camera.fov = 60;
  camera.updateProjectionMatrix();

  place(from);
  const loading = performance.now();
  await warmUp(app);
  const warmUpMs = performance.now() - loading;

  const meter = new FrameMeter(app);
  const trace = new LoadTrace(app);
  const frames: (RideFrame & { at: number })[] = [];
  let [peakDrawCalls, peakTriangles] = [0, 0];
  let start = -1;
  let last = 0;
  let warmup = 30;
  await new Promise<void>((resolve, reject) => {
    void renderer.setAnimationLoop((now: number) => {
      try {
        if (warmup-- > 0) {
          place(from);
          app.step(1 / 60);
          return;
        }
        if (start < 0) {
          start = last = now;
          trace.take();
        }
        const second = (now - start) / 1000;
        place(from + second * speed);
        const began = performance.now();
        meter.record(now, () => app.step((now - last) / 1000));
        const cpuMs = performance.now() - began;
        // Der Abstand gehört zum Bild davor.
        if (frames.length > 0) frames.at(-1)!.frameMs = now - last;
        frames.push({ second, frameMs: 0, cpuMs, at: began, ...trace.take() });
        last = now;
        peakDrawCalls = Math.max(peakDrawCalls, renderer.info.render.drawCalls);
        peakTriangles = Math.max(peakTriangles, renderer.info.render.triangles);
        if (second >= seconds) {
          void renderer.setAnimationLoop(null);
          resolve();
        }
      } catch (error) {
        void renderer.setAnimationLoop(null);
        reject(error);
      }
    });
  });
  const result = await meter.finish();
  frames.forEach((frame, i) => (frame.longTasksMs = trace.longTask(frame.at, frames[i + 1]?.at ?? Infinity)));
  trace.dispose();
  const limit = result.frameMs.median * HITCH;
  const round = (v: number) => Math.round(v * 10) / 10;
  return {
    ...result,
    meters: Math.round(speed * seconds),
    hitches: frames.filter((f) => f.frameMs > limit).length,
    peakDrawCalls,
    peakTriangles,
    worst: frames
      .toSorted((a, b) => b.frameMs - a.frameMs)
      .slice(0, 8)
      .map(({ at: _, pipelines, background, ...times }) => ({
        pipelines, background, ...(Object.fromEntries(Object.entries(times).map(([key, v]) => [key, round(v)])) as typeof times),
      })),
    warmUpMs: round(warmUpMs),
    pipelines: frames.flatMap((f) => f.pipelines),
    uploadedMB: round(frames.reduce((sum, f) => sum + f.geometryMB + f.textureMB, 0)),
  };
}
