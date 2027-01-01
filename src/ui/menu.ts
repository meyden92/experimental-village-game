import credits from '../../data/quellen.json' with { type: 'json' };
import { SAMPLES } from '../audio/samples.ts';
import { PAD, type Pad } from '../cat/gamepad.ts';
import { chooseParts, chooseQuality, chosen, chosenParts, chosenQuality, isQualityName, parseParts, quality, type PartName } from '../core/quality.ts';
import { clockText } from '../sky/clock.ts';
import { SORT_LABELS, SORT_NAMES, isSort, type Sort } from '../weather/weather.ts';
import { STATUS, summary } from './blocks.ts';
import { BINDINGS, keycaps } from './controls.ts';
import type { LookStore } from '../cat/look.ts';
import { CatEditor } from './cat-editor.ts';
import type { MapView } from './map-view.ts';
import markup from './menu.html?raw';
import { CHOICES, RANGES, SWITCHES, type Settings, type SettingsStore } from './settings.ts';

export type Page = 'main' | 'tasks' | 'cat' | 'settings' | 'controls' | 'credits' | 'reports' | 'map';

/** Uhr und Wetter, wie das Menü sie zeigt und stellt */
export interface SkyControl {
  /** false: Eine feste Stimmung gilt, es gibt nichts zu stellen. */
  readonly running: boolean;
  readonly hour: number;
  /** null, solange das Wetter von selbst wechselt */
  readonly sort: Sort | null;
  setHour(hour: number): void;
  choose(sort: Sort | null): void;
}

export interface MenuActions {
  onOpen(): void;
  /** Das Spiel geht weiter. */
  onClose(): void;
  /** Ein Knopf wurde gedrückt */
  onClick(): void;
  onHome(): void;
  /** Rundflug über das Dorf */
  onFlight(): void;
  /** Zum gesetzten Ziel teleportieren */
  onTravel(): void;
  onGoal(goal: { x: number; z: number } | null): void;
  /** Neue Meldung anfangen; das Menü schließt sich dabei. */
  onReport(): void;
  /** Geschichte und Sammlung zurücksetzen */
  onRestartStory(): void;
  /** Eine Seite wird gezeigt. */
  onPage(page: Page): void;
  /** Dreht das Bild der Katze um Pixel und holt es heran, neben dem Katzen-Editor. */
  onLook(dx: number, dy: number, zoom: number): void;
}

const FOCUSABLE = 'button, input, a, [tabindex="0"]';
const REPEAT = { first: 0.38, next: 0.11 };
const MAP = { pan: 900, zoom: 2.2, key: 80, keyZoom: 1.35, wheel: 0.0016 };
const HINTS: Record<'pad' | 'keys', Record<'list' | 'map' | 'cat', string>> = {
  pad: {
    list: '{a} Auswählen   {b} Zurück',
    cat: 'links und rechts Ändern   rechter Stick Katze drehen   {b} Fertig',
    map: 'linker Stick Verschieben   {rt} {lt} Größer, kleiner   {a} Ziel setzen   {y} Teleportieren   {b} Zurück',
  },
  keys: {
    list: '[Eingabe] Auswählen   [Esc] Zurück',
    cat: 'Ziehen Katze drehen   Mausrad Größer, kleiner   [Esc] Fertig',
    map: 'Ziehen Verschieben   Mausrad Größer, kleiner   Klick Ziel setzen   [T] Teleportieren   [Esc] Zurück',
  },
};

/** Drehen der Katze mit dem Stick, Pixel je Sekunde */
const TURNTABLE = 900;

type Direction = 'up' | 'down' | 'left' | 'right';

/** Startbild, Pausenmenü und Karte. Alles geht mit Maus, Tastatur und Gamepad. */
export class Menu {
  readonly root = document.createElement('div');
  readonly dialog: HTMLDialogElement;
  private readonly settings: SettingsStore;
  private readonly editor: CatEditor;
  private readonly pad: Pad;
  private readonly actions: MenuActions;
  private readonly sky: SkyControl | null;
  private readonly abort = new AbortController();
  private map: MapView | null = null;
  private mapDirty = true;
  private current: Page = 'main';
  /** Mit M geöffnet: Zurück führt dann ins Spiel und nicht ins Menü. */
  private direct = false;
  private usingPad = false;
  private padId = '';
  private heldDirection: Direction | null = null;
  private repeat = 0;

