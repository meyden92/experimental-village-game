/** Wetter als Zustand: was gerade fällt und weht, und wie es sich von selbst ändert. */

export interface Weather {
  /** geschlossene Decke und einzelne schwere Wolken, 0 bis 1 */
  cover: number;
  heavy: number;
  fog: number;
  rain: number;
  snow: number;
  /** Windstärke, 1 ist der leichte Westwind der Vorgabe */
  wind: number;
  /** Nässe und Schneedecke am Boden, folgen langsam dem, was fällt */
  wet: number;
  /** Pfützen: Sie füllen sich mit dem Regen und bleiben stehen, wenn der Belag ringsum schon trocken ist. */
  pools: number;
  white: number;
  /** Gewitter in der Nähe, 0 bis 1, und der Blitz dieses Augenblicks */
  storm: number;
  flash: number;
}

export type Sort = 'klar' | 'wolkig' | 'bedeckt' | 'niesel' | 'regen' | 'gewitter' | 'nebel' | 'schnee';
type Target = Pick<Weather, 'cover' | 'heavy' | 'fog' | 'rain' | 'snow' | 'wind' | 'storm'>;

const CLEAR: Target = { cover: 0, heavy: 0, fog: 0, rain: 0, snow: 0, wind: 1, storm: 0 };
export const SORTS: Record<Sort, Target> = {
  klar: CLEAR,
  wolkig: { ...CLEAR, heavy: 0.85, wind: 1.35 },
  bedeckt: { ...CLEAR, cover: 0.9, heavy: 0.8, wind: 1.4 },
  niesel: { ...CLEAR, cover: 0.96, heavy: 0.7, rain: 0.3, wind: 1.1 },
  regen: { ...CLEAR, cover: 1, heavy: 1, rain: 0.8, wind: 1.8 },
  gewitter: { ...CLEAR, cover: 1, heavy: 1, rain: 1, wind: 3, storm: 1 },
  nebel: { ...CLEAR, fog: 1, cover: 0.3, wind: 0.35 },
  schnee: { ...CLEAR, cover: 0.95, heavy: 0.4, snow: 1, wind: 0.8 },
};
export const SORT_NAMES = Object.keys(SORTS) as Sort[];
export const SORT_LABELS: Record<Sort, string> = {
  klar: 'Klar', wolkig: 'Wolkig', bedeckt: 'Bedeckt', niesel: 'Nieselregen', regen: 'Regen', gewitter: 'Gewitter', nebel: 'Nebel', schnee: 'Schnee',
};
export const isSort = (name: string | null): name is Sort => name !== null && Object.hasOwn(SORTS, name);

/** Zeit in Sekunden, in der sich das Wetter etwa umstellt */
const CHANGE = 22;
/** Sekunden, bis der Boden durchnässt oder weiß ist, und bis er wieder trocken oder grün ist */
const SOAK = { wet: 35, dry: 150, /** bis die letzte Pfütze weg ist */ pools: 900, white: 70, melt: 60 };
/**
 * Was auf was folgt. Schnee kommt im Juni nicht von selbst, den gibt es nur auf Wunsch.
 * Nebel braucht die kühlen Stunden, siehe `next`.
 */
const FOLLOWS: Record<Sort, readonly Sort[]> = {
  klar: ['wolkig', 'klar', 'wolkig'],
  wolkig: ['klar', 'bedeckt', 'regen', 'klar', 'gewitter'],
  bedeckt: ['niesel', 'regen', 'wolkig'],
  niesel: ['bedeckt', 'wolkig', 'regen'],
  regen: ['niesel', 'wolkig', 'gewitter'],
  gewitter: ['regen', 'wolkig'],
  nebel: ['klar', 'wolkig'],
  schnee: ['bedeckt', 'klar'],
};
/** So lange bleibt eine Wetterlage in Sekunden. */
const LASTS = { least: 150, most: 360 };
/** Ab diesem Anteil gilt ein Wechsel als fertig, den Rest sieht man nicht mehr. */
const DONE = 0.99;
const FOG_HOURS = [3, 8] as const;

