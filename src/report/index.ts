import * as THREE from 'three/webgpu';
import { PAD } from '../cat/gamepad.ts';
import type { Input } from '../cat/input.ts';
import type { CatPlayer } from '../cat/player.ts';
import type { App } from '../core/app.ts';
import { ReportClient } from './client.ts';
import type { Pin, Report, View } from './format.ts';
import { locate, SKY, vector } from './locate.ts';
import markup from './report.html?raw';
import './report.css';
import { isSameView, snapshot, toJpeg, withPins, type Snapshot } from './view.ts';

/** Ab so vielen Pixeln ist ein Klick ein Ziehen. */
const DRAG = 5;
/** Drehung der Kamera mit dem Stick, rad/s */
const STICK = { turn: 1.6, tilt: 1.1 };
/** Bis zu dieser Entfernung (m) stehen frühere Meldungen als kleine Schilder im Bild. */
const EARLIER = 80;
/** Pins am Himmel hängen so weit (m) weg. */
const FAR = 1000;

interface DraftPin {
  pin: Pin;
  anchor: THREE.Vector3;
  marker: HTMLElement;
}

export interface ReportOptions {
  player: CatPlayer;
  input: Input;
  /** Stimmung oder Uhrzeit und Wetter, wie in der Adresszeile */
  light(): string;
  street(): string | null;
  onClose(): void;
  onSent(report: Report): void;
}

/** Fehler im Spiel melden: Pins setzen, Notiz schreiben, abschicken. Anleitung: docs/meldungen.md */
export class ReportMode {
  readonly client = new ReportClient();
  readonly root = document.createElement('div');
  private readonly app: App;
  private readonly options: ReportOptions;
  private readonly abort = new AbortController();
  private readonly snapshots: Snapshot[] = [];
  private pins: DraftPin[] = [];
  private earlier: { anchor: THREE.Vector3; marker: HTMLElement }[] = [];
  private busy = false;
  /** Wartet mit dem Neuladen der Seite, solange eine Meldung angefangen ist. */
  private idle: PromiseWithResolvers<void> | null = null;
  private readonly point = new THREE.Vector3();