  constructor(settings: SettingsStore, look: LookStore, pad: Pad, actions: MenuActions, sky: SkyControl | null = null) {
    this.settings = settings;
    this.pad = pad;
    this.actions = actions;
    this.sky = sky;
    this.root.innerHTML = markup;
    document.body.append(this.root);
    this.dialog = this.find<HTMLDialogElement>('dialog');
    this.fillCredits();
    this.editor = new CatEditor(this.find('section[data-page="cat"]'), look);
    this.bindSettings();
    this.bindSky();
    this.bind();
    this.showDevice();
  }

  get open(): boolean {
    return this.dialog.open;
  }

  get page(): Page {
    return this.current;
  }

  /** Zuletzt kam die Eingabe vom Gamepad. */
  get padInUse(): boolean {
    return this.usingPad;
  }

  find<T extends Element>(selector: string): T {
    return this.root.querySelector<T>(selector)!;
  }

  show(page: Page = 'main', direct = false): void {
    this.direct = direct;
    if (!this.dialog.open) {
      this.dialog.showModal();
      this.actions.onOpen();
    }
    this.go(page);
  }

  close(): void {
    // Das Ereignis `close` meldet es weiter, auch wenn der Browser den Dialog selbst schließt.
    this.dialog.close();
  }

  useMap(view: MapView): void {
    this.map = view;
    this.mapDirty = true;
    if (this.open && this.current === 'map') this.go('map');
  }

  get mapCanvas(): HTMLCanvasElement {
    return this.find('canvas');
  }

  redrawMap(): void {
    this.mapDirty = true;
  }

  /** Einmal pro Bild, nachdem das Gamepad abgefragt ist */
  update(dt: number): void {
    if (this.pad.touched && !this.usingPad) this.useDevice(true);
    if (this.pad.id !== this.padId) this.showDevice();
    if (!this.open) return;
    if (this.pad.connected) this.readPad(dt);
    if (this.current === 'map' && this.map && this.mapDirty) {
      this.map.crosshair = this.usingPad;
      this.map.draw();
      this.showBlock();
      this.mapDirty = false;
    }
  }

  dispose(): void {
    this.abort.abort();
    this.root.remove();
  }

  // ---------------------------------------------------------------- Seiten

  private go(page: Page, from?: Page): void {
    this.current = page;
    this.dialog.dataset.page = page;
    for (const section of this.dialog.querySelectorAll<HTMLElement>('section')) section.hidden = section.dataset.page !== page;
    if (page === 'map') {
      this.find<HTMLElement>('.note').hidden = this.map !== null;
      this.map?.centerOnCat();
      this.mapDirty = true;
      (this.map ? this.mapCanvas : this.find<HTMLElement>('.map-tools [data-do="back"]')).focus();
    } else {
      // Zurück im Hauptmenü bleibt die Auswahl auf dem Punkt, von dem man kommt.
      const origin = from ? this.find<HTMLElement>(`[data-go="${from}"]`) : null;
      (origin ?? this.stops()[0])?.focus();
    }
    if (page === 'settings') this.showSky();
    this.showHints();
    this.actions.onPage(page);
  }

  private back(): void {
    if (this.current === 'main' || this.direct) this.close();
    else this.go('main', this.current);
  }

  private stops(): HTMLElement[] {
    const section = this.dialog.querySelector(`section[data-page="${this.current}"]`)!;
    return [...section.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => e.checkVisibility());
  }

  // ---------------------------------------------------------------- Maus und Tastatur

