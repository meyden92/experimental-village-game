import { EYES, LOOK_CHOICES, LOOK_RANGES, PRESETS, randomLook, type CatLook, type LookStore } from '../cat/look.ts';

/** Farbtupfer neben den Namen */
const SWATCHES: Record<string, string> = {
  red: '#c98a50', cream: '#e3c7a0', black: '#231e1c', grey: '#747880', brown: '#6d5238', cinnamon: '#a8713f', silver: 'linear-gradient(135deg, #d9d7d2, #77777a)', white: '#efebe3',
  amber: '#c8992f', copper: '#c46a24', green: '#7f9f45', blue: '#5b9bd0',
};
type Range = keyof typeof LOOK_RANGES;
type Choice = keyof typeof LOOK_CHOICES;

/** Schulterhöhe der gebauten Katze in cm */
const SHOULDER = 25;

/** So steht der Wert neben dem Regler. */
export function lookText(name: Range, value: number): string {
  if (name === 'size') return `${Math.round((SHOULDER * value) / 100)} cm`;
  if (name === 'fur') return value < 90 ? 'anliegend' : value <= 130 ? 'kurz' : value <= 190 ? 'halblang' : 'lang';
  return `${value} %`;
}

const same = (a: CatLook, b: CatLook) => (Object.keys(a) as (keyof CatLook)[]).every((key) => a[key] === b[key]);

/** Seite „Katze gestalten“ im Menü. Jede Änderung ist sofort an der Katze zu sehen. */
export class CatEditor {
  private readonly page: HTMLElement;
  private readonly store: LookStore;

  constructor(page: HTMLElement, store: LookStore) {
    this.page = page;
    this.store = store;
    this.build();
    store.watch((look) => this.show(look));
  }

  surprise(): void {
    this.store.set(randomLook());
  }

  /** Nächste oder vorige Möglichkeit einer Auswahl, für Pfeiltasten und Gamepad */
  step(group: HTMLElement, by: number): boolean {
    const name = group.dataset.look as Choice;
    const keys = Object.keys(LOOK_CHOICES[name]);
    const at = keys.indexOf(this.store.look[name]);
    this.store.set({ [name]: keys[(at + by + keys.length) % keys.length] });
    return true;
  }

  private build(): void {
    const presets = this.page.querySelector('.presets')!;
    for (const { name, look } of PRESETS) {
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: name });
      button.addEventListener('click', () => this.store.set(look));
      presets.append(button);
    }
    for (const group of this.page.querySelectorAll<HTMLElement>('.choice')) {
      const name = group.dataset.look as Choice;
      group.tabIndex = 0;
      group.setAttribute('role', 'radiogroup');
      group.setAttribute('aria-labelledby', `look-${name}`);
      const box = document.createElement('div');
      for (const [key, text] of Object.entries(LOOK_CHOICES[name])) {
        const option = Object.assign(document.createElement('span'), { id: `look-${name}-${key}` });
        option.setAttribute('role', 'radio');
        option.dataset.value = key;
        if (name === 'color' || key in EYES) {
          const dot = document.createElement('i');
          dot.style.setProperty('--swatch', SWATCHES[key]!);
          option.append(dot);
        }
        option.append(text);
        option.addEventListener('click', () => this.store.set({ [name]: key }));
        box.append(option);
      }
      group.append(box);
    }
    for (const [name, [min, max, step]] of Object.entries(LOOK_RANGES)) {
      const input = this.input(name as Range);
      Object.assign(input, { min: String(min), max: String(max), step: String(step) });
      input.addEventListener('input', () => this.store.set({ [name]: input.valueAsNumber }));
    }
  }

  private input(name: Range): HTMLInputElement {
    return this.page.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  }

  private show(look: Readonly<CatLook>): void {
    for (const [name, [min, max]] of Object.entries(LOOK_RANGES) as [Range, readonly [number, number, number]][]) {
      const input = this.input(name);
      const value = look[name];
      input.value = String(value);
      input.style.setProperty('--fill', `${((value - min) / (max - min)) * 100}%`);
      const text = lookText(name, value);
      input.setAttribute('aria-valuetext', text);
      input.nextElementSibling!.textContent = text;
    }
    for (const group of this.page.querySelectorAll<HTMLElement>('.choice')) {
      const chosen = look[group.dataset.look as Choice];
      group.setAttribute('aria-activedescendant', `look-${group.dataset.look}-${chosen}`);
      for (const option of group.querySelectorAll<HTMLElement>('[role="radio"]')) option.setAttribute('aria-checked', String(option.dataset.value === chosen));
    }
    this.page.querySelectorAll('.presets button').forEach((button, i) => button.setAttribute('aria-pressed', String(same(PRESETS[i]!.look, look))));
  }
}
