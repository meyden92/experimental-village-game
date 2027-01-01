import { DOOR, type HuntSystem } from '../hunt/index.ts';
import type { HuntEvent, Lesson } from '../hunt/hunt.ts';
import type { MarkKind } from '../territory/gesture.ts';
import type { TerritorySystem } from '../territory/index.ts';
import type { Cosy } from '../rest/places.ts';
import type { RestSystem } from '../rest/index.ts';
import type { Block } from './blocks.ts';

/** `{…}` und `[…]` werden zu Tasten, siehe controls.ts */
const LESSONS: Record<Lesson, [keys: string, pad: string]> = {
  sneak: ['Es raschelt: Eine Maus. Mit [C] anschleichen', 'Es raschelt: Eine Maus. Mit {b} anschleichen'],
  wait: ['Die Maus lauscht. Still halten, bis sie weiterfrisst', 'Die Maus lauscht. Still halten, bis sie weiterfrisst'],
  pounce: ['Jetzt: [Leertaste]', 'Jetzt: {a}'],
  carry: ['Gefangen. Friss sie mit [E] oder bring sie vor die Haustür', 'Gefangen. Friss sie mit {x} oder bring sie vor die Haustür'],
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

const MARKING: Record<MarkKind, [keys: string, pad: string]> = {
  rub: ['[E] Reiben und das Revier markieren', '{x} Reiben und das Revier markieren'],
  scratch: ['[E] Kratzen und das Revier markieren', '{x} Kratzen und das Revier markieren'],
};
/** Nach so vielen Marken kennt man es. */
const MARKS_LEARNING = 5;

export function markText(kind: MarkKind | null, count: number, pad: boolean): string | null {
  return kind && count < MARKS_LEARNING ? MARKING[kind][pad ? 1 : 0] : null;
}

/** Nachricht nach einer neuen Marke, `block` nur beim ersten Mal dort */
export function markNews(count: number, block: Block | null): string | null {
  if (count === 1) return 'Das riecht jetzt nach dir. Die Karte zeigt dein Revier';
  return block && `Dein Revier reicht jetzt bis: ${block.name}`;
}

const COSY: Record<Cosy, [offer: string, found: string]> = {
  sun: ['Hier scheint die Sonne hin', 'in der Sonne'],
  high: ['Von hier hat man alles im Blick', 'mit Aussicht'],
  roof: ['Hier ist es geschützt', 'unter Dach'],
};
/** Nach so vielen Lieblingsplätzen kennt man es. */
const REST_LEARNING = 3;

export function restText(cosy: Cosy | null, count: number, pad: boolean): string | null {
  return cosy && count < REST_LEARNING ? `${COSY[cosy][0]}. ${pad ? 'Steuerkreuz links' : '[R]'} Hinlegen` : null;
}

export const restNews = (cosy: Cosy, count: number): string =>
  count === 1 ? `Dein erster Lieblingsplatz: ${COSY[cosy][1]}. Die Karte merkt ihn sich` : `Neuer Lieblingsplatz ${COSY[cosy][1]}, der ${count}.`;

/** Hinweise zu Jagd und Revier im Spielbild */
export class HuntHints {
  private text: string | null = null;
  private since = Infinity;

  /** Neuer Text, oder undefined, wenn alles bleibt */
  next(dt: number, hunt: HuntSystem | null, territory: TerritorySystem | null, rest: RestSystem | null, pad: boolean): string | null | undefined {
    this.since += dt;
    // Wer liegt, will nichts wissen.
    const text = rest?.pose ? null : (hunt && lessonText(hunt.hunt.lesson(hunt.cat()), hunt.hunt.score.brought, pad)) ?? markText(territory?.spot?.kind ?? null, territory?.marks.list.length ?? 0, pad)
      ?? restText(rest?.offer ?? null, rest?.places.list.length ?? 0, pad);
    if (text === this.text || this.since < HOLD) return undefined;
    this.since = 0;
    return (this.text = text);
  }

  /** Beim Tragen zeigt der Pfeil nach Hause. */
  way(hunt: HuntSystem | null): { x: number; z: number; label: string } | null {
    return hunt?.carrying && !hunt.hunt.atDoor(hunt.cat()) ? { ...DOOR, label: 'Haustür' } : null;
  }
}
