import type { App, System } from '../core/app.ts';
import type { Daylight } from '../sky/daylight.ts';
import { sight } from '../sky/sight.ts';
import { NightSky } from '../sky/night-sky.ts';
import { skyTurn } from '../sky/clock.ts';
import { LampSystem } from './lamps.ts';

/** Alles, was nur bei Nacht zu sehen ist, und die Uhr, der es folgt. */
export class Night implements System {
  readonly lamps: LampSystem;
  readonly sky: NightSky;
  /** Tage seit der ersten Mitternacht, setzt der Tageslauf */
  days = 0;
  private readonly daylight: Daylight;

  static async create(app: App, daylight: Daylight): Promise<Night> {
    return new Night(daylight, await LampSystem.create(app), await NightSky.create(app, daylight));
  }

  private constructor(daylight: Daylight, lamps: LampSystem, sky: NightSky) {
    this.daylight = daylight;
    this.lamps = lamps;
    this.sky = sky;
    const { shadows, on } = lamps.field;
    daylight.extra = {
      view: shadows.view,
      plan: (camera) => shadows.plan(camera, on.value > 0),
      draw: (app) => shadows.draw(app.renderer, app.scene, app.camera),
    };
  }

  warmUp(): void {
    this.lamps.warmUp();
  }

  update(dt: number): void {
    const { mood } = this.daylight;
    this.sky.siderealTurn = skyTurn(this.days);
    this.sky.update();
    // Ferne Lichthöfe verlöschen, bevor die Sichtweite sie abschneidet.
    this.lamps.haze.half = Math.min(mood.haze.half, sight.far.value / 5);
    this.lamps.haze.glow = Math.min(1, Math.max(0, (900 - mood.haze.half) / 850)) ** 2;
    this.lamps.update(dt);
  }

  dispose(): void {
    this.lamps.dispose();
    this.sky.dispose();
  }
}
