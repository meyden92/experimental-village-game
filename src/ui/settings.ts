import { quality } from '../core/quality.ts';

/** Einstellungen des Spielers. Sie bleiben im Browser gespeichert. */
export interface Settings {
  /** Lautstärken von 0 bis 100 */
  volume: number;
  ambience: number;
  cat: number;
  /** Bei 0 schweigt der Erzähler, Gedanken zur Geschichte stehen dann nur im Bild. */
  narrator: number;
  /** 100 ist die Vorgabe */
  mouseSpeed: number;
  stickSpeed: number;
  invertTilt: boolean;
  /** Obergrenze für Pixel pro CSS-Pixel, in Prozent */
  sharpness: number;
  /** Echte Minuten für einen Tag im Spiel, 0 hält die Uhr an */
  dayLength: number;
  streetSigns: boolean;
  frameRate: boolean;
  /** Höchstens so viele Bilder je Sekunde, 0 ohne Grenze */
  frameGoal: number;
  /** Wo es eng wird, rechnet das Spiel weniger Bildpunkte, um die Bildrate zu halten. */
  adaptive: boolean;
  /** Weiter weg (m) zeichnet das Spiel nichts, davor schließt sich der Dunst. 0 zeigt alles. */
  sight: number;
  /** Mit den Augen der Katze sehen */
  firstPerson: boolean;
  /** Die wichtigsten Tasten am Bildrand */
  keyHints: boolean;
}

export const DEFAULTS: Readonly<Settings> = {
  volume: 80,
  ambience: 70,
  cat: 80,
  narrator: 80,
  mouseSpeed: 100,
  stickSpeed: 100,
  invertTilt: false,
  sharpness: 200,
  dayLength: 48,
  streetSigns: true,
  frameRate: true,
  // Auf starken Karten gibt der Bildschirm den Takt vor, oft sind das mehr als 60 Bilder.
  frameGoal: quality.name === 'mac' ? 60 : 0,
  adaptive: true,
  sight: 0,
  firstPerson: false,
  keyHints: true,
};

/** Zulässiger Bereich und Schrittweite der Regler */
export const RANGES = {
  volume: [0, 100, 5],
  ambience: [0, 100, 5],
  cat: [0, 100, 5],
  narrator: [0, 100, 5],
  mouseSpeed: [20, 300, 10],
  stickSpeed: [20, 300, 10],
  sharpness: [75, 200, 25],
  dayLength: [0, 180, 6],
} as const satisfies Partial<Record<keyof Settings, readonly [number, number, number]>>;

/** Einstellungen zum An- und Abwählen */
export const SWITCHES = ['invertTilt', 'streetSigns', 'frameRate', 'adaptive', 'firstPerson', 'keyHints'] as const satisfies (keyof Settings)[];
const isSwitch = (key: string): key is (typeof SWITCHES)[number] => (SWITCHES as readonly string[]).includes(key);

/** Einstellungen mit wenigen festen Werten */
export const CHOICES = { frameGoal: [30, 60, 120, 0], sight: [300, 600, 1200, 0] } as const satisfies Partial<Record<keyof Settings, readonly number[]>>;
const isChoice = (key: string): key is keyof typeof CHOICES => key in CHOICES;

const KEY = 'karlshuld.einstellungen';

/** Übernimmt nur Werte, die es gibt und die im erlaubten Bereich liegen. */
export function parseSettings(text: string | null): Settings {
  const settings: Settings = { ...DEFAULTS };
  let saved: unknown;
  try {
    saved = JSON.parse(text ?? '{}');
  } catch {
    return settings;
  }
  if (typeof saved !== 'object' || saved === null) return settings;
  for (const [key, value] of Object.entries(saved)) {
    // Ältere Spielstände merkten sich die damalige Vorgabe von 60 bei jeder Änderung mit, sie war keine Wahl.
    if (key === 'frameGoal' && value === 60 && !('chosenGoal' in saved)) continue;
    if (key in RANGES && typeof value === 'number' && Number.isFinite(value)) {
      const [min, max] = RANGES[key as keyof typeof RANGES];
      settings[key as keyof typeof RANGES] = Math.min(max, Math.max(min, value));
    } else if (isChoice(key)) {
      if ((CHOICES[key] as readonly unknown[]).includes(value)) settings[key] = value as number;
    } else if (isSwitch(key) && typeof value === 'boolean') settings[key] = value;
  }
  return settings;
}

type Listener = (settings: Readonly<Settings>) => void;

export class SettingsStore {
  private current: Settings;
  private readonly listeners = new Set<Listener>();

  constructor() {
    this.current = parseSettings(storage()?.getItem(KEY) ?? null);
  }

  get values(): Readonly<Settings> {
    return this.current;
  }

  set(change: Partial<Settings>): void {
    this.current = { ...this.current, ...change };
    try {
      storage()?.setItem(KEY, JSON.stringify({ ...this.current, chosenGoal: true }));
    } catch {
      // Speicher voll oder gesperrt: Die Einstellung gilt dann nur für diesen Besuch.
    }
    for (const listener of this.listeners) listener(this.current);
  }

  reset(): void {
    this.set(DEFAULTS);
  }

  /** Meldet den jetzigen Stand sofort und danach jede Änderung. */
  watch(listener: Listener): void {
    this.listeners.add(listener);
    listener(this.current);
  }
}

/** Manche Browser werfen schon beim Zugriff, wenn Cookies gesperrt sind. */
export function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
