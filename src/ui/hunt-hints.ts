import { DOOR, type HuntSystem } from '../hunt/index.ts';
import type { HuntEvent, Lesson } from '../hunt/hunt.ts';

/** `{…}` und `[…]` werden zu Tasten, siehe controls.ts */
const LESSONS: Record<Lesson, [keys: string, pad: string]> = {
  sneak: ['Es raschelt: Eine Maus. Mit [C] anschleichen', 'Es raschelt: Eine Maus. Mit {b} anschleichen'],
  wait: ['Die Maus lauscht. Still halten, bis sie weiterfrisst', 'Die Maus lauscht. Still halten, bis sie weiterfrisst'],
  pounce: ['Jetzt: [Leertaste]', 'Jetzt: {a}'],
  carry: ['Gefangen. Bring sie vor die Haustür der 19a', 'Gefangen. Bring sie vor die Haustür der 19a'],
  lay: ['[E] Maus vor die Tür legen', '{x} Maus vor die Tür legen'],
};
/** So viele Mäuse fängt man mit Hinweisen, danach kennt man es. Ablegen an der Tür steht immer da. */
const LEARNING = 2;
/** Ein Hinweis bleibt mindestens so lange stehen (s), sonst flackert der Text. */
const HOLD = 0.7;

/** Text zur Lage, null wenn nichts zu sagen ist */
export function lessonText(lesson: Lesson | null, brought: number, pad: boolean): string | null {
  if (!lesson || (brought >= LEARNING && lesson !== 'lay')) return null;
  return LESSONS[lesson][pad ? 1 : 0];
}

export function newsText(event: HuntEvent, brought: number): string | null {
  if (event !== 'brought') return null;
  return brought === 1 ? 'Die erste Maus liegt vor der Haustür' : `${brought} Mäuse nach Hause gebracht`;
}

/** Hinweise zur Jagd im Spielbild */
export class HuntHints {
  private text: string | null = null;
  private since = Infinity;

  /** Neuer Text, oder undefined, wenn alles bleibt */
  next(dt: number, hunt: HuntSystem, pad: boolean): string | null | undefined {
    this.since += dt;
    const text = lessonText(hunt.hunt.lesson(hunt.cat()), hunt.hunt.score.brought, pad);
    if (text === this.text || this.since < HOLD) return undefined;
    this.since = 0;
    return (this.text = text);
  }

  /** Beim Tragen zeigt der Pfeil nach Hause. */
  way(hunt: HuntSystem | null): { x: number; z: number; label: string } | null {
    return hunt?.carrying && !hunt.hunt.atDoor(hunt.cat()) ? { ...DOOR, label: 'Haustür' } : null;
  }
}
