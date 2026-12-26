import places from '../../data/orte.json';
import type { Input } from '../cat/input.ts';
import { PAD } from '../cat/gamepad.ts';
import type { CatPlayer } from '../cat/player.ts';
import type { App, System } from '../core/app.ts';
import type { AudioEngine } from '../audio/engine.ts';
import { keycaps } from './controls.ts';
import { FrameCounter, frameRateText } from './frame-rate.ts';
import { streetAt, type VillageMap } from './map-data.ts';
import { MapView } from './map-view.ts';
import { Menu } from './menu.ts';
import type { SettingsStore } from './settings.ts';
import '@fontsource-variable/dinish/wght.css';
import './ui.css';

/** Straßenschild: so oft nachsehen, so lange zeigen, erst nach so langem Aufenthalt (Sekunden) */
const STREET = { every: 0.4, show: 4, settle: 1 };
/** Am Ziel, wenn die Katze so nah ist (Meter) */
const ARRIVED = 6;
/** So viel Umkreis (Meter) steht nach „Zurück zum Hof“, bevor es weitergeht. */
const HOME_RADIUS = 60;
/** Langsame Kamerafahrt um die Katze hinter dem Startbild, rad/s */
const TITLE_TURN = 0.05;
/** Chrome gibt die Maus nach Esc erst nach gut einer Sekunde wieder her. */
const CAPTURE_RETRY = 1400;

export interface UiOptions {
  player: CatPlayer;
  input: Input;
  settings: SettingsStore;
  audio: AudioEngine;
  /** Startbild zeigen */
  title: boolean;
}

/** Menü, Karte und die Anzeigen im Spiel. Muss nach der Katze laufen, die das Gamepad abfragt. */
export class Ui implements System {
  private readonly app: App;
  readonly menu: Menu;
  private readonly options: UiOptions;
  private readonly abort = new AbortController();
  private map: VillageMap | null = null;
  private view: MapView | null = null;
  private goal: { x: number; z: number } | null = null;
  private started: boolean;
  private retry = 0;
  private clock = 0;
  private readonly frames = new FrameCounter();
  private readonly street = { here: null as string | null, since: 0, last: null as string | null, hideAt: 0, nextLook: 0 };

  constructor(app: App, options: UiOptions) {
    this.app = app;
    this.options = options;
    this.started = !options.title;
    const { input, settings, audio } = options;
    this.menu = new Menu(settings, input.pad, {
      onOpen: () => this.onOpen(),
      onClose: () => this.onClose(),
      onHome: () => this.goHome(),
      onGoal: (goal) => (this.goal = goal),
    });
    settings.watch((values) => {
      input.tuning = { mouse: values.mouseSpeed / 100, stick: values.stickSpeed / 100, invertTilt: values.invertTilt };
      audio.apply(values);
      app.limitPixelRatio(values.sharpness / 100);
      if (!values.streetSigns) this.hideStreet();
      this.toggleFrameRate(values.frameRate);
    });

    const { signal } = this.abort;
    addEventListener(
      'keydown',
      (e) => {
        if (this.menu.open || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.code === 'Escape') this.menu.show();
        else if (e.code === 'KeyM') this.menu.show('map', true);
        else if (e.code === 'KeyF') settings.set({ frameRate: !settings.values.frameRate });
        else return;
        e.preventDefault();
      },
      { signal },
    );
    // Mit gefangener Maus verschluckt der Browser Esc und gibt nur die Maus frei.
    document.addEventListener(
      'pointerlockchange',
      () => {
        if (!document.pointerLockElement && !this.menu.open) this.menu.show();
      },
      { signal },
    );
    document.addEventListener('visibilitychange', () => this.frames.restart(), { signal });
    if (options.title) {
      this.find('home').hidden = true;
      this.menu.show();
    }
  }

  useMap(map: VillageMap): void {
    this.map = map;
    this.view = new MapView(this.menu.mapCanvas, map, places);
    this.placeCat();
    this.menu.useMap(this.view);
  }

  update(dt: number): void {
    this.showFrameRate();
    const { input, audio } = this.options;
    const { pad } = input;
    const open = this.menu.open;
    if (!open && pad.hit(PAD.menu)) this.menu.show();
    else if (!open && pad.hit(PAD.view)) this.menu.show('map', true);
    else this.menu.update(dt);
    // Auch ein Gamepad kann den Ton freigeben, wenn der Browser es zulässt.
    if (pad.active && !audio.running) audio.unlock();
    if (this.menu.open) return;
    this.clock += dt;
    this.showStreet();
    this.showGoal();
    this.showPrompt();
  }

