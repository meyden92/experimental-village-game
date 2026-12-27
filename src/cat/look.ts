/** Aussehen der Katze, wie es der Katzen-Editor einstellt. Kennt weder Bild noch Modell. */

export const COLORS = {
  red: 'Rot', cream: 'Creme', black: 'Schwarz', grey: 'Blaugrau', brown: 'Braun', cinnamon: 'Zimt', silver: 'Silber', white: 'Weiß',
} as const;
export const PATTERNS = {
  mackerel: 'Getigert', classic: 'Gestromt', spotted: 'Getupft', solid: 'Einfarbig', tortie: 'Schildpatt', points: 'Siam',
} as const;
export const EYES = { amber: 'Bernstein', copper: 'Kupfer', green: 'Grün', blue: 'Blau' } as const;

export type CoatColor = keyof typeof COLORS;
export type CoatPattern = keyof typeof PATTERNS;
export type EyeColor = keyof typeof EYES;

export interface CatLook {
  color: CoatColor;
  pattern: CoatPattern;
  /** Anteil weißer Flächen in Prozent, vom Kinn über Pfoten und Bauch bis zum Rücken */
  white: number;
  /** Felllänge in Prozent der roten Katze */
  fur: number;
  /** Größe in Prozent der roten Katze */
  size: number;
  eyes: EyeColor;
}

/** Zulässiger Bereich und Schrittweite der Regler. Außerhalb dieser Größen sind Bewegung und Kollision nicht geprüft. */
export const LOOK_RANGES = {
  white: [0, 100, 5],
  fur: [60, 260, 10],
  size: [80, 125, 5],
} as const satisfies Partial<Record<keyof CatLook, readonly [number, number, number]>>;
export const LOOK_CHOICES = { color: COLORS, pattern: PATTERNS, eyes: EYES } as const;

/** Die rote Katze, mit der das Spiel beginnt. Ihr Fell ist gemalt und wird nicht gemischt. */
export const RED_CAT: Readonly<CatLook> = { color: 'red', pattern: 'mackerel', white: 25, fur: 100, size: 100, eyes: 'amber' };

export const PRESETS: readonly { name: string; look: Readonly<CatLook> }[] = [
  { name: 'Roter Tiger', look: RED_CAT },
  { name: 'Schwarze Katze', look: { color: 'black', pattern: 'solid', white: 0, fur: 90, size: 95, eyes: 'copper' } },
  { name: 'Schwarz mit weißen Pfoten', look: { color: 'black', pattern: 'solid', white: 40, fur: 100, size: 100, eyes: 'green' } },
  { name: 'Glückskatze', look: { color: 'black', pattern: 'tortie', white: 55, fur: 110, size: 95, eyes: 'amber' } },
  { name: 'Grauer Tiger', look: { color: 'brown', pattern: 'mackerel', white: 10, fur: 110, size: 105, eyes: 'green' } },
  { name: 'Siamkatze', look: { color: 'black', pattern: 'points', white: 0, fur: 70, size: 95, eyes: 'blue' } },
  { name: 'Kartäuser', look: { color: 'grey', pattern: 'solid', white: 0, fur: 120, size: 110, eyes: 'copper' } },
  { name: 'Bengale', look: { color: 'cinnamon', pattern: 'spotted', white: 0, fur: 70, size: 105, eyes: 'green' } },
  { name: 'Waldkatze', look: { color: 'silver', pattern: 'classic', white: 35, fur: 240, size: 120, eyes: 'green' } },
];

export const isRedCoat = (look: CatLook): boolean => look.color === RED_CAT.color && look.pattern === RED_CAT.pattern && look.white === RED_CAT.white;

/** Zufällige Katze. Die Größen am Rand sind selten, wie im echten Leben. */
export function randomLook(random: () => number = Math.random): CatLook {
  const any = <T extends string>(from: Record<T, string>) => {
    const keys = Object.keys(from) as T[];
    return keys[Math.floor(random() * keys.length)]!;
  };
  const between = ([min, max, step]: readonly [number, number, number], t: number) => min + Math.round(((max - min) * t) / step) * step;
  return {
    color: any(COLORS),
    pattern: any(PATTERNS),
    white: random() < 0.4 ? 0 : between(LOOK_RANGES.white, random() * 0.8),
    fur: between(LOOK_RANGES.fur, random() ** 1.6),
    size: between(LOOK_RANGES.size, (random() + random()) / 2),
    eyes: any(EYES),
  };
}

const KEY = 'karlshuld.katze';

/** Übernimmt nur Werte, die es gibt und die im erlaubten Bereich liegen. */
export function parseLook(text: string | null): CatLook {
  const look: CatLook = { ...RED_CAT };
  let saved: unknown;
  try {
    saved = JSON.parse(text ?? '{}');
  } catch {
    return look;
  }
  if (typeof saved !== 'object' || saved === null) return look;
  const values = saved as Record<string, unknown>;
  for (const [key, [min, max]] of Object.entries(LOOK_RANGES)) {
    const value = values[key];
    if (typeof value === 'number' && Number.isFinite(value)) look[key as keyof typeof LOOK_RANGES] = Math.min(max, Math.max(min, value));
  }
  for (const [key, options] of Object.entries(LOOK_CHOICES)) {
    const value = values[key];
    if (typeof value === 'string' && Object.hasOwn(options, value)) Object.assign(look, { [key]: value });
  }
  return look;
}

type Listener = (look: Readonly<CatLook>) => void;

/** Das Aussehen bleibt im Browser gespeichert. */
export class LookStore {
  private current: CatLook;
  private readonly listeners = new Set<Listener>();

  constructor() {
    this.current = parseLook(storage()?.getItem(KEY) ?? null);
  }

  get look(): Readonly<CatLook> {
    return this.current;
  }

  set(change: Partial<CatLook>): void {
    this.current = { ...this.current, ...change };
    try {
      storage()?.setItem(KEY, JSON.stringify(this.current));
    } catch {
      // Speicher voll oder gesperrt: Die Katze sieht dann nur für diesen Besuch so aus.
    }
    for (const listener of this.listeners) listener(this.current);
  }

  /** Meldet den jetzigen Stand sofort und danach jede Änderung. */
  watch(listener: Listener): void {
    this.listeners.add(listener);
    listener(this.current);
  }
}

/** Manche Browser werfen schon beim Zugriff, wenn Cookies gesperrt sind. */
function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