  constructor(app: App, options: ReportOptions) {
    this.app = app;
    this.options = options;
    this.root.id = 'report';
    this.root.hidden = true;
    this.root.innerHTML = markup;
    document.body.append(this.root);
    this.bind();
    // npm start holt jede Minute Neues, und Vite lädt die Seite dann neu.
    import.meta.hot?.on('vite:beforeFullReload', () => {
      if (!this.open && this.pins.length === 0 && !this.note.value) return;
      this.idle ??= Promise.withResolvers();
      return this.idle.promise;
    });
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  private get note(): HTMLTextAreaElement {
    return this.root.querySelector('textarea')!;
  }

  show(): void {
    this.root.hidden = false;
    this.say('');
    this.note.focus();
    this.showEarlier();
    this.client.refresh().then(() => this.showEarlier(), () => {});
  }

  close(): void {
    if (!this.open) return;
    this.root.hidden = true;
    (document.activeElement as HTMLElement | null)?.blur();
    this.options.onClose();
    this.releaseReload();
  }

  /** Einmal pro Bild, nachdem die Kamera steht */
  update(dt: number): void {
    if (!this.open) return;
    this.readPad(dt);
    for (const { anchor, marker } of this.pins) this.place(anchor, marker);
    for (const { anchor, marker } of this.earlier) this.place(anchor, marker);
  }

  dispose(): void {
    this.abort.abort();
    this.root.remove();
  }

  private bind(): void {
    const { signal } = this.abort;
    const { root } = this;
    let drag: { x: number; y: number; moved: number } | null = null;
    root.addEventListener('pointerdown', (e) => {
      if (e.target !== root || e.button !== 0) return;
      // Sonst verlöre das Textfeld die Eingabe.
      e.preventDefault();
      root.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, moved: 0 };
      this.cross.hidden = true;
    }, { signal });
    root.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
      drag.moved += Math.hypot(dx, dy);
      [drag.x, drag.y] = [e.clientX, e.clientY];
      // Das Bild folgt dem Zeiger, als hielte man es fest.
      if (drag.moved > DRAG) this.options.input.drag(dx, dy);
    }, { signal });
    root.addEventListener('pointerup', (e) => {
      if (drag && drag.moved <= DRAG) void this.addPin(e.clientX / innerWidth, e.clientY / innerHeight);
      drag = null;
    }, { signal });
    root.addEventListener('pointercancel', () => (drag = null), { signal });

    root.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.send();
    }, { signal });
    root.addEventListener('click', (e) => {
      const button = (e.target as Element).closest<HTMLElement>('button');
      if (button?.dataset.report === 'close') this.close();
      else if (button?.dataset.report === 'discard') this.clear();
      else if (button?.dataset.remove) this.removePin(Number(button.dataset.remove));
    }, { signal });
    this.note.addEventListener('input', () => this.showDraft(), { signal });
    addEventListener('keydown', (e) => {
      // Beim Zusammensetzen von Zeichen gehört Eingabe dem Eingabesystem.
      if (!this.open || e.isComposing) return;
      this.cross.hidden = true;
      if (e.code === 'Escape' || (e.code === 'KeyB' && e.target !== this.note && !e.repeat)) {
        e.preventDefault();
        // Sonst öffnete derselbe Tastendruck das Menü oder gleich die nächste Meldung.
        e.stopImmediatePropagation();
        this.close();
      } else if (e.code === 'Enter' && !e.shiftKey && e.target === this.note) {
        e.preventDefault();
        void this.send();
      }
    }, { signal, capture: true });
  }

  private get cross(): HTMLElement {
    return this.root.querySelector<HTMLElement>('.report-cross')!;
  }

  private readPad(dt: number): void {
    const { input } = this.options;
    const { pad } = input;
    if (pad.active) this.cross.hidden = false;
    input.look(-pad.right[0] * STICK.turn * dt, pad.right[1] * STICK.tilt * dt);
    if (pad.hit(PAD.a)) void this.addPin(0.5, 0.5);
    else if (pad.hit(PAD.x)) void this.send();
    else if (pad.hit(PAD.b) || pad.hit(PAD.menu)) this.close();
  }

  private async addPin(x: number, y: number): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const { app } = this;
      const { camera } = app;
      const view = this.currentView();
      const anchor = new THREE.Vector3(x * 2 - 1, 1 - y * 2, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(FAR).add(camera.position);
      const seen = await app.seenAt(x, y);
      if (seen) anchor.copy(seen.position);
      const place = seen ? await locate(app, seen.position, seen.normal, this.options.player.motion) : SKY;
      const marker = document.createElement('div');
      marker.className = 'report-pin';
      this.root.querySelector('.report-pins')!.append(marker);
      this.pins.push({ pin: { ...place, view, screen: [Number(x.toFixed(4)), Number(y.toFixed(4))] }, anchor, marker });
      this.showDraft();
      this.say('');
      this.note.focus();
    } catch (error) {
      console.error(error);
      this.say('Der Pin konnte nicht gesetzt werden. Bitte noch einmal klicken.');
    } finally {
      this.busy = false;
    }
  }

  /** Nummer der Ansicht, die gerade zu sehen ist. Nach einer Drehung entsteht ein neues Bild. */
  private currentView(): number {
    const last = this.snapshots.at(-1);
    if (!last || !isSameView(last, this.app.camera)) this.snapshots.push(snapshot(this.app));
    return this.snapshots.length - 1;
  }

  private removePin(index: number): void {
    const [gone] = this.pins.splice(index, 1);
    gone?.marker.remove();
    this.showDraft();
    this.note.focus();
  }

  private showDraft(): void {
    const list = this.root.querySelector('ol')!;
    list.replaceChildren(...this.pins.map(({ pin, marker }, i) => {
      marker.textContent = String(i + 1);
      const row = document.createElement('li');
      const remove = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Entfernen' });
      remove.dataset.remove = String(i);
      remove.setAttribute('aria-label', `Pin ${i + 1} entfernen`);
      row.append(Object.assign(document.createElement('span'), { textContent: pin.label ?? (pin.position ? 'nichts erkannt' : 'Himmel') }), remove);
      return row;
    }));
    this.root.querySelector<HTMLElement>('[data-report="discard"]')!.hidden = this.pins.length === 0 && !this.note.value;
  }

  private async send(): Promise<void> {
    if (this.busy) return;
    const note = this.note.value.trim();
    if (!note && this.pins.length === 0) return this.say('Bitte etwas schreiben oder einen Pin setzen.');
    this.busy = true;
    this.say('Wird abgeschickt …');
    try {
      // Ohne Pin zeigt das Bild, was gerade zu sehen ist.
      if (this.pins.length === 0) this.snapshots.splice(0, Infinity, snapshot(this.app));
      // Bilder von Pins, die wieder entfernt wurden, bleiben weg.
      const used = this.snapshots.map((_, i) => i).filter((i) => this.pins.length === 0 || this.pins.some(({ pin }) => pin.view === i));
      const pins = this.pins.map(({ pin }) => ({ ...pin, view: used.indexOf(pin.view) }));
      const images = used.map((at, view) => {
        const { canvas } = this.snapshots[at]!;
        const marks = pins.flatMap((pin, i) => (pin.view === view ? [{ number: i + 1, screen: pin.screen }] : []));
        return { plain: toJpeg(canvas), ...(marks.length > 0 && { marked: toJpeg(withPins(canvas, marks)) }) };
      });
      const { app, options: { player, street } } = this;
      const { position, yaw, mode } = player.motion;
      const report = await this.client.send({
        draft: {
          note,
          game: {
            commit: this.client.commit ?? 'unbekannt',
            mood: this.options.light(),
            backend: app.backend,
            query: location.search,
            cat: { position: vector(position), yaw: Number(yaw.toFixed(3)), mode },
            street: street(),
          },
          views: used.map((at): View => ({ image: '', ...this.snapshots[at]!.view })),
          pins,
        },
        images,
      });
      this.clear();
      this.close();
      this.options.onSent(report);
    } catch (error) {
      console.error(error);
      this.say(`Nicht abgeschickt: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.busy = false;
      this.releaseReload();
    }
  }

  private clear(): void {
    for (const { marker } of this.pins) marker.remove();
    this.pins = [];
    this.snapshots.length = 0;
    this.note.value = '';
    this.showDraft();
    this.say('');
  }

  private releaseReload(): void {
    if (this.open || this.pins.length > 0 || this.note.value) return;
    this.idle?.resolve();
    this.idle = null;
  }

  private say(text: string): void {
    this.root.querySelector('.report-state')!.textContent = text;
  }

  private showEarlier(): void {
    for (const { marker } of this.earlier) marker.remove();
    const { position: cat } = this.options.player.motion;
    this.earlier = this.client.reports.flatMap((report) =>
      report.pins.flatMap(({ position }) => {
        if (!position || cat.distanceTo(this.point.fromArray(position)) > EARLIER) return [];
        const marker = document.createElement('div');
        marker.className = `report-earlier ${report.status}`;
        marker.title = `${report.status === 'fixed' ? 'Behoben' : 'Gemeldet'}: ${report.note || 'ohne Text'}`;
        this.root.querySelector('.report-pins')!.append(marker);
        return [{ anchor: new THREE.Vector3().fromArray(position), marker }];
      }),
    );
  }

  private place(anchor: THREE.Vector3, marker: HTMLElement): void {
    const { x, y, z } = this.point.copy(anchor).applyMatrix4(this.app.camera.matrixWorldInverse);
    marker.hidden = z >= 0;
    if (marker.hidden) return;
    const at = this.point.set(x, y, z).applyMatrix4(this.app.camera.projectionMatrix);
    marker.style.translate = `${((at.x + 1) / 2) * innerWidth}px ${((1 - at.y) / 2) * innerHeight}px`;
  }
}
