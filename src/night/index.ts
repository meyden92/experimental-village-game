import type { App, System } from '../core/app.ts';
import { darkness } from '../sky/day.ts';
import type { Daylight } from '../sky/daylight.ts';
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
  }

  update(dt: number): void {
    const { mood } = this.daylight;
    this.sky.siderealTurn = skyTurn(this.days);
    this.sky.update();
    this.lamps.dark = mood.sky.source ? darkness(mood.sky.source.elevation) : 0;
    this.lamps.haze.half = mood.haze.half;
    this.lamps.haze.glow = Math.min(1, Math.max(0, (900 - mood.haze.half) / 850)) ** 2;
    this.lamps.update(dt);
  }

  dispose(): void {
    this.lamps.dispose();
    this.sky.dispose();
  }
}
