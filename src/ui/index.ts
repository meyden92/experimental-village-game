import places from '../../data/orte.json' with { type: 'json' };
import type { Input } from '../cat/input.ts';
import { PAD } from '../cat/gamepad.ts';
import type { CatPlayer } from '../cat/player.ts';
import type { App, System } from '../core/app.ts';
import type { AudioEngine } from '../audio/engine.ts';
import type { MenuSound } from '../audio/index.ts';
import type { Report } from '../report/format.ts';
import { ReportMode } from '../report/index.ts';
import { showReports } from '../report/list.ts';
import { RoundFlight } from '../flight/index.ts';
import type { MischiefSystem } from '../mischief/index.ts';
import type { StorySystem } from '../story/index.ts';
import type { HuntSystem } from '../hunt/index.ts';
import type { RestSystem } from '../rest/index.ts';
import type { TerritorySystem } from '../territory/index.ts';
import type { DayCycle } from '../sky/cycle.ts';
import { HuntHints, markNews, newsText, restNews } from './hunt-hints.ts';
import { HOME } from '../home/index.ts';
import { keycaps } from './controls.ts';
import { KeyHints } from './key-hints.ts';
import { FrameCounter, frameRateText } from './frame-rate.ts';
import { nearestRoadPoint, streetAt, type VillageMap } from './map-data.ts';
import { MapView } from './map-view.ts';
import { Menu } from './menu.ts';
import type { LookStore } from '../cat/look.ts';
import type { SettingsStore } from './settings.ts';
import { StoryView } from './story-view.ts';
import type { VitalsSystem } from '../cat/vitals.ts';
import { VitalsView } from './vitals-view.ts';
import { Travel, type TravelTarget } from './travel.ts';
import '@fontsource-variable/dinish/wght.css';
import './ui.css';

/** Straßenschild: so oft nachsehen, so lange zeigen, erst nach so langem Aufenthalt (Sekunden) */
const STREET = { every: 0.4, show: 4, settle: 1 };
/** Am Ziel, wenn die Katze so nah ist (Meter) */
const ARRIVED = 6;
/** Ab so viel Weg (m) hat der Spieler das Laufen raus, ab diesem Tempo (m/s) rennt er. */
const LEARNED = { walk: 4, run: 3 };
/** Langsame Kamerafahrt um die Katze hinter dem Startbild, rad/s */
const TITLE_TURN = 0.05;
/** Chrome gibt die Maus nach Esc erst nach gut einer Sekunde wieder her. */
const CAPTURE_RETRY = 1400;
/** Diese Tasten gehören zur Katze und ruhen auf dem Rundflug: Karte, Teleport, Meldung. */
const FLIGHT_BLOCKS = new Set(['KeyM', 'KeyT', 'KeyB']);
/** So lange steht eine kurze Nachricht im Bild (ms). */
const SENT = 3500;
/** So lange stehen zu Beginn des Rundflugs die Tasten im Bild (s). */
const FLIGHT_HELP = 9;

export interface UiOptions {
  player: CatPlayer;
  input: Input;
  settings: SettingsStore;
  look: LookStore;
  /** Der Katzen-Editor geht auf oder zu. */
  onEditor: (open: boolean) => void;
  audio: AudioEngine;
  hunt: HuntSystem | null;
  territory: TerritorySystem | null;
  rest: RestSystem | null;
  mischief: MischiefSystem | null;
  story: StorySystem | null;
  vitals: VitalsSystem;
  /** Uhr und Wetter */
  cycle: DayCycle | null;
  /** Startbild zeigen */
  title: boolean;
}

