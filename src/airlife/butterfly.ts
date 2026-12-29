import { KINDS, type Kind } from './kinds.ts';

/** Verhalten eines Schmetterlings: gaukelt von Stelle zu Stelle, setzt sich und flieht vor der Katze. Ohne Grafik. */

export interface Meadow {
  random(): number;
  /** Boden und was dort wächst; null: hier gehört kein Schmetterling hin */
  green(x: number, z: number): 'lawn' | 'meadow' | 'bed' | null;
  floor(x: number, z: number): number;
  /** Höhe einer freien Stelle zum Sitzen, sonst null */
  seat(x: number, z: number): number | null;
  /** Steht dort etwas im Weg? */
  blocked(x: number, y: number, z: number): boolean;
}

export interface Threat { x: number; y: number; z: number; speed: number }

export const FLIGHT = {
  /** In diesem Ring (m) um den Betrachter tauchen sie auf, dahinter verschwinden sie. */
  ring: [7, 22] as const,
  gone: 30,
  speed: 1.5,
  /** Höhe über dem Boden */
  height: [0.35, 1.7] as const,
  /** So nah (m) darf eine schleichende Katze heran, dazu Sekunden ihres Wegs */
  shy: 0.75,
  ahead: 0.45,
  flee: 2.8,
  fade: 0.7,
};
/** Mindesthöhe über dem Boden: In der Wiese stehen Halme. */
const CLEAR = { lawn: 0.25, meadow: 0.75, bed: 0.65 };

export class Butterfly {
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  state: 'gone' | 'fly' | 'land' | 'sit' | 'leave' = 'gone';
  kind = 0;
  /** Größe im Verhältnis zur Art, beim Kommen und Gehen kleiner */
  shown = 0;
  /** Schwung der Flügel: Phase und Winkel, 0 waagrecht bis 1,45 zugeklappt */
  flap = 0;
  yaw = 0;
  private beat = 0;
  private time = 0;
  private wait: number;
  private startled = 0;
  private readonly goal = { x: 0, y: 0, z: 0, seat: false };
  private readonly wild: readonly [number, number, number];
  private readonly meadow: Meadow;

  constructor(meadow: Meadow) {
    this.meadow = meadow;
    this.wild = [meadow.random() * 50, meadow.random() * 50, meadow.random() * 50];
    this.wait = meadow.random() * 2;
  }

  update(dt: number, eye: { x: number; z: number }, cat: Threat | null, wanted: boolean): void {
    this.time += dt;
    if (this.state === 'gone') {
      if (wanted && (this.wait -= dt) <= 0 && !this.appear(eye)) this.wait = 0.5 + this.meadow.random();
      return;
    }
    const far = Math.hypot(this.x - eye.x, this.z - eye.z);
    if (this.state !== 'leave' && (!wanted || far > FLIGHT.gone)) this.state = 'leave';
    const leaving = this.state === 'leave';
    this.shown = Math.min(1, Math.max(0, this.shown + (leaving ? -dt : dt) / FLIGHT.fade * (leaving && far < 12 ? 0.25 : 1)));
    if (leaving && this.shown === 0) {
      this.state = 'gone';
      this.wait = 1 + this.meadow.random() * 5;
      return;
    }
    if (cat && !leaving) this.watch(cat);
    if (this.state === 'sit') return this.sit(dt);
    if (this.state === 'land') return this.land(dt);
    this.fly(dt, leaving);
  }

  private appear(eye: { x: number; z: number }): boolean {
    const { meadow } = this;
    const [least, most] = FLIGHT.ring;
    const angle = meadow.random() * Math.PI * 2;
    const far = least + (most - least) * Math.sqrt(meadow.random());
    const [x, z] = [eye.x + Math.cos(angle) * far, eye.z + Math.sin(angle) * far];
    const green = meadow.green(x, z);
    if (!green) return false;
    const y = meadow.floor(x, z) + CLEAR[green] + meadow.random() * 0.6;
    if (meadow.blocked(x, y, z)) return false;
    const share = KINDS.map(({ on }) => on[green]);
    let pick = meadow.random() * share.reduce<number>((a, b) => a + b, 0);
    this.kind = Math.max(0, share.findIndex((s) => (pick -= s) < 0));
    Object.assign(this, { x, y, z, vx: 0, vy: 0, vz: 0, state: 'fly', shown: 0, startled: 0 });
    this.yaw = angle;
    this.next();
    return true;
  }

  /** Sucht das nächste Ziel, auf dem Grün, manchmal eines zum Sitzen. */
  private next(away?: Threat): void {
    const { meadow, goal } = this;
    for (let i = 0; i < 8; i++) {
      const angle = away ? Math.atan2(this.z - away.z, this.x - away.x) + (meadow.random() - 0.5) * 1.6 : meadow.random() * Math.PI * 2;
      const far = away ? 4 + meadow.random() * 4 : 1.2 + meadow.random() * 4;
      const [x, z] = [this.x + Math.cos(angle) * far, this.z + Math.sin(angle) * far];
      const green = meadow.green(x, z);
      const seat = !away && meadow.random() < 0.4 ? meadow.seat(x, z) : null;
      if (!green && seat === null) continue;
      const [low, high] = FLIGHT.height;
      const y = seat ?? meadow.floor(x, z) + Math.max(green ? CLEAR[green] : 0, low + (high - low) * meadow.random() ** 1.5);
      if (seat === null && meadow.blocked(x, y, z)) continue;
      Object.assign(goal, { x, y, z, seat: seat !== null });
      return;
    }
    // Nichts gefunden: über das hinweg, was im Weg ist
    Object.assign(goal, { x: this.x + (meadow.random() - 0.5) * 4, y: this.y + 1.2, z: this.z + (meadow.random() - 0.5) * 4, seat: false });
  }