/** Eine Zeile für die Anzeige: „Schnee → Klar 40 %   Boden 80 % weiß“ */
export function weatherText({ sort, from, progress, now: { wet, white } }: Pick<WeatherSystem, 'sort' | 'from' | 'progress' | 'now'>): string {
  const percent = (share: number) => Math.floor(share * 100 + 1e-6);
  const air = progress < 1 ? `${SORT_LABELS[from]} → ${SORT_LABELS[sort]} ${percent(progress)} %` : SORT_LABELS[sort];
  const ground = [...(percent(white) ? [`${percent(white)} % weiß`] : []), ...(percent(wet) ? [`${percent(wet)} % nass`] : [])];
  return ground.length ? `${air}   Boden ${ground.join(', ')}` : air;
}

export const still = (): Weather => ({ ...CLEAR, wet: 0, pools: 0, white: 0, flash: 0 });

/** Eine Wetterlage, die schon länger herrscht */
export const weatherOf = (sort: Sort | null): Weather =>
  sort ? { ...still(), ...SORTS[sort], wet: Math.min(1, SORTS[sort].rain * 1.25), pools: Math.min(1, SORTS[sort].rain * 1.25), white: SORTS[sort].snow } : still();

export class WeatherSystem {
  readonly now: Weather = still();
  sort: Sort = 'klar';
  /** Wetter, aus dem der letzte Wechsel kommt */
  from: Sort = 'klar';
  /** Anteil des Wechsels in der Luft, 1 ist fertig. Der Boden braucht länger, siehe `now.wet` und `now.white`. */
  progress = 1;
  /** Ändert sich das Wetter von selbst? */
  changing = false;
  /** Meldet einen Blitz und wie weit er weg ist (m), für den Donner. */
  onFlash: ((distance: number) => void) | null = null;
  private left = LASTS.least;
  private strike = 0;
  private burst = 0;
  private readonly random: () => number;

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  /** Stellt das Wetter um; `cut` ohne Übergang, auch der Boden ist dann schon nass oder weiß. */
  set(sort: Sort, cut = false): void {
    if (sort !== this.sort) {
      // Vor der Hälfte war vom vorigen Ziel noch wenig zu sehen, dann zählt weiter das Wetter davor.
      if (this.progress >= 0.5 || this.from === sort) this.from = this.sort;
      this.progress = 0;
      this.sort = sort;
    }
    this.left = LASTS.least + this.random() * (LASTS.most - LASTS.least);
    if (!cut) return;
    this.progress = 1;
    Object.assign(this.now, weatherOf(sort));
  }

  update(dt: number, hour: number): void {
    if (this.changing && (this.left -= dt) <= 0) this.set(this.next(hour));
    const { now } = this;
    const target = SORTS[this.sort];
    const share = 1 - Math.exp((-3 * dt) / CHANGE);
    this.progress += (1 - this.progress) * share;
    if (this.progress > DONE) this.progress = 1;
    for (const key of Object.keys(target) as (keyof Target)[]) {
      now[key] += (target[key] - now[key]) * share;
      if (Math.abs(target[key] - now[key]) < 1e-3) now[key] = target[key];
    }
    const soaked = Math.min(1, now.rain * 1.25);
    now.wet = soaked > now.wet ? Math.min(soaked, now.wet + dt / SOAK.wet) : Math.max(soaked, now.wet - dt / SOAK.dry);
    now.pools = Math.max(now.wet, now.pools - dt / SOAK.pools);
    now.white = now.snow > 0.3 ? Math.min(1, now.white + (now.snow * dt) / SOAK.white) : Math.max(0, now.white - dt / SOAK.melt);
    this.thunder(dt);
  }

  private next(hour: number): Sort {
    if (this.sort !== 'nebel' && hour > FOG_HOURS[0] && hour < FOG_HOURS[1] && this.random() < 0.4) return 'nebel';
    const options = FOLLOWS[this.sort];
    return options[Math.floor(this.random() * options.length)]!;
  }

  /** Ein Blitz flackert zwei- bis dreimal kurz hintereinander. */
  private thunder(dt: number): void {
    const { now } = this;
    if (this.burst > 0) {
      this.burst -= dt;
      const t = this.burst;
      now.flash = Math.max(0, (t > 0.22 ? (t - 0.22) / 0.1 : t > 0.12 ? 0 : t / 0.12) * this.strength);
      if (this.burst <= 0) now.flash = 0;
      return;
    }
    now.flash = 0;
    if (now.storm < 0.6 || (this.strike -= dt) > 0) return;
    this.strike = 5 + this.random() * 20;
    const distance = 300 + this.random() * 3500;
    this.strength = 1 / (1 + distance / 900);
    this.burst = 0.32;
    this.onFlash?.(distance);
  }

  private strength = 0;
}
