import type { Topic } from './topics.ts';
import { TOPICS } from './topics.ts';

/** Ruhe nach dem letzten Wort (s), je wichtiger der Anlass, desto kürzer. Der Index ist `rank`. */
const REST = [16, 9, 5, 1.5];
/** Passiert nichts, denkt er nach so langer Stille laut nach (s). */
const MUSE = { from: 35, to: 75 };

/** Wie oft jeder Satz schon fiel */
export type Heard = Record<string, number>;

/** Entscheidet, wann der Erzähler welchen Satz sagt. Kennt weder Bild noch Ton. */
export class Director {
  readonly heard: Heard;
  private readonly lines: Readonly<Record<Topic, readonly string[]>>;
  private readonly random: () => number;
  /** Sekunden seit dem letzten Wort */
  private silence = 0;
  private clock = 0;
  private muse = 0;
  /** Anlässe, die noch zu einem Kommentar werden können, und bis wann */
  private readonly pending = new Map<Topic, number>();
  private readonly said = new Map<Topic, number>();

  constructor(lines: Readonly<Record<Topic, readonly string[]>>, heard: Heard = {}, random = Math.random) {
    this.lines = lines;
    this.heard = heard;
    this.random = random;
    this.rest();
  }

  /** Etwas ist passiert, oder es gilt gerade. */
  notice(topic: Topic): void {
    const last = this.said.get(topic);
    if (last !== undefined && this.clock - last < TOPICS[topic].pause) return;
    this.pending.set(topic, this.clock + TOPICS[topic].wait);
  }

  /** Der nächste Satz, null: Er schweigt. `free`: Gerade spricht niemand. */
  next(dt: number, free: boolean): string | null {
    this.clock += dt;
    this.silence = free ? this.silence + dt : 0;
    let best: Topic | null = null;
    for (const [topic, until] of this.pending) {
      if (this.clock > until) this.pending.delete(topic);
      else if (!best || TOPICS[topic].rank > TOPICS[best].rank) best = topic;
    }
    if (!free) return null;
    if (!best && this.silence > this.muse) best = 'gedanken';
    return best && this.silence >= REST[TOPICS[best].rank]! ? this.say(best) : null;
  }

  private say(topic: Topic): string {
    this.pending.delete(topic);
    this.said.set(topic, this.clock);
    this.rest();
    const lines = this.lines[topic];
    const count = (i: number) => this.heard[`${topic}-${i + 1}`] ?? 0;
    // Erst wenn alle Sätze gleich oft fielen, kommt einer wieder.
    const least = Math.min(...lines.map((_, i) => count(i)));
    const fresh = lines.flatMap((_, i) => (count(i) === least ? i : []));
    const pick = fresh[Math.floor(this.random() * fresh.length)]!;
    this.heard[`${topic}-${pick + 1}`] = least + 1;
    return lines[pick]!;
  }

  private rest(): void {
    this.silence = 0;
    this.muse = MUSE.from + this.random() * (MUSE.to - MUSE.from);
  }
}
