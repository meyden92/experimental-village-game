import type { App } from './app.ts';
import { FrameMeter, type Measurement } from './metrics.ts';

const FIXED_DT = 1 / 60;
const OVERLAY_FRAMES = 60;
/** Bildschirme takten nicht genau: So viel (ms) früher darf ein Bild kommen. */
const EARLY = 4;

/** Normaler Spielbetrieb. `show` bekommt etwa einmal pro Sekunde neue Messwerte. */
export function startLoop(app: App, show?: (m: Measurement) => void): void {
  let last: number | null = null;
  let meter = show ? new FrameMeter(app) : null;
  let frames = 0;
  void app.renderer.setAnimationLoop((now: number) => {
    const { limit } = app.pacing;
    if (last !== null && limit > 0 && now - last < 1000 / limit - EARLY) return;
    const dt = last === null ? 0 : (now - last) / 1000;
    last = now;
    if (!meter) return app.step(dt);
    meter.record(now, () => app.step(dt));
    if (++frames === OVERLAY_FRAMES) {
      void meter.finish().then(show);
      meter = new FrameMeter(app);
      frames = 0;
    }
  });
}

function runFrames(app: App, count: number, frame: (now: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    let done = 0;
    void app.renderer.setAnimationLoop((now: number) => {
      try {
        frame(now);
      } catch (error) {
        void app.renderer.setAnimationLoop(null);
        reject(error);
        return;
      }
      if (++done === count) {
        void app.renderer.setAnimationLoop(null);
        resolve();
      }
    });
  });
}

/** Zeichnet eine feste Zahl Bilder mit festem Zeitschritt und hält dann an. */
export function settle(app: App, frames: number): Promise<void> {
  return runFrames(app, frames, () => app.step(FIXED_DT));
}

/** Misst eine feste Zahl Bilder. */
export async function measure(app: App, frames: number): Promise<Measurement> {
  const meter = new FrameMeter(app);
  await runFrames(app, frames, (now) => meter.record(now, () => app.step(FIXED_DT)));
  return meter.finish();
}