  private watch(cat: Threat): void {
    const d = Math.hypot(this.x - cat.x, this.y - cat.y, this.z - cat.z);
    if (d > FLIGHT.shy + cat.speed * FLIGHT.ahead || this.startled > 0.6) return;
    this.startled = 1.2;
    this.state = 'fly';
    this.vy = Math.max(this.vy, 1.4);
    this.next(cat);
    this.goal.y += 0.9;
  }

  private fly(dt: number, leaving: boolean): void {
    const { goal, time, wild } = this;
    this.startled = Math.max(0, this.startled - dt);
    const [dx, dy, dz] = [goal.x - this.x, goal.y - this.y, goal.z - this.z];
    const flat = Math.hypot(dx, dz);
    if (!leaving && goal.seat && flat < 0.45 && Math.abs(dy) < 0.6) this.state = 'land';
    else if (!leaving && !goal.seat && flat < 0.5) this.next();
    const pace = (this.startled > 0 ? FLIGHT.flee : FLIGHT.speed * (0.75 + 0.25 * Math.sin(time * 0.6 + wild[0]))) * (goal.seat ? Math.min(1, 0.4 + flat * 0.5) : 1);
    // Das Gaukeln: Der Kurs schwankt, und mit jedem Schlag geht es ein Stück hinauf, dazwischen fällt er.
    const sway = Math.sin(time * 2.9 + wild[1]) * 0.8 + Math.sin(time * 5.3 + wild[2]) * 0.55;
    const [ux, uz] = flat > 0.01 ? [dx / flat, dz / flat] : [0, 0];
    const wanted = [(ux - uz * sway) * pace, Math.max(-1, Math.min(1.3, dy * 1.6)) + (leaving ? 1.1 : 0) + Math.sin(time * 8.5 + wild[0]) * 0.65 + Math.sin(time * 3.7 + wild[2]) * 0.4, (uz + ux * sway) * pace] as const;
    const grip = 1 - Math.exp(-5 * dt);
    this.vx += (wanted[0] - this.vx) * grip;
    this.vy += (wanted[1] - this.vy) * grip;
    this.vz += (wanted[2] - this.vz) * grip;
    const [x, y, z] = [this.x + this.vx * dt, this.y + this.vy * dt, this.z + this.vz * dt];
    if (this.meadow.blocked(this.x + this.vx * 0.2, this.y + this.vy * 0.1, this.z + this.vz * 0.2)) {
      [this.vx, this.vz] = [-this.vx * 0.5, -this.vz * 0.5];
      this.vy = 0.8;
      if (!leaving) this.next();
    } else [this.x, this.z] = [x, z];
    this.y = Math.max(y, this.meadow.floor(this.x, this.z) + 0.07);
    this.face(dt, 9);
    // Schlagen in Schüben, dazwischen ein kurzes Gleiten mit gehobenen Flügeln
    const burst = Math.sin(time * 3.7 + wild[2]) > -0.75 || this.startled > 0;
    this.beat += dt * (burst ? 9.5 : 2) * Math.PI * 2;
    this.flap = 0.42 + Math.sin(this.beat) * (burst ? 0.92 : 0.16);
  }

  private land(dt: number): void {
    const { goal } = this;
    const pull = 1 - Math.exp(-4.5 * dt);
    this.vx = (goal.x - this.x) * 4;
    this.vz = (goal.z - this.z) * 4;
    this.x += (goal.x - this.x) * pull;
    this.y += (goal.y - this.y) * pull;
    this.z += (goal.z - this.z) * pull;
    this.beat += dt * 9 * Math.PI * 2;
    this.flap = 0.6 + Math.sin(this.beat) * 0.7;
    if (Math.hypot(goal.x - this.x, goal.y - this.y, goal.z - this.z) > 0.012) return;
    Object.assign(this, { x: goal.x, y: goal.y, z: goal.z, vx: 0, vy: 0, vz: 0, state: 'sit' });
    this.wait = 3 + this.meadow.random() * 9;
  }

  private sit(dt: number): void {
    // Sonnt sich mit offenen Flügeln und klappt sie immer wieder langsam zu.
    const slow = Math.sin(this.time * 1.3 + this.wild[0]) * 0.5 + Math.sin(this.time * 0.47 + this.wild[1]) * 0.5;
    const wanted = 0.2 + 1.2 * Math.min(1, Math.max(0, slow * 1.4 + 0.35));
    this.flap += (wanted - this.flap) * (1 - Math.exp(-6 * dt));
    if ((this.wait -= dt) > 0) return;
    this.state = 'fly';
    this.vy = 0.9;
    this.next();
  }

  private face(dt: number, rate: number): void {
    if (Math.hypot(this.vx, this.vz) < 0.15) return;
    const turn = Math.atan2(this.vx, this.vz) - this.yaw;
    this.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-rate * dt));
  }

  get look(): Kind {
    return KINDS[this.kind]!;
  }
}
