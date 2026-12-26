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
  /** Kameradrehung seit der letzten Abfrage in rad */
  turn: number;
  tilt: number;
  /** Mausrad seit der letzten Abfrage, positiv weiter weg */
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
} as const;
const USED = new Set<string>(Object.values(KEYS).flat());

const MOUSE_SPEED = 0.0025;
const WHEEL_SPEED = 0.001;
const STICK = { deadZone: 0.15, turn: 2.8, tilt: 1.8 };
/** Belegung des Standard-Gamepads */
const PAD = { jump: 0, sneak: 1, runTrigger: 7, runStick: 10 };

/** Nimmt die Ruhelage weg und behält den vollen Ausschlag. */
export function stick(x: number, y: number): [number, number] {
  const length = Math.hypot(x, y);
  if (length < STICK.deadZone) return [0, 0];
  const scaled = Math.min(1, (length - STICK.deadZone) / (1 - STICK.deadZone)) / length;
  return [x * scaled, y * scaled];
}

export class Input {
  private readonly held = new Set<string>();
  private readonly abort = new AbortController();
  private jump = false;
  private padJump = false;
  private turn = 0;
  private tilt = 0;
  private zoom = 0;
  private dragging = false;

  constructor(canvas: HTMLElement) {
    const { signal } = this.abort;
    addEventListener(
      'keydown',
      (e) => {
        // Kürzel des Browsers wie Cmd+R nicht abfangen.
        if (!USED.has(e.code) || e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        if (e.code === 'Space' && !e.repeat) this.jump = true;
        this.held.add(e.code);
      },
      { signal },
    );
    addEventListener('keyup', (e) => this.held.delete(e.code), { signal });
    // Sonst liefe die Katze nach einem Fensterwechsel von selbst weiter.
    addEventListener('blur', () => this.held.clear(), { signal });

    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0) return;
        this.dragging = true;
        // Ohne Mausfang, etwa in einem eingebetteten Fenster, dreht Ziehen die Kamera.
        if (e.pointerType === 'mouse') void Promise.resolve(canvas.requestPointerLock()).catch(() => {});
      },
      { signal },
    );
    addEventListener('pointerup', () => (this.dragging = false), { signal });
    addEventListener(
      'pointermove',
      (e) => {
        if (document.pointerLockElement !== canvas && !this.dragging) return;
        this.turn -= e.movementX * MOUSE_SPEED;
        this.tilt += e.movementY * MOUSE_SPEED;
      },
      { signal },
    );
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoom += e.deltaY * WHEEL_SPEED;
      },
      { signal, passive: false },
    );
  }

  read(dt: number): Controls {
    const down = (keys: readonly string[]) => keys.some((key) => this.held.has(key));
    let right = Number(down(KEYS.right)) - Number(down(KEYS.left));
    let forward = Number(down(KEYS.forward)) - Number(down(KEYS.back));
    let run = down(KEYS.run);
    let sneak = down(KEYS.sneak);

    const pad = navigator.getGamepads().find((p) => p?.connected && p.mapping === 'standard');
    if (pad) {
      const pressed = (index: number) => pad.buttons[index]?.pressed ?? false;
      const [moveX, moveY] = stick(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
      const [lookX, lookY] = stick(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
      right += moveX;
      forward -= moveY;
      this.turn -= lookX * STICK.turn * dt;
      this.tilt += lookY * STICK.tilt * dt;
      run ||= pressed(PAD.runTrigger) || pressed(PAD.runStick);
      sneak ||= pressed(PAD.sneak);
      if (pressed(PAD.jump) && !this.padJump) this.jump = true;
      this.padJump = pressed(PAD.jump);
    }

    const length = Math.max(1, Math.hypot(right, forward));
    const controls: Controls = {
      right: right / length,
      forward: forward / length,
      run,
      sneak,
      jump: this.jump,
      turn: this.turn,
      tilt: this.tilt,
      zoom: this.zoom,
    };
    this.jump = false;
    this.turn = this.tilt = this.zoom = 0;
    return controls;
  }

  dispose(): void {
    this.abort.abort();
    if (document.pointerLockElement) document.exitPointerLock();
  }
}
