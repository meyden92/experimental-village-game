import type { Footing } from '../world/terrain.ts';

/** Was eine Pfote hinterlässt */
export type Kind = 'snow' | 'wet';

/** Boden unter einer Pfote, wie ihn die Spuren brauchen */
export interface Spot {
  footing: Footing;
  /** Neigung: Höhe der Flächennormale, 1 ist eben */
  up: number;
  /** 0 trocken bis 1 mitten in einer Pfütze oder im Wasser */
  water: number;
  /** 0 bis 1: Schneedecke an dieser Stelle, unter Dächern liegt keine */
  snow: number;
  /** 0 bis 1: nass vom Regen */
  damp: number;
}

/** Wie gut man Nässe auf einem Belag sieht. Wiese und Erde schlucken sie. */
const SHOWS: Record<Footing, number> = { asphalt: 1, stone: 1, wood: 1, tile: 1, metal: 0.6, gravel: 0.45, soil: 0, grass: 0, water: 0 };
const WET = {
  /** So viel Wasser bleibt nach einem Schritt an der Pfote. Etwa zwölf Abdrücke je Pfote sind zu sehen. */
  keeps: 0.82,
  /** Grasbüschel streifen die Pfoten schneller trocken. */
  wiped: 0.6,
  /** Trocknen in der Luft, Zeitkonstante in s */
  dries: 40,
  /** Schnee und nasser Belag nässen weniger als eine Pfütze. */
  snow: 0.75,
  damp: 0.8,
  least: 0.07,
};
/** Ab dieser Schneedecke gibt eine Pfote nach, und so steil darf es höchstens sein. */
const SNOW = { from: 0.45, full: 0.9, up: 0.8 };

const ramp = (from: number, to: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Wie nass jede Pfote ist und was sie deshalb hinterlässt. Reine Rechnung ohne Szene. */
export class Tread {
  readonly wet: [number, number, number, number] = [0, 0, 0, 0];

  dry(dt: number): void {
    for (let i = 0; i < 4; i++) this.wet[i]! *= Math.exp(-dt / WET.dries);
  }

  /** Aus dem Wasser gestiegen: alle vier triefen. */
  soak(): void {
    this.wet.fill(1);
  }

  /** Eine Pfote hat hier gestanden. Nennt ihren Abdruck und wie kräftig er ist, sonst null. */
  step(paw: number, spot: Spot): { kind: Kind; strength: number } | null {
    if (spot.water > 0.35 || spot.footing === 'water') {
      this.wet[paw] = 1;
      return null;
    }
    const snow = spot.up < SNOW.up ? 0 : ramp(SNOW.from, SNOW.full, spot.snow);
    if (snow > 0.02) {
      this.wet[paw] = Math.max(this.wet[paw]!, WET.snow * snow);
      return { kind: 'snow', strength: snow };
    }
    const strength = this.wet[paw]! * SHOWS[spot.footing];
    this.wet[paw]! *= SHOWS[spot.footing] > 0 ? WET.keeps : WET.wiped;
    this.wet[paw] = Math.max(this.wet[paw]!, WET.damp * ramp(0.35, 0.8, spot.damp));
    return strength > WET.least ? { kind: 'wet', strength } : null;
  }
}
