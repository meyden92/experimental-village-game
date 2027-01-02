import { PAD, Pad } from './gamepad.ts';

/** Eingaben von Tastatur, Maus und Gamepad, für alle Geräte gleich aufbereitet. */
export interface Controls {
  /** rechts positiv, -1 bis 1 */
  right: number;
  /** vorwärts positiv, -1 bis 1 */
  forward: number;
  run: boolean;
  sneak: boolean;
  /** seit der letzten Abfrage gedrückt */
  jump: boolean;
  /** Sprungtaste ist noch unten */
  hold: boolean;
  meow: boolean;
  /** hinlegen oder aufstehen */
  rest: boolean;
  /** Kameradrehung seit der letzten Abfrage in rad */
  turn: number;
  tilt: number;
  /** Mausrad oder Steuerkreuz seit der letzten Abfrage, positiv weiter weg */
  zoom: number;
}

const KEYS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  run: ['ShiftLeft', 'ShiftRight'],
  sneak: ['KeyC'],
  jump: ['Space'],
  meow: ['KeyE'],
  rest: ['KeyR'],
} as const;
const USED = new Set<string>(Object.values(KEYS).flat());

const MOUSE_SPEED = 0.0025;
const WHEEL_SPEED = 0.001;
const STICK = { turn: 2.8, tilt: 1.8, zoom: 1.2 };

export interface InputTuning {
  /** Faktoren, 1 ist die Vorgabe */
  mouse: number;
  stick: number;
  invertTilt: boolean;
}

export class Input {
  readonly pad = new Pad();
  tuning: InputTuning = { mouse: 1, stick: 1, invertTilt: false };
  /** Kamera dreht sich von selbst, rad/s. Für das Startbild. */
  drift = 0;
  private readonly held = new Set<string>();
  private readonly abort = new AbortController();
  private jump = false;
  private meow = false;
  private rest = false;
  private isBlocked = false;
  private turn = 0;
  private tilt = 0;
  private zoom = 0;
  private dragging = false;
  /** Das Spiel will die Maus, auch wenn der Browser sie noch nicht hergibt. */
  private wanted = false;
  private readonly canvas: HTMLElement;

  constructor(canvas: HTMLElement) {
    this.canvas = canvas;
    const { signal } = this.abort;
    addEventListener(
      'keydown',
      (e) => {
        // Kürzel des Browsers wie Cmd+R nicht abfangen.
        if (this.isBlocked || !USED.has(e.code) || e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        if (e.code === 'Space' && !e.repeat) this.jump = true;
        if (e.code === 'KeyE' && !e.repeat) this.meow = true;
        if (e.code === 'KeyR' && !e.repeat) this.rest = true;
        this.held.add(e.code);
        // Nach Esc gibt Chrome die Maus erst mit der nächsten anderen Taste wieder her.
        if (this.wanted && !this.locked) this.capture();
      },
      { signal },
    );
    addEventListener('keyup', (e) => this.held.delete(e.code), { signal });
    // Sonst liefe die Katze nach einem Fensterwechsel von selbst weiter.
    addEventListener('blur', () => {
      this.held.clear();
      this.wanted = false;
    }, { signal });

    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0 || this.isBlocked) return;
        this.dragging = true;
        if (e.pointerType === 'mouse') this.capture();
      },
      { signal },
    );
    addEventListener('pointerup', () => (this.dragging = false), { signal });
    addEventListener(
      'pointermove',
      (e) => {
        const waiting = this.wanted && !this.isBlocked && e.pointerType === 'mouse';
        if (!this.locked && !this.dragging && !waiting) return;
        this.drag(e.movementX, e.movementY);
      },
      { signal },
    );
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.wheel(e.deltaY);
      },
      { signal, passive: false },
    );
  }

  /** Solange das Menü offen ist, steht die Katze still. */
  get blocked(): boolean {
    return this.isBlocked;
  }

  set blocked(value: boolean) {
    this.isBlocked = value;
    this.held.clear();
    this.dragging = this.jump = this.meow = this.rest = false;
  }

  private get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** Fängt die Maus ein. Bis der Browser sie hergibt, dreht sie die Kamera auch so, nur mit sichtbarem Zeiger. */
  capture(): void {
    this.wanted = true;
    void Promise.resolve(this.canvas.requestPointerLock()).catch(() => {});
  }

  read(dt: number): Controls {
    const down = (keys: readonly string[]) => keys.some((key) => this.held.has(key));
    let right = Number(down(KEYS.right)) - Number(down(KEYS.left));
    let forward = Number(down(KEYS.forward)) - Number(down(KEYS.back));
    let run = down(KEYS.run);
    let sneak = down(KEYS.sneak);
    let hold = down(KEYS.jump);

    // Auch im Menü abfragen, sonst spränge die Katze beim Schließen mit A sofort los.
    const { pad } = this;
    pad.poll();
    if (!this.isBlocked) {
      right += pad.left[0];
      forward -= pad.left[1];
      this.look(-pad.right[0] * STICK.turn * this.tuning.stick * dt, pad.right[1] * STICK.tilt * this.tuning.stick * dt);
      run ||= pad.held(PAD.rt) || pad.held(PAD.leftStick);
      sneak ||= pad.held(PAD.b);
      hold ||= pad.held(PAD.a);
      this.zoom += (Number(pad.held(PAD.down)) - Number(pad.held(PAD.up))) * STICK.zoom * dt;
      this.jump ||= pad.hit(PAD.a);
      this.meow ||= pad.hit(PAD.x);
      this.rest ||= pad.hit(PAD.left);
    }

    this.turn += this.drift * dt;
    const length = Math.max(1, Math.hypot(right, forward));
    const controls: Controls = {
      right: right / length,
      forward: forward / length,
      run,
      sneak,
      jump: this.jump,
      hold,
      meow: this.meow,
      rest: this.rest,
      turn: this.turn,
      tilt: this.tilt,
      zoom: this.zoom,
    };
    this.jump = this.meow = this.rest = false;
    this.turn = this.tilt = this.zoom = 0;
    return controls;
  }

  /** Zieht die Kamera mit der Maus, um Pixel. Geht auch, solange die Katze stillsteht. */
  drag(dx: number, dy: number): void {
    this.look(-dx * MOUSE_SPEED * this.tuning.mouse, dy * MOUSE_SPEED * this.tuning.mouse);
  }

  /** Holt die Kamera heran oder weiter weg, um Pixel am Mausrad. */
  wheel(delta: number): void {
    this.zoom += delta * WHEEL_SPEED;
  }

  /** Dreht die Kamera um rad. */
  look(turn: number, tilt: number): void {
    this.turn += turn;
    this.tilt += this.tuning.invertTilt ? -tilt : tilt;
  }

  dispose(): void {
    this.abort.abort();
    if (document.pointerLockElement) document.exitPointerLock();
  }
}