  private bind(): void {
    const { signal } = this.abort;
    const { dialog } = this;
    dialog.addEventListener('close', () => this.actions.onClose(), { signal });
    dialog.addEventListener(
      'cancel',
      (e) => {
        // Auch Eingabefelder und Dateidialoge melden `cancel`.
        if (e.target !== dialog) return;
        e.preventDefault();
        this.back();
      },
      { signal },
    );
    dialog.addEventListener(
      'click',
      (e) => {
        const button = (e.target as Element).closest<HTMLElement>('button');
        if (!button) return;
        this.actions.onClick();
        if (button.dataset.go) {
          this.direct = false;
          this.go(button.dataset.go as Page);
        }
        this.run(button.dataset.do);
      },
      { signal },
    );
    dialog.addEventListener('keydown', (e) => this.onKey(e), { signal });
    addEventListener('keydown', () => this.useDevice(false), { signal, capture: true });
    addEventListener('pointerdown', () => this.useDevice(false), { signal, capture: true });
    this.bindMap(signal);
    this.bindTurntable(signal);
  }

  /** Neben dem Katzen-Editor: Ziehen dreht die Katze, das Mausrad holt sie heran. */
  private bindTurntable(signal: AbortSignal): void {
    const { dialog } = this;
    const page = this.find<HTMLElement>('section[data-page="cat"]');
    const free = (e: Event) => this.current === 'cat' && (e.target === dialog || e.target === page);
    let held: number | null = null;
    dialog.addEventListener('pointerdown', (e) => {
      if (!free(e) || e.button !== 0) return;
      // Sonst verlöre der gewählte Regler die Auswahl.
      e.preventDefault();
      held = e.pointerId;
      dialog.setPointerCapture(e.pointerId);
    }, { signal });
    dialog.addEventListener('pointermove', (e) => {
      if (e.pointerId === held) this.actions.onLook(e.movementX, e.movementY, 0);
    }, { signal });
    const release = (e: PointerEvent) => {
      if (e.pointerId === held) held = null;
    };
    dialog.addEventListener('pointerup', release, { signal });
    dialog.addEventListener('pointercancel', release, { signal });
    dialog.addEventListener('wheel', (e) => {
      if (!free(e)) return;
      e.preventDefault();
      this.actions.onLook(0, 0, e.deltaY);
    }, { signal, passive: false });
  }

  private run(action: string | undefined): void {
    switch (action) {
      case 'play':
        return this.close();
      case 'back':
        return this.back();
      case 'home':
        // Erst schließen: Die Maus fängt der Browser nur direkt nach dem Klick wieder ein.
        this.close();
        return this.actions.onHome();
      case 'flight':
        this.close();
        return this.actions.onFlight();
      case 'travel':
        if (!this.map?.goal) return;
        this.close();
        return this.actions.onTravel();
      case 'restart-story':
        return this.actions.onRestartStory();
      case 'report':
        return this.actions.onReport();
      case 'random-cat':
        return this.editor.surprise();
      case 'reset':
        this.settings.reset();
        chooseQuality(null);
        chooseParts({});
        this.showQuality();
        return;
      case 'reload':
        return location.reload();
      case 'to-cat':
        this.map?.centerOnCat();
        this.redrawMap();
        this.mapCanvas.focus();
        return;
      case 'show-all':
        this.map?.showAll();
        this.redrawMap();
        this.mapCanvas.focus();
        return;
      case 'blocks': {
        const { map } = this;
        if (!map) return;
        map.blocksShown = !map.blocksShown;
        this.find('[data-do="blocks"]').textContent = map.blocksShown ? 'Blöcke ausblenden' : 'Blöcke zeigen';
        return this.redrawMap();
      }
      case 'clear-goal':
        return this.setGoal(null);
    }
  }