/** Menü, Karte und die Anzeigen im Spiel. Muss nach der Katze laufen, die das Gamepad abfragt. */
export class Ui implements System {
  readonly menu: Menu;
  /** Klänge des Menüs */
  onSound: (sound: MenuSound) => void = () => {};
  readonly report: ReportMode;
  private canReport = false;
  private editing = false;
  private readonly options: UiOptions;
  private readonly travel: Travel;
  readonly round: RoundFlight;
  private flightText = '';
  private flightHelp = 0;
  private readonly abort = new AbortController();
  private map: VillageMap | null = null;
  private view: MapView | null = null;
  goal: { x: number; z: number } | null = null;
  private started: boolean;
  private retry = 0;
  private readonly hints = new HuntHints();
  private readonly keys: KeyHints;
  private readonly tale: StoryView;
  private readonly vitals: VitalsView;
  private walked = 0;
  private noteTimer = 0;
  private clock = 0;
  private readonly frames = new FrameCounter();
  private readonly street = { here: null as string | null, since: 0, last: null as string | null, hideAt: 0, nextLook: 0 };

  constructor(app: App, options: UiOptions) {
    this.options = options;
    this.started = !options.title;
    const { input, settings, look, audio, hunt, territory, rest, cycle } = options;
    this.menu = new Menu(settings, look, input.pad, {
      onOpen: () => this.onOpen(),
      onClose: () => this.onClose(),
      onClick: () => this.onSound('klick'),
      onHome: () => void this.travelTo({ ...options.player.spawn }),
      onFlight: () => this.startFlight(),
      onTravel: () => this.travelToGoal(),
      onGoal: (goal) => {
        this.goal = goal;
        this.helpOnMap();
      },
      onReport: () => this.openReport(),
      onRestartStory: () => {
        options.story?.restart();
        // Die Geschichte beginnt zu Hause.
        void this.travelTo({ ...options.player.spawn });
        this.tale.fillPage();
      },
      onLook: (dx, dy, zoom) => {
        input.drag(dx, dy);
        input.wheel(zoom);
      },
      onPage: (page) => {
        this.showEditor(page === 'cat');
        if (page === 'tasks') this.tale.fillPage();
        if (page === 'map') this.helpOnMap();
        if (page === 'map' || (page === 'main' && this.started)) this.keys.tick(page === 'map' ? 'map' : 'menu');
        if (page === 'reports') void showReports(this.menu.find('#reports'), this.report.client, (report) => this.visit(report));
      },
    }, cycle);
    const { story, mischief } = options;
    this.tale = new StoryView((selector) => this.menu.find(selector), app.camera, input.pad, story, mischief, hunt, (x, z) => app.ground.heightAt(x, z));
    const paused = () => !this.started || this.menu.open || this.report.open || this.travel.busy || this.round.active;
    this.vitals = new VitalsView(this.menu.find('#vitals'), options.vitals.vitals);
    options.vitals.paused = paused;
    if (story) {
      story.paused = paused;
      story.listeners.add((news, text) => {
        if (news === 'chapter') this.note(`Kapitel geschafft: ${text}`);
        if (news === 'find' || news === 'job') this.note(news === 'job' ? `Geschafft: ${text}` : text);
      });
    }
    const keysBox = this.menu.find<HTMLElement>('#keys');
    this.keys = new KeyHints(keysBox, input.pad, cycle?.running ?? false);
    this.report = new ReportMode(app, {
      player: options.player,
      input,
      street: () => this.streetHere(),
      light: () => (cycle?.running ? cycle.state : app.params.mood),
      onClose: () => this.play(),
      onSent: () => this.thank(),
    });
    if (import.meta.env.DEV) this.report.client.refresh().then(() => this.allowReports(), (error: unknown) => console.warn('Meldungen gehen hier nicht:', error));
    hunt?.listeners.add((event) => {
      const news = newsText(event, hunt.hunt.score.brought);
      if (news) this.note(news);
    });
    territory?.listeners.add((event, _at, block) => {
      const news = event === 'mark' && markNews(territory.marks.list.length, block);
      if (news) this.note(news);
    });
    rest?.listeners.add(({ cosy }, count) => this.note(restNews(cosy, count)));
    this.travel = new Travel(app, options.player, this.menu.find('#curtain'));
    this.round = new RoundFlight(app, options.player, this.travel);
    this.find('flight').hidden = !app.world;
    options.player.onPerspective = (firstPerson) => settings.set({ firstPerson });
    let { keyHints, firstPerson } = settings.values;
    settings.watch((values) => {
      input.tuning = { mouse: values.mouseSpeed / 100, stick: values.stickSpeed / 100, invertTilt: values.invertTilt };
      audio.apply(values);
      app.limitPixelRatio(values.sharpness / 100);
      app.pacing = { limit: values.frameGoal, aim: values.adaptive ? values.frameGoal || 60 : 0 };
      app.sight = app.params.sight || values.sight;
      if (!values.streetSigns) this.hideStreet();
      this.toggleFrameRate(values.frameRate);
      // Wer die Hinweise wieder einschaltet, will alle sehen.
      if (values.keyHints && !keyHints) {
        this.keys.restart();
        this.walked = 0;
      }
      keyHints = values.keyHints;
      options.player.firstPerson = values.firstPerson;
      if (values.firstPerson !== firstPerson) this.keys.tick('eyes');
      ({ firstPerson } = values);
      keysBox.hidden = !keyHints;
      if (cycle) cycle.clock.dayLength = values.dayLength;
    });

    const { signal } = this.abort;
    addEventListener(
      'keydown',
      (e) => {
        if (this.menu.open || this.report.open || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
        if ((this.round.active || this.options.story?.scene) && FLIGHT_BLOCKS.has(e.code)) return;
        if (this.round.active && (e.code === 'Escape' || e.code === 'KeyL')) this.stopFlight();
        else if (e.code === 'KeyL') {
          if (!this.options.story?.scene) this.startFlight();
        }
        else if (e.code === 'Escape') this.menu.show();
        else if (e.code === 'KeyM') this.menu.show('map', true);
        else if (e.code === 'KeyT') this.travelToGoal();
        else if (e.code === 'KeyB' && this.canReport) this.openReport();
        else if (e.code === 'KeyF') settings.set({ frameRate: !settings.values.frameRate });
        else if (e.code === 'KeyP') this.changeEyes();
        else if (e.code === 'KeyH') settings.set({ keyHints: !settings.values.keyHints });
        else if (e.code === 'KeyN' && cycle?.running) {
          this.keys.tick('hour');
          this.note(`Es ist ${cycle.nextHour()}.`);
        } else if (e.code === 'KeyV' && cycle?.running) {
          this.keys.tick('weather');
          this.note(`Wetter: ${cycle.nextWeather()}`);
        } else return;
        e.preventDefault();
      },
      { signal },
    );
    // Mit gefangener Maus verschluckt der Browser Esc und gibt nur die Maus frei.
    document.addEventListener(
      'pointerlockchange',
      () => {
        const covered = this.menu.open || this.report.open;
        // Beim Wechsel in ein anderes Fenster fliegt die Kamera weiter.
        if (this.round.active && !covered) {
          if (!document.pointerLockElement && document.hasFocus()) this.stopFlight();
          return;
        }
        if (!document.pointerLockElement && !covered) this.menu.show();
        // Der Browser fängt die Maus verzögert ein. Ist bis dahin etwas offen, nähme sie dort keinen Klick mehr an.
        if (document.pointerLockElement && covered) document.exitPointerLock();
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
    this.view = new MapView(this.menu.mapCanvas, map, [{ name: 'Zuhause', x: HOME.bowl[0], z: HOME.bowl[1], home: true }, ...places]);
    this.placeCat();
    this.menu.useMap(this.view);
  }

  update(dt: number): void {
    this.showFrameRate();
    const { input, audio } = this.options;
    const { pad } = input;
    if (this.report.open) return this.report.update(dt);
    if (this.round.active) return this.showFlight(dt);
    const open = this.menu.open;
    if (!open && pad.hit(PAD.menu)) this.menu.show();
    else if (!open && pad.hit(PAD.view)) this.menu.show('map', true);
    else {
      if (!open && !this.options.story?.scene && pad.hit(PAD.y)) this.travelToGoal();
      if (!open && pad.hit(PAD.rightStick)) this.changeEyes();
      this.menu.update(dt);
    }
    // Auch ein Gamepad kann den Ton freigeben, wenn der Browser es zulässt.
    if (pad.active && !audio.running) audio.unlock();
    if (this.menu.open) return;
    if (this.options.story?.scene) return this.tale.update(dt, this.menu.padInUse);
    this.clock += dt;
    this.showStreet();
    this.showGoal();
    this.showPrompt();
    this.showHint(dt);
    this.tale.update(dt, this.menu.padInUse);
    this.showKeys(dt);
    this.vitals.update();
  }

  dispose(): void {
    this.abort.abort();
    clearTimeout(this.retry);
    clearTimeout(this.noteTimer);
    this.menu.dispose();
    this.report.dispose();
  }

  private find(action: string): HTMLElement {
    return this.menu.find(`[data-do="${action}"]`);
  }

  private showEditor(open: boolean): void {
    if (open === this.editing) return;
    this.editing = open;
    const { input, onEditor } = this.options;
    input.drift = open || this.started ? 0 : TITLE_TURN;
    onEditor(open);
  }

  private onOpen(): void {
    const { input, audio } = this.options;
    clearTimeout(this.retry);
    input.blocked = true;
    input.drift = this.started ? 0 : TITLE_TURN;
    if (document.pointerLockElement) document.exitPointerLock();
    audio.inMenu(true);
    if (this.started) this.onSound('menue-auf');
    this.placeCat();
    this.menu.find<HTMLElement>('#hud').hidden = true;
  }

  private onClose(): void {
    const { input, audio } = this.options;
    this.started = true;
    this.showEditor(false);
    this.find('play').textContent = 'Weiterlaufen';
    this.find('home').hidden = false;
    input.drift = 0;
    audio.inMenu(false);
    audio.unlock();
    this.onSound('menue-zu');
    // Aus dem Menü heraus geht es gleich mit der Meldung weiter.
    if (!this.report.open) this.play();
  }

  /** Die Katze gehört wieder dem Spieler. */
  private play(): void {
    const { input } = this.options;
    this.menu.find<HTMLElement>('#hud').hidden = false;
    input.blocked = this.travel.busy;
    if (input.pad.active) return;
    input.capture();
    this.retry = window.setTimeout(() => {
      if (!this.menu.open && !this.report.open && !document.pointerLockElement) input.capture();
    }, CAPTURE_RETRY);
  }

  private allowReports(): void {
    this.canReport = true;
    this.menu.find<HTMLElement>('[data-go="reports"]').hidden = false;
  }

  private openReport(): void {
    if (this.travel.busy) return;
    clearTimeout(this.retry);
    this.report.show();
    if (this.menu.open) this.menu.close();
    this.options.input.blocked = true;
    this.menu.find<HTMLElement>('#hud').hidden = true;
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private changeEyes(): void {
    const { settings } = this.options;
    settings.set({ firstPerson: !settings.values.firstPerson });
  }

  private thank(): void {
    this.note('Danke, gemeldet. Der Stand steht im Menü unter „Fehler melden“.');
  }

  /** Kurze Nachricht unten im Bild */
  private note(text: string): void {
    const box = this.menu.find<HTMLElement>('#sent');
    box.replaceChildren(keycaps(text, this.options.input.pad));
    box.hidden = false;
    clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => (box.hidden = true), SENT);
  }

  private showKeys(dt: number): void {
    const { settings, player } = this.options;
    if (!settings.values.keyHints) return;
    const { speed, mode } = player.motion;
    this.walked += speed * dt;
    if (this.walked > LEARNED.walk) this.keys.tick('walk');
    if (speed > LEARNED.run) this.keys.tick('run');
    if (mode === 'leap' || mode === 'climb') this.keys.tick('jump');
    if (player.springs > 0) this.keys.tick('spring');
    if (this.keys.update(dt, this.menu.padInUse)) return;
    settings.set({ keyHints: false });
    this.note(this.menu.padInUse ? 'Das war alles. Die Tasten stehen im Menü unter „Steuerung“' : 'Das war alles. Mit [H] siehst du die Tasten wieder');
  }

  /** Beim ersten Mal sagt die Karte groß, wie man teleportiert. */
  private helpOnMap(): void {
    const help = this.menu.find<HTMLElement>('.map-help');
    help.hidden = !this.view || !this.options.settings.values.keyHints || this.keys.tried('travel');
    const pad = this.menu.padInUse;
    const text = this.goal ? `${pad ? '{y}' : '[T]'} teleportiert dich zum Ziel` : pad ? 'Wähle mit {a} einen Ort, zu dem du willst' : 'Klick auf einen Ort, zu dem du willst';
    help.replaceChildren(keycaps(text, this.options.input.pad));
  }

  private showHint(dt: number): void {
    const { hunt, territory, rest, input } = this.options;
    const text = this.hints.next(dt, hunt, territory, rest, this.menu.padInUse);
    if (text === undefined) return;
    const box = this.menu.find<HTMLElement>('#hint');
    box.hidden = text === null;
    if (text) box.replaceChildren(keycaps(text, input.pad));
  }

  /** Dorthin, wo die Katze bei der Meldung stand, mit Blick auf die Stelle */
  private visit({ game, pins }: Report): void {
    const [x, , z] = game.cat.position;
    const [px, , pz] = pins.find(({ position }) => position)?.position ?? [x + Math.sin(game.cat.yaw), 0, z + Math.cos(game.cat.yaw)];
    this.menu.close();
    void this.travelTo({ x, z, lookAt: { x: px, z: pz } });
  }

  private streetHere(): string | null {
    const { x, z } = this.options.player.motion.position;
    return this.map && streetAt(this.map, x, z);
  }

  private travelToGoal(): void {
    const { map } = this;
    const goal = this.goal ?? this.options.story?.goal ?? null;
    if (!goal) return this.note(this.menu.padInUse ? 'Wähle erst auf der Karte ein Ziel: {view}' : 'Wähle erst auf der Karte ein Ziel: [M]');
    void this.travelTo({ ...goal, otherwise: () => map && nearestRoadPoint(map, goal.x, goal.z) }).then((arrived) => {
      // Unterwegs kann im Menü schon ein neues Ziel gesetzt worden sein.
      if (arrived) this.keys.tick('travel');
      if (arrived && this.goal === goal) this.menu.setGoal(null);
    });
  }

  private async travelTo(target: TravelTarget): Promise<boolean> {
    if (this.travel.busy) return false;
    const { input } = this.options;
    const journey = this.travel.go(target);
    input.blocked = true;
    const arrived = await journey;
    if (!this.menu.open && !this.report.open) input.blocked = false;
    this.placeCat();
    return arrived;
  }

  private startFlight(): void {
    if (!this.round.start()) return;
    this.keys.tick('flight');
    this.flightHelp = 0;
    this.flightText = '';
    this.hideStreet();
    this.options.input.blocked = this.travel.busy;
    this.menu.find('#hud').classList.add('flying');
    this.menu.find<HTMLElement>('#flight').hidden = false;
  }

  private stopFlight(): void {
    if (this.travel.busy) return;
    this.options.input.blocked = true;
    void this.round.stop().finally(() => this.endFlight());
  }

  /** Die Katze gehört wieder dem Spieler. */
  private endFlight(): void {
    this.menu.find('#hud').classList.remove('flying');
    this.menu.find<HTMLElement>('#flight').hidden = true;
    if (this.menu.open || this.report.open) return;
    if (document.pointerLockElement) this.options.input.blocked = false;
    else this.play();
  }

  private showFlight(dt: number): void {
    const { input } = this.options;
    const { pad } = input;
    this.menu.update(dt);
    if (this.travel.busy) return;
    input.blocked = false;
    if (pad.hit(PAD.b) || pad.hit(PAD.menu)) return this.stopFlight();
    const { flight } = this.round;
    if (flight?.phase === 'over') return this.stopFlight();
    if (this.round.update()) return this.endFlight();
    this.flightHelp += dt;
    const help = flight!.paused || this.flightHelp < FLIGHT_HELP;
    const keys = this.menu.padInUse
      ? `{rt} Schneller   {a} ${flight!.paused ? 'Weiterfliegen' : 'Anhalten'}   {b} Zurück zur Katze`
      : `[Umschalt] Schneller   [Leertaste] ${flight!.paused ? 'Weiterfliegen' : 'Anhalten'}   [Esc] Zurück zur Katze`;
    const place = flight!.stop?.name ?? '';
    const state = `${place}|${help}|${keys}|${pad.id}`;
    if (state === this.flightText) return;
    this.flightText = state;
    const sign = this.menu.find<HTMLElement>('#flight .place');
    sign.classList.toggle('shown', place !== '');
    // Beim Ausblenden bleibt der Name stehen, sonst schrumpft das Schild dabei.
    if (place) sign.textContent = place;
    const line = this.menu.find<HTMLElement>('#flight .keys');
    line.classList.toggle('shown', help);
    line.replaceChildren(...keys.split('   ').map((part) => {
      const hint = document.createElement('span');
      hint.append(keycaps(part, pad));
      return hint;
    }));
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
    if (!rate) return;
    const { cycle } = this.options;
    this.menu.find('#frame-rate').textContent = [frameRateText(rate), ...(cycle?.running ? [cycle.text] : [])].join('\n');
  }

  private placeCat(): void {
    if (!this.view) return;
    const { position, yaw } = this.options.player.motion;
    const { territory, rest } = this.options;
    if (territory) this.view.useTerritory(territory.marks);
    if (rest) this.view.usePlaces(rest.places.list);
    this.view.tasks = this.options.story?.goals ?? [];
    this.view.cat = { x: position.x, z: position.z, yaw };
    this.menu.redrawMap();
  }

  private showStreet(): void {
    const { street } = this;
    if (street.hideAt > 0 && this.clock > street.hideAt) this.hideStreet();
    if (!this.map || !this.options.settings.values.streetSigns || this.clock < street.nextLook) return;
    street.nextLook = this.clock + STREET.every;
    const name = this.streetHere();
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
    const home = this.hints.way(this.options.hunt);
    const job = this.options.story?.goal ?? null;
    // Steht die Katze davor, zeigt die Raute im Bild genauer als der Pfeil.
    const goal = this.goal ?? home ?? (job && Math.hypot(job.x - x, job.z - z) > 3 ? job : null);
    box.hidden = goal === null;
    if (!goal) return;
    const [dx, dz] = [goal.x - x, goal.z - z];
    const angle = player.viewYaw - Math.atan2(dx, dz);
    box.querySelector('svg')!.style.rotate = `${angle}rad`;
    const meters = Math.hypot(dx, dz);
    const text = meters < 1000 ? `${Math.round(meters / 5) * 5} m` : `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
    const metersBox = box.querySelector('span')!;
    if (metersBox.textContent !== text) metersBox.textContent = text;
    const hint = box.querySelector<HTMLElement>('small')!;
    const own = !this.goal && 'label' in goal ? String(goal.label) : null;
    const device = own ?? (this.menu.padInUse ? 'pad' : 'keys');
    if (hint.dataset.device === device) return;
    hint.dataset.device = device;
    if (own) return hint.replaceChildren(own);
    hint.replaceChildren(keycaps(`${device === 'pad' ? '{y}' : '[T]'} Teleportieren`, this.options.input.pad));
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
