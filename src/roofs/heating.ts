import type { Weather } from '../weather/weather.ts';

const ramp = (from: number, to: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Bei klarem Himmel kühlt die Nacht aus: morgens wird dann am meisten geheizt. Uhrzeiten in Stunden. */
const MORNING = { from: 4.2, full: 5.2, fading: 7.5, to: 9.5 };
/** So viel bringt der Morgen im Vergleich zu Schnee, der den ganzen Tag heizen lässt. */
const MORNING_SHARE = 0.55;

/** Wie viel geheizt wird, 0 bis 1 */
export function heating(hour: number, { cover, rain, snow, white }: Weather): number {
  const morning = ramp(MORNING.from, MORNING.full, hour) * (1 - ramp(MORNING.fading, MORNING.to, hour));
  const night = 1 - ramp(5, 6.5, hour) + ramp(21.5, 23.5, hour);
  const mild = 1 - 0.55 * cover;
  const dry = 1 - 0.6 * rain;
  return Math.max(morning * mild * dry * MORNING_SHARE, Math.max(snow, white) * (1 - 0.45 * night));
}

/** Wasser, das noch auf den Dächern steht und in die Rinnen läuft. Es läuft länger nach, als die Straße nass ist. */
export class RoofWater {
  /** 0 bis 1 */
  amount = 0;
  /** Sekunden vom letzten Regen bis zum letzten Tropfen */
  static readonly LASTS = 260;

  update(dt: number, { wet, white, snow }: Weather): void {
    // Schmilzt der Schnee, tropft es ebenso.
    const fed = Math.max(wet, snow < 0.2 ? 0.8 * Math.min(1, white * 3) : 0);
    this.amount = Math.max(fed, this.amount - dt / RoofWater.LASTS);
  }

  /** Mittlere Zeit zwischen zwei Tropfen an derselben Stelle in s, unendlich bei trockenem Dach */
  get pause(): number {
    return this.amount < 0.02 ? Infinity : 0.55 / this.amount ** 1.5;
  }
}