  private onKey(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const onMap = e.target === this.mapCanvas;
    if (e.code === 'Escape') {
      // Nicht auf `cancel` warten: Ohne weitere Eingabe dazwischen schließt der Browser den Dialog beim zweiten Mal selbst.
      e.preventDefault();
      // Sonst öffnete derselbe Tastendruck das Menü gleich wieder.
      e.stopPropagation();
      if (!e.repeat) this.back();
      return;
    }
    if (onMap && this.map && this.mapKey(e.code)) return e.preventDefault();
    if (e.code === 'KeyT' && this.current === 'map' && !e.repeat) {
      e.preventDefault();
      e.stopPropagation();
      return this.run('travel');
    }
    if (e.code === 'KeyM' && this.current === 'map' && !e.repeat) {
      e.preventDefault();
      // Sonst öffnete derselbe Tastendruck die Karte gleich wieder.
      e.stopPropagation();
      return this.back();
    }
    const direction = ({ ArrowUp: 'up', ArrowDown: 'down', ...((e.target as Element).matches('.choice') && { ArrowLeft: 'left', ArrowRight: 'right' }) } as const)[e.code as 'ArrowUp'];
    if (direction && !onMap && this.move(direction)) e.preventDefault();
  }

  /** Bewegt die Auswahl. Links und rechts verstellen Regler. */
  private move(direction: Direction): boolean {
    const stops = this.stops();
    const active = document.activeElement as HTMLElement;
    if (direction === 'left' || direction === 'right') {
      if (active.matches('.choice')) return this.editor.step(active, direction === 'left' ? -1 : 1);
      if (!(active instanceof HTMLInputElement) || active.type !== 'range') return false;
      active[direction === 'left' ? 'stepDown' : 'stepUp']();
      active.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }
    if (active.matches('.scroll')) {
      const down = direction === 'down';
      const more = down ? active.scrollTop + active.clientHeight < active.scrollHeight - 1 : active.scrollTop > 0;
      if (more) {
        active.scrollBy({ top: down ? 90 : -90 });
        return true;
      }
    }
    const at = stops.indexOf(active);
    const next = stops[(at + (direction === 'down' ? 1 : -1) + stops.length) % stops.length];
    next?.focus({ focusVisible: true } as FocusOptions);
    next?.scrollIntoView({ block: 'nearest' });
    return true;
  }

  // ---------------------------------------------------------------- Gamepad

  private readPad(dt: number): void {
    const { pad } = this;
    if (pad.hit(PAD.menu)) return this.close();
    if (pad.hit(PAD.b)) return this.back();
    if (this.current === 'map') {
      if (pad.hit(PAD.view)) return this.back();
      if (pad.hit(PAD.y)) return this.run('travel');
      if (this.map && document.activeElement === this.mapCanvas) return this.padOnMap(dt);
    } else if (pad.hit(PAD.view)) return this.go('map');
    if (pad.hit(PAD.a)) (document.activeElement as HTMLElement | null)?.click();

    if (this.current === 'cat' && (pad.right[0] || pad.right[1])) this.actions.onLook(pad.right[0] * TURNTABLE * dt, pad.right[1] * TURNTABLE * dt, 0);
    const direction = this.padDirection();
    if (direction !== this.heldDirection) {
      this.heldDirection = direction;
      this.repeat = REPEAT.first;
      if (direction) this.move(direction);
    } else if (direction && (this.repeat -= dt) <= 0) {
      this.repeat = REPEAT.next;
      this.move(direction);
    }
  }

  private padDirection(): Direction | null {
    const { pad } = this;
    const [x, y] = pad.left;
    if (pad.held(PAD.up) || (y < -0.5 && Math.abs(y) > Math.abs(x))) return 'up';
    if (pad.held(PAD.down) || (y > 0.5 && Math.abs(y) > Math.abs(x))) return 'down';
    if (pad.held(PAD.left) || x < -0.5) return 'left';
    if (pad.held(PAD.right) || x > 0.5) return 'right';
    return null;
  }

  private padOnMap(dt: number): void {
    const { pad } = this;
    const map = this.map!;
    const [x, y] = [
      pad.left[0] + Number(pad.held(PAD.right)) - Number(pad.held(PAD.left)),
      pad.left[1] + Number(pad.held(PAD.down)) - Number(pad.held(PAD.up)),
    ];
    const zoom = pad.value(PAD.rt) - pad.value(PAD.lt) - pad.right[1];
    if (x || y) map.pan(x * MAP.pan * dt, y * MAP.pan * dt);
    if (zoom) map.zoom(Math.exp(zoom * MAP.zoom * dt));
    if (x || y || zoom) {
      map.pointer = null;
      this.redrawMap();
    }
    if (pad.hit(PAD.a)) this.toggleGoal(map.center, 0);
    if (pad.hit(PAD.x)) this.run('to-cat');
  }

