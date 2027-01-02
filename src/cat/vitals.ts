import type { System } from '../core/app.ts';
import { SPEED } from './motion.ts';
import type { CatPlayer } from './player.ts';

/** Ausdauer und Sättigung der Katze, beide 0 bis 1. Anleitung: docs/spielmechanik.md */
export const VITALS = {
  /** So lange (s) rennt sie mit voller Ausdauer. */
  sprint: 20,
  /** So lange (s) dauert die Erholung von leer auf voll, im Liegen kürzer. */
  recover: 12,
  lying: 2,
  /** Erst nach dieser Pause (s) kommt die Ausdauer zurück. */
  breath: 0.8,
  /** Ganz außer Puste rennt sie erst ab diesem Stand wieder. */
  again: 0.25,
  /** So lange (s) reicht ein voller Bauch ohne Rennen. */
  digest: 900,
  /** So viel Sättigung kostet eine volle Erholung. */
  effort: 0.03,
  /** Darunter erholt sie sich langsamer, bei 0 gar nicht mehr. */
  hungry: 0.3,
  /** Darüber frisst sie keine Maus mehr. */
  full: 0.95,
  /** So viel Ausdauer kostet der größte Satz aus dem Stand. */
  spring: 0.15,
  /** Die Geschichte beginnt mit einem leeren Napf. */
  start: 0.6,
} as const;

/** Wie satt etwas macht, `maus` oder der Name des Modells */
export const FOOD: Readonly<Record<string, number>> = { maus: 0.5, steak: 0.6, wurst: 0.4, kuchen: 0.35, breze: 0.3 };

/** Schneller als Gehen heißt Rennen, mit etwas Spiel für Gefälle. */
const RUNNING = SPEED.walk * 1.15;
const KEY = 'karlshuld.kraft';
/** So oft wird gespeichert (s). */
const SAVE = 5;

export interface Stand {
  stamina: number;
  food: number;
}

export type VitalsEvent = 'tired' | 'hungry' | 'starving';

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Die Regeln, ohne Bild und Katze */
export class Vitals {
  stamina: number;
  food: number;
  /** Außer Puste: Sie rennt erst wieder, wenn sie sich etwas erholt hat. */
  tired: boolean;
  tell: (event: VitalsEvent) => void = () => {};
  private pause = 0;

  constructor({ stamina, food }: Stand = { stamina: 1, food: VITALS.start }) {
    this.stamina = stamina;
    this.food = food;
    this.tired = stamina <= 0;
  }

  get canRun(): boolean {
    return !this.tired;
  }

  get hungry(): boolean {
    return this.food < VITALS.hungry;
  }

  /** Passt noch eine Maus hinein? */
  get appetite(): boolean {
    return this.food < VITALS.full;
  }

  /** Ein großer Satz. `effort` 0 bis 1 */
  leap(effort: number): void {
    this.stamina = clamp(this.stamina - VITALS.spring * effort);
    this.pause = VITALS.breath;
    if (this.stamina > 0 || this.tired) return;
    this.tired = true;
    this.tell('tired');
  }

  eat(what: string): void {
    this.food = clamp(this.food + (FOOD[what] ?? 0.3));
  }

  step(dt: number, running: boolean, lying = false): void {
    const before = this.food;
    this.food = clamp(this.food - dt / VITALS.digest);
    if (running) {
      this.pause = VITALS.breath;
      this.stamina = clamp(this.stamina - dt / VITALS.sprint);
      if (this.stamina === 0 && !this.tired) {
        this.tired = true;
        this.tell('tired');
      }
    } else if ((this.pause -= dt) <= 0 && this.stamina < 1) {
      const vigour = Math.min(1, this.food / VITALS.hungry) * (lying ? VITALS.lying : 1);
      const gain = Math.min(1 - this.stamina, (dt / VITALS.recover) * vigour);
      this.stamina += gain;
      this.food = clamp(this.food - gain * VITALS.effort);
      if (this.stamina >= VITALS.again) this.tired = false;
    }
    if (before >= VITALS.hungry && this.hungry) this.tell('hungry');
    if (before > 0 && this.food === 0) this.tell('starving');
  }
}

/** Übernimmt nur, was brauchbar ist. */
export function parseStand(text: string | null): Stand {
  const fresh: Stand = { stamina: 1, food: VITALS.start };
  try {
    const { stamina, food } = (JSON.parse(text ?? 'null') ?? {}) as Partial<Stand>;
    return Number.isFinite(stamina) && Number.isFinite(food) ? { stamina: clamp(stamina!), food: clamp(food!) } : fresh;
  } catch {
    return fresh;
  }
}

/** Der Browser kann das Speichern verbieten, dann gilt der Stand nur für dieses Spiel. */
const store = {
  load(): Stand {
    try {
      return parseStand(localStorage.getItem(KEY));
    } catch {
      return parseStand(null);
    }
  },
  save({ stamina, food }: Stand): void {
    try {
      localStorage.setItem(KEY, JSON.stringify({ stamina, food }));
    } catch {
      // siehe oben
    }
  },
};

/** Verbindet die Regeln mit der Katze und merkt sich den Stand. */
export class VitalsSystem implements System {
  readonly vitals: Vitals;
  /** Menü offen oder auf Reisen: Dann wird sie weder müde noch hungrig. */
  paused: () => boolean = () => true;
  private readonly player: CatPlayer;
  private wait = SAVE;

  constructor(player: CatPlayer, stand = store.load()) {
    this.player = player;
    this.vitals = player.vitals = new Vitals(stand);
  }

  eat(what: string): void {
    this.vitals.eat(what);
    store.save(this.vitals);
  }

  update(dt: number): void {
    const { player, vitals } = this;
    if (dt <= 0 || player.cameraman || this.paused()) return;
    const { mode, speed } = player.motion;
    vitals.step(dt, mode !== 'climb' && speed > RUNNING, !!player.rester?.pose);
    if ((this.wait -= dt) > 0) return;
    this.wait = SAVE;
    store.save(vitals);
  }

  dispose(): void {
    if (this.player.vitals === this.vitals) this.player.vitals = null;
  }
}
