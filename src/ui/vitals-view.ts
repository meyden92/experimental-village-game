import type { Vitals } from '../cat/vitals.ts';

/** Balken für Ausdauer und Sättigung unten links */
export class VitalsView {
  private readonly box: HTMLElement;
  private readonly vitals: Vitals;
  private drawn = '';

  constructor(box: HTMLElement, vitals: Vitals) {
    this.box = box;
    this.vitals = vitals;
    box.hidden = false;
  }

  update(): void {
    const { stamina, food, tired, hungry } = this.vitals;
    const rows = [
      ['stamina', stamina, tired ? 'Außer Puste' : 'Ausdauer', tired],
      ['food', food, food === 0 ? 'Ausgehungert' : hungry ? 'Hungrig' : 'Satt', hungry],
    ] as const;
    const state = rows.map(([, value, text]) => `${(value * 250).toFixed(0)} ${text}`).join('|');
    if (state === this.drawn) return;
    this.drawn = state;
    for (const [name, value, text, low] of rows) {
      const row = this.box.querySelector<HTMLElement>(`.${name}`)!;
      row.classList.toggle('low', low);
      row.setAttribute('aria-valuenow', String(Math.round(value * 100)));
      row.setAttribute('aria-valuetext', `${text}, ${Math.round(value * 100)} %`);
      row.querySelector('span')!.textContent = text;
      row.querySelector<HTMLElement>('i')!.style.scale = `${value.toFixed(3)} 1`;
    }
  }
}
