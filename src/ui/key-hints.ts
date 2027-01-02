import type { Pad } from '../cat/gamepad.ts';
import { keycaps } from './controls.ts';
import { storage } from './settings.ts';

export type Tip = 'walk' | 'run' | 'jump' | 'spring' | 'eyes' | 'map' | 'travel' | 'flight' | 'weather' | 'hour' | 'menu';
type Row = [tip: Tip, key: string, text: string];

/** Was ein neuer Spieler wissen muss, das Wichtigste zuerst. Alles andere steht unter „Steuerung“. */
const KEYS: Row[] = [
  ['walk', '[W] [A] [S] [D]', 'Laufen, mit der Maus umsehen'],
  ['run', '[Umschalt]', 'Rennen, kostet Ausdauer'],
  ['jump', '[Leertaste]', 'Springen und klettern'],
  ['spring', '[Leertaste] halten', 'Zielen und hoch oder weit springen'],
  ['eyes', '[P]', 'Mit den Augen der Katze sehen'],
  ['map', '[M]', 'Karte öffnen, dort ein Ziel anklicken'],
  ['travel', '[T]', 'Zum Ziel teleportieren'],
  ['flight', '[L]', 'Rundflug über das Dorf'],
  ['weather', '[V]', 'Wetter ändern'],
  ['hour', '[N]', 'Eine Stunde weiter'],
  ['menu', '[Esc]', 'Menü und alle Tasten'],
];
const PAD_KEYS: Row[] = [
  ['walk', 'Sticks', 'Laufen und umsehen'],
  ['run', '{rt}', 'Rennen, kostet Ausdauer'],
  ['jump', '{a}', 'Springen und klettern'],
  ['spring', '{a} halten', 'Zielen und hoch oder weit springen'],
  ['eyes', 'rechten Stick drücken', 'Mit den Augen der Katze sehen'],
  ['map', '{view}', 'Karte öffnen, dort ein Ziel wählen'],
  ['travel', '{y}', 'Zum Ziel teleportieren'],
  ['menu', '{menu}', 'Menü, auch für Rundflug, Wetter und Uhrzeit'],
];
/** So lange bleibt eine erledigte Zeile abgehakt stehen (s). */
const TICKED = 1.6;
const KEY = 'karlshuld.hinweise';

/** Zeilen, die noch zu zeigen sind. `sky` ist false, wenn eine feste Stimmung gilt. */
export function openRows(done: ReadonlySet<string>, pad: boolean, sky: boolean): Row[] {
  return (pad ? PAD_KEYS : KEYS).filter(([tip]) => !done.has(tip) && (sky || (tip !== 'weather' && tip !== 'hour')));
}

/** Die wichtigsten Tasten am Bildrand. Was der Spieler ausprobiert hat, wird abgehakt und verschwindet. */
export class KeyHints {
  private readonly box: HTMLElement;
  private readonly pad: Pad;
  private readonly sky: boolean;
  private done: Set<string>;
  /** Frisch abgehakt, mit der restlichen Zeit im Bild */
  private readonly ticked = new Map<string, number>();
  private drawn = '';

  constructor(box: HTMLElement, pad: Pad, sky: boolean) {
    this.box = box;
    this.pad = pad;
    this.sky = sky;
    this.done = load();
  }

  tried(tip: Tip): boolean {
    return this.done.has(tip);
  }

  /** Der Spieler hat es ausprobiert. */
  tick(tip: Tip): void {
    if (this.done.has(tip)) return;
    this.done.add(tip);
    this.ticked.set(tip, TICKED);
    this.save();
  }

  /** Alle Zeilen wieder zeigen */
  restart(): void {
    this.done.clear();
    this.ticked.clear();
    this.save();
  }

  /** Einmal pro Bild, solange gespielt wird. Liefert false, sobald alles ausprobiert ist. */
  update(dt: number, padInUse: boolean): boolean {
    for (const [tip, left] of this.ticked) {
      if (left > dt) this.ticked.set(tip, left - dt);
      else this.ticked.delete(tip);
    }
    const hidden = new Set([...this.done].filter((tip) => !this.ticked.has(tip)));
    const rows = openRows(hidden, padInUse, this.sky);
    const state = `${padInUse}${this.pad.id}|${rows.map(([tip]) => tip + this.ticked.has(tip))}`;
    if (state !== this.drawn) {
      this.drawn = state;
      this.draw(rows, padInUse);
    }
    return rows.length > 0;
  }

  private draw(rows: Row[], padInUse: boolean): void {
    const list = document.createElement('dl');
    for (const [tip, key, text] of rows) {
      const row = document.createElement('div');
      row.classList.toggle('done', this.ticked.has(tip));
      const [term, detail] = [document.createElement('dt'), document.createElement('dd')];
      term.append(keycaps(key, this.pad));
      detail.textContent = text;
      row.append(term, detail);
      list.append(row);
    }
    const off = document.createElement('p');
    off.append(keycaps(padInUse ? 'Ausblenden: im Menü unter Einstellungen' : '[H] Hinweise ausblenden', this.pad));
    this.box.replaceChildren(list, off);
  }

  private save(): void {
    try {
      storage()?.setItem(KEY, JSON.stringify([...this.done]));
    } catch {
      // Gilt dann nur für diesen Besuch.
    }
  }
}

function load(): Set<string> {
  try {
    const saved: unknown = JSON.parse(storage()?.getItem(KEY) ?? '[]');
    return new Set(Array.isArray(saved) ? saved.filter((tip) => typeof tip === 'string') : []);
  } catch {
    return new Set();
  }
}
