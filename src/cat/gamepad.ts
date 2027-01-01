/** Belegung des Standard-Gamepads (W3C), Namen wie auf dem Xbox-Controller */
export const PAD = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  lb: 4,
  rb: 5,
  lt: 6,
  rt: 7,
  view: 8,
  menu: 9,
  leftStick: 10,
  rightStick: 11,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
} as const;

const DEAD_ZONE = 0.15;

/** Nimmt die Ruhelage weg und behält den vollen Ausschlag. */
export function stick(x: number, y: number): [number, number] {
  const length = Math.hypot(x, y);
  if (length < DEAD_ZONE) return [0, 0];
  const scaled = Math.min(1, (length - DEAD_ZONE) / (1 - DEAD_ZONE)) / length;
  return [x * scaled, y * scaled];
}

/** Das benutzte Standard-Gamepad. Einmal pro Bild abfragen, danach lesen Spiel und Menü denselben Stand. */
export class Pad {
  left: [number, number] = [0, 0];
  right: [number, number] = [0, 0];
  id = '';
  connected = false;
  private index = -1;
  private buttons: readonly GamepadButton[] = [];
  private pressed: boolean[] = [];
  private before: boolean[] = [];

  /** In diesem Bild hat jemand danach gegriffen. Ein Stick, der von selbst schräg steht, zählt nicht. */
  touched = false;

  poll(): void {
    const leaning = this.leaning;
    const last = this.index;
    const pads = navigator.getGamepads().filter((p) => p !== null && p.connected && p.mapping === 'standard');
    // Beim zuletzt benutzten bleiben, bis an einem anderen gedrückt wird.
    const pad =
      pads.find((p) => p!.buttons.some((b) => b.pressed)) ?? pads.find((p) => p!.index === this.index) ?? pads[0] ?? null;
    this.before = pad?.index === this.index ? this.pressed : [];
    this.index = pad?.index ?? -1;
    this.connected = pad !== null;
    this.id = pad?.id ?? '';
    this.buttons = pad?.buttons ?? [];
    this.pressed = this.buttons.map((b) => b.pressed);
    this.left = stick(pad?.axes[0] ?? 0, pad?.axes[1] ?? 0);
    this.right = stick(pad?.axes[2] ?? 0, pad?.axes[3] ?? 0);
    this.touched = this.pressed.some((down, i) => down && !this.before[i]) || (last === this.index && this.leaning && !leaning);
  }

  /** 0 bis 1, für die Trigger */
  value(button: number): number {
    return this.buttons[button]?.value ?? 0;
  }

  held(button: number): boolean {
    return this.pressed[button] ?? false;
  }

  /** In diesem Bild neu gedrückt */
  hit(button: number): boolean {
    return this.held(button) && !this.before[button];
  }

  /** Jemand benutzt es gerade. */
  get active(): boolean {
    return this.pressed.includes(true) || this.leaning;
  }

  private get leaning(): boolean {
    return Math.hypot(...this.left) > 0.3 || Math.hypot(...this.right) > 0.3;
  }
}
