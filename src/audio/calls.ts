/** Was die Katze gerade sagen will. Welche Aufnahmen dazu passen, steht in `CALLS`. */
export type Mood = 'call' | 'greet' | 'prey' | 'sleepy' | 'unhappy';

export interface Situation {
  swimming: boolean;
  /** 0 bis 1 */
  rain: number;
  lying: boolean;
  /** Schaut einer Maus oder einem Vogel nach */
  watching: boolean;
  /** m/s, auf die gebaute Größe umgerechnet */
  speed: number;
}

/** Wie das Maul zu einem Laut aussieht */
export interface Mouthing {
  seconds: number;
  /** 0 bis 1: so weit geht es auf */
  open: number;
  /** Zittern des Kiefers in Hz, beim Schnattern */
  flutter: number;
}

interface Call {
  /** Klänge aus den Listen der Aufnahmen */
  sounds: readonly string[];
  gain: number;
}

export const CALLS: Readonly<Record<Mood, Call>> = {
  call: { sounds: ['miauen', 'miauen-kurz'], gain: 0.9 },
  greet: { sounds: ['gurren', 'miauen-kurz'], gain: 0.8 },
  prey: { sounds: ['schnattern'], gain: 0.6 },
  sleepy: { sounds: ['miauen-leise'], gain: 0.45 },
  unhappy: { sounds: ['klagen'], gain: 0.9 },
};

/** So sieht das Maul dabei aus; alles andere ist ein Miauen mit weit offenem Maul. */
const MOUTHS: Readonly<Record<string, Omit<Mouthing, 'seconds'>>> = {
  gurren: { open: 0.35, flutter: 0 },
  schnattern: { open: 0.45, flutter: 6.5 },
  'miauen-leise': { open: 0.6, flutter: 0 },
};
const WIDE = { open: 1, flutter: 0 };

/** Ab diesem Regen schimpft sie. */
const WET = 0.3;
/** Langsamer bleibt sie fast stehen (m/s). */
const STROLL = 0.5;

export function moodOf({ swimming, rain, lying, watching, speed }: Situation): Mood {
  if (swimming) return 'unhappy';
  if (lying) return 'sleepy';
  if (watching && speed < STROLL) return 'prey';
  if (rain > WET) return 'unhappy';
  return speed < STROLL ? 'call' : 'greet';
}

export function mouthFor(sound: string, seconds: number): Mouthing {
  return { ...(MOUTHS[sound] ?? WIDE), seconds };
}

/** Kleine Katzen klingen höher, große tiefer. */
export const pitchFor = (size: number): number => size ** -0.5;

/** Zieht erst alles einmal, dann wird neu gemischt, nie zweimal dasselbe hintereinander. */
export class Deck<T> {
  private readonly cards: readonly T[];
  private readonly random: () => number;
  private pile: T[] = [];
  private last: T | undefined;

  constructor(cards: readonly T[], random: () => number = Math.random) {
    this.cards = cards;
    this.random = random;
  }

  draw(): T | undefined {
    if (this.pile.length === 0) {
      this.pile = [...this.cards];
      for (let i = this.pile.length - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        [this.pile[i], this.pile[j]] = [this.pile[j]!, this.pile[i]!];
      }
      if (this.pile.length > 1 && this.pile.at(-1) === this.last) this.pile.unshift(this.pile.pop()!);
    }
    return (this.last = this.pile.pop());
  }
}