  // ---------------------------------------------------------------- Karte

  private bindMap(signal: AbortSignal): void {
    const canvas = this.mapCanvas;
    const pointers = new Map<number, { x: number; y: number }>();
    let travelled = 0;
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        canvas.setPointerCapture(e.pointerId);
        if (pointers.size === 0) travelled = 0;
        pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      },
      { signal },
    );
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (!this.map) return;
        if (e.pointerType === 'mouse') {
          this.map.pointer = { x: e.offsetX, y: e.offsetY };
          this.redrawMap();
        }
        const last = pointers.get(e.pointerId);
        if (!last) return;
        const [dx, dy] = [e.offsetX - last.x, e.offsetY - last.y];
        const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
        travelled += Math.hypot(dx, dy);
        if (other) {
          // Zwei Finger: Abstand vergrößert, die Mitte verschiebt.
          const before = Math.hypot(last.x - other.x, last.y - other.y);
          const after = Math.hypot(e.offsetX - other.x, e.offsetY - other.y);
          this.map.zoom(after / (before || 1), (e.offsetX + other.x) / 2, (e.offsetY + other.y) / 2);
          this.map.pan(-dx / 2, -dy / 2);
        } else this.map.pan(-dx, -dy);
        pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
        this.redrawMap();
      },
      { signal },
    );
    const release = (e: PointerEvent) => {
      const was = pointers.delete(e.pointerId);
      if (was && e.type === 'pointerup' && pointers.size === 0 && travelled < 5 && this.map) {
        this.toggleGoal(this.map.toWorld(e.offsetX, e.offsetY), 14);
      }
    };
    canvas.addEventListener('pointerup', release, { signal });
    canvas.addEventListener('pointercancel', release, { signal });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.map?.zoom(Math.exp(-e.deltaY * MAP.wheel), e.offsetX, e.offsetY);
        this.redrawMap();
      },
      { signal, passive: false },
    );
    const resize = new ResizeObserver(() => this.redrawMap());
    resize.observe(canvas);
    signal.addEventListener('abort', () => resize.disconnect());
  }

  private mapKey(code: string): boolean {
    const map = this.map!;
    const pan: Record<string, [number, number]> = {
      ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1],
      ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0],
    };
    const step = pan[code];
    map.pointer = null;
    if (step) map.pan(step[0] * MAP.key, step[1] * MAP.key);
    else if (code === 'NumpadAdd' || code === 'BracketRight' || code === 'Equal') map.zoom(MAP.keyZoom);
    else if (code === 'NumpadSubtract' || code === 'Slash' || code === 'Minus') map.zoom(1 / MAP.keyZoom);
    else if (code === 'Enter' || code === 'Space') this.toggleGoal(map.center, 0);
    else return false;
    this.redrawMap();
    return true;
  }

  /** Setzt ein Ziel. Ein zweiter Klick auf dasselbe Ziel löscht es. */
  private toggleGoal(at: { x: number; z: number }, reachPixels: number): void {
    const map = this.map!;
    const { goal } = map;
    const pixel = map.toWorld(1, 0).x - map.toWorld(0, 0).x;
    const same = goal !== null && Math.hypot(goal.x - at.x, goal.z - at.z) <= Math.max(1, reachPixels * pixel);
    this.setGoal(same ? null : at);
  }

  /** Stand des Blocks unter dem Mauszeiger, sonst in der Bildmitte */
  private showBlock(): void {
    const box = this.find<HTMLElement>('.block-info');
    const block = this.map!.blocksShown ? this.map!.block : null;
    box.hidden = block === null;
    if (!block || box.dataset.nr === String(block.nr)) return;
    box.dataset.nr = String(block.nr);
    box.dataset.status = block.status;
    const fill = (selector: string, text: string) => (box.querySelector(selector)!.textContent = text);
    fill('h2', `Block ${block.nr}: ${block.name}`);
    fill('.status', STATUS[block.status].text);
    fill('dd', block.done);
    fill('dd:last-of-type', block.open || 'nichts');
    fill('.count', summary());
    box.querySelector<HTMLElement>('.status')!.style.background = STATUS[block.status].color;
  }

  setGoal(goal: { x: number; z: number } | null): void {
    if (this.map) this.map.goal = goal;
    const clear = this.find<HTMLElement>('[data-do="clear-goal"]');
    const travel = this.find<HTMLElement>('[data-do="travel"]');
    if (!goal && (document.activeElement === clear || document.activeElement === travel)) this.mapCanvas.focus();
    clear.hidden = travel.hidden = goal === null;
    this.redrawMap();
    this.actions.onGoal(goal);
  }

  // ---------------------------------------------------------------- Inhalte

  private bindSettings(): void {
    const { signal } = this.abort;
    const field = (name: string) => this.find<HTMLInputElement>(`input[name="${name}"]`);
    for (const [name, [min, max, step]] of Object.entries(RANGES)) {
      const input = field(name);
      Object.assign(input, { min: String(min), max: String(max), step: String(step) });
      input.addEventListener('input', () => this.settings.set({ [name]: input.valueAsNumber }), { signal });
    }
    for (const name of SWITCHES) {
      const input = field(name);
      input.addEventListener('change', () => this.settings.set({ [name]: input.checked }), { signal });
    }
    const choice = this.find<HTMLSelectElement>('select[name="quality"]');
    choice.addEventListener(
      'change',
      () => {
        chooseQuality(isQualityName(choice.value) ? choice.value : null);
        this.showQuality();
      },
      { signal },
    );
    for (const select of this.partFields()) {
      select.addEventListener('change', () => {
        const rest = Object.entries(chosenParts()).filter(([name]) => name !== select.dataset.part);
        chooseParts(parseParts(JSON.stringify(Object.fromEntries([...rest, [select.dataset.part, select.value]]))));
        this.showQuality();
      }, { signal });
    }
    this.showQuality();
    for (const name of Object.keys(CHOICES)) {
      const select = this.find<HTMLSelectElement>(`select[name="${name}"]`);
      select.addEventListener('change', () => this.settings.set({ [name]: Number(select.value) }), { signal });
    }
    const fullscreen = field('fullscreen');
    fullscreen.addEventListener(
      'change',
      () => {
        const change = fullscreen.checked ? document.documentElement.requestFullscreen() : document.exitFullscreen();
        change.catch(() => (fullscreen.checked = document.fullscreenElement !== null));
      },
      { signal },
    );
    document.addEventListener('fullscreenchange', () => (fullscreen.checked = document.fullscreenElement !== null), { signal });

    this.settings.watch((values) => {
      for (const [name, value] of Object.entries(values) as [keyof Settings, number | boolean][]) {
        if (name in CHOICES) {
          this.find<HTMLSelectElement>(`select[name="${name}"]`).value = String(value);
          continue;
        }
        const input = field(name);
        if (typeof value === 'boolean') {
          input.checked = value;
          continue;
        }
        const [min, max] = RANGES[name as keyof typeof RANGES];
        input.value = String(value);
        input.style.setProperty('--fill', `${((value - min) / (max - min)) * 100}%`);
        const text = name === 'dayLength' ? (value === 0 ? 'Uhr steht' : `${value} min`) : `${value} %`;
        input.setAttribute('aria-valuetext', text);
        input.nextElementSibling!.textContent = text;
      }
    });
  }

  /** Die Grafikstufe wechselt erst mit dem Neuladen, das sagt der Text darunter. */
  private bindSky(): void {
    const { sky } = this;
    this.find<HTMLElement>('[data-sky]').hidden = !sky?.running;
    if (!sky?.running) return;
    const { signal } = this.abort;
    const hour = this.find<HTMLInputElement>('input[name="hour"]');
    hour.addEventListener('input', () => {
      sky.setHour(Number(hour.value));
      this.showSky();
    }, { signal });
    const weather = this.find<HTMLSelectElement>('select[name="weather"]');
    weather.append(new Option('Wechselt von selbst', ''), ...SORT_NAMES.map((sort) => new Option(SORT_LABELS[sort], sort)));
    weather.addEventListener('change', () => sky.choose(isSort(weather.value) ? weather.value : null), { signal });
  }

  /** Uhr und Wetter laufen im Spiel weiter, darum bei jedem Öffnen neu. */
  private showSky(): void {
    const { sky } = this;
    if (!sky?.running) return;
    const hour = this.find<HTMLInputElement>('input[name="hour"]');
    if (document.activeElement !== hour) hour.value = String(sky.hour);
    hour.style.setProperty('--fill', `${(Number(hour.value) / Number(hour.max)) * 100}%`);
    const text = clockText(sky.hour);
    hour.setAttribute('aria-valuetext', text);
    hour.nextElementSibling!.textContent = text;
    this.find<HTMLSelectElement>('select[name="weather"]').value = sky.sort ?? '';
  }

  private partFields(): HTMLSelectElement[] {
    return [...this.root.querySelectorAll<HTMLSelectElement>('select[data-part]')];
  }

  private showQuality(): void {
    const choice = this.find<HTMLSelectElement>('select[name="quality"]');
    choice.value = chosenQuality() ?? '';
    const running = choice.querySelector(`[value="${quality.name}"]`)!.textContent;
    const parts = chosenParts();
    for (const select of this.partFields()) select.value = parts[select.dataset.part as PartName] ?? '';
    const same = JSON.stringify(quality) === JSON.stringify(chosen());
    this.find('[data-quality]').textContent = same ? `Gerade läuft: ${running}` : `Gerade läuft: ${running}. Die neue Wahl gilt nach dem Neuladen.`;
    this.find<HTMLElement>('[data-do="reload"]').hidden = same;
  }

  private fillCredits(): void {
    const link = (text: string, href: string) => Object.assign(document.createElement('a'), { textContent: text, href, target: '_blank', rel: 'noopener' });
    const sounds = SAMPLES.map((s) => ({ ...s, note: 'geschnitten und angepasst' }));
    const groups = [...credits, ...(sounds.length > 0 ? [{ group: 'Tonaufnahmen', items: sounds }] : [])];
    const box = this.find('#credits');
    for (const { group, items } of groups) {
      const list = document.createElement('ul');
      for (const item of items) {
        const entry = document.createElement('li');
        const line = document.createElement('p');
        line.append(`${item.author}. Lizenz: `, link(item.license, item.licenseUrl));
        if ('note' in item && item.note) line.append(`, ${item.note}`);
        entry.append(link(item.title, item.source), line);
        list.append(entry);
      }
      box.append(Object.assign(document.createElement('h2'), { textContent: group }), list);
    }
  }

  private useDevice(pad: boolean): void {
    if (this.usingPad === pad) return;
    this.usingPad = pad;
    this.redrawMap();
    this.showHints();
  }

  private showDevice(): void {
    this.padId = this.pad.id;
    const rows = BINDINGS.map(([action, keyboard, pad]) => {
      const row = document.createElement('tr');
      const head = Object.assign(document.createElement('th'), { scope: 'row', textContent: action });
      const cells = [keyboard, pad].map((text) => {
        const cell = document.createElement('td');
        cell.append(keycaps(text, this.pad));
        return cell;
      });
      row.append(head, ...cells);
      return row;
    });
    this.find('tbody').replaceChildren(...rows);
    this.showHints();
  }

  private showHints(): void {
    const text = HINTS[this.usingPad ? 'pad' : 'keys'][this.current === 'map' && this.map ? 'map' : this.current === 'cat' ? 'cat' : 'list'];
    const parts = text.split('   ').map((part) => {
      const hint = document.createElement('span');
      hint.append(keycaps(part, this.pad));
      return hint;
    });
    this.find('.hints').replaceChildren(...parts);
  }
}