  dispose(): void {
    this.abort.abort();
    clearTimeout(this.retry);
    this.menu.dispose();
  }

  private find(action: string): HTMLElement {
    return this.menu.find(`[data-do="${action}"]`);
  }

  private onOpen(): void {
    const { input, audio } = this.options;
    clearTimeout(this.retry);
    input.blocked = true;
    input.drift = this.started ? 0 : TITLE_TURN;
    if (document.pointerLockElement) document.exitPointerLock();
    audio.inMenu(true);
    this.placeCat();
    this.menu.find<HTMLElement>('#hud').hidden = true;
  }

  private onClose(): void {
    const { input, audio } = this.options;
    this.started = true;
    this.find('play').textContent = 'Weiterlaufen';
    this.find('home').hidden = false;
    this.menu.find<HTMLElement>('#hud').hidden = false;
    input.blocked = false;
    input.drift = 0;
    audio.inMenu(false);
    audio.unlock();
    if (input.pad.active) return;
    input.capture();
    this.retry = window.setTimeout(() => {
      if (!this.menu.open && !document.pointerLockElement) input.capture();
    }, CAPTURE_RETRY);
  }

  /** Erst die Kamera hinstellen, dann laden: Die Welt lädt immer dort, wo die Kamera steht. */
  private async goHome(): Promise<void> {
    const { player } = this.options;
    player.respawn();
    const { x, z } = player.motion.position;
    await this.app.prepare(x, z, HOME_RADIUS);
    // Nun kennt der Boden seine Höhe.
    player.respawn();
  }

  private toggleFrameRate(on: boolean): void {
    const box = this.menu.find<HTMLElement>('#frame-rate');
    if (box.hidden === !on) return;
    box.hidden = !on;
    this.frames.restart();
  }

  private showFrameRate(): void {
    if (!this.options.settings.values.frameRate) return;
    const rate = this.frames.add(performance.now());
    if (rate) this.menu.find('#frame-rate').textContent = frameRateText(rate);
  }

  private placeCat(): void {
    if (!this.view) return;
    const { position, yaw } = this.options.player.motion;
    this.view.cat = { x: position.x, z: position.z, yaw };
    this.menu.redrawMap();
  }

  private showStreet(): void {
    const { street } = this;
    if (street.hideAt > 0 && this.clock > street.hideAt) this.hideStreet();
    if (!this.map || !this.options.settings.values.streetSigns || this.clock < street.nextLook) return;
    street.nextLook = this.clock + STREET.every;
    const { x, z } = this.options.player.motion.position;
    const name = streetAt(this.map, x, z);
    if (name !== street.here) [street.here, street.since] = [name, this.clock];
    // An Kreuzungen kurz warten, sonst wechselt das Schild bei jedem Schritt.
    if (!name || name === street.last || this.clock - street.since < STREET.settle) return;
    street.last = name;
    street.hideAt = this.clock + STREET.show;
    const sign = this.menu.find<HTMLElement>('#street');
    sign.textContent = name;
    sign.hidden = false;
    // Ein Bild warten, damit der Übergang von unsichtbar beginnt.
    requestAnimationFrame(() => sign.classList.add('shown'));
  }

  private hideStreet(): void {
    this.street.hideAt = 0;
    this.menu.find('#street').classList.remove('shown');
  }

  private showGoal(): void {
    const box = this.menu.find<HTMLElement>('#goal');
    const { player } = this.options;
    const { x, z } = player.motion.position;
    if (this.goal && Math.hypot(this.goal.x - x, this.goal.z - z) < ARRIVED) this.menu.setGoal(null);
    box.hidden = this.goal === null;
    if (!this.goal) return;
    const [dx, dz] = [this.goal.x - x, this.goal.z - z];
    const angle = player.viewYaw - Math.atan2(dx, dz);
    box.querySelector('svg')!.style.rotate = `${angle}rad`;
    const meters = Math.hypot(dx, dz);
    const text = meters < 1000 ? `${Math.round(meters / 5) * 5} m` : `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
    const label = box.querySelector('span')!;
    if (label.textContent !== text) label.textContent = text;
  }

  /** Solange der Browser den Ton noch sperrt, etwa nach einem Start mit dem Gamepad */
  private showPrompt(): void {
    const prompt = this.menu.find<HTMLElement>('#prompt');
    const silent = !this.options.audio.running && this.clock > 1.5;
    if (prompt.hidden === !silent) return;
    prompt.hidden = !silent;
    if (silent) prompt.replaceChildren(keycaps('Für Ton einmal klicken oder [E] drücken', this.options.input.pad));
  }
}
