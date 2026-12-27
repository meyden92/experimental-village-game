/** Ablauf beim Markieren: hingehen, dann Wange und Flanke reiben oder aufgerichtet kratzen. Kennt weder Bild noch Ton. */
import { MathUtils, Vector3 } from 'three/webgpu';
import type { Claws, Rub } from '../cat/cat-model.ts';
import type { Guide } from '../cat/motion.ts';

const { clamp, lerp, smoothstep } = MathUtils;

export type MarkKind = 'rub' | 'scratch';

/** Stelle an Pfosten, Wand oder Stamm */
export interface Spot {
  kind: MarkKind;
  point: Vector3;
  /** Von der Fläche zur Katze, waagrecht */
  normal: Vector3;
  /** So weit lehnt sich ein Stamm oben von der Katze weg (rad). */
  tilt: number;
}

export const RUB = {
  /** Abstand der Körpermitte von der Fläche und Weg an ihr entlang, vor und hinter der Stelle (m) */
  gap: 0.092, from: -0.27, to: 0.17,
  time: 2.6, turnIn: 0.2,
};
export const SCRATCH = {
  /** Abstand der Körpermitte vom Stamm, beim Kratzen und danach (m) */
  gap: 0.25, back: 0.36,
  /** Zahl der Züge, Dauer eines Zugs (s) */
  pulls: 8, time: 0.34, rise: 0.45, sink: 0.35,
  /** Höhe der Pfoten über dem Boden am Anfang und Ende eines Zugs, Abstand zur Mitte (m) */
  top: 0.53, bottom: 0.42, wide: 0.036,
};
/** Dauert der Weg zur Stelle länger, geht es von dort los, wo die Katze ist (s). */
const PATIENCE = 1.3;
const WALK = 0.55;
const ARRIVED = 0.03;

export class Gesture {
  readonly guide: Guide;
  rub: Rub | null = null;
  claws: Claws | null = null;
  done = false;
  /** `mark`: Der Geruch haftet. `pull`: ein Zug mit den Krallen */
  tell: (event: 'mark' | 'pull') => void = () => {};
  readonly spot: Spot;
  private readonly along: Vector3;
  private readonly side: number;
  private readonly heading: number;
  private readonly grip: (side: number, height: number, target: Vector3) => void;
  /** Größe der Katze: Abstände und Griffhöhen wachsen mit. */
  private readonly size: number;
  private waited = 0;
  private time = -1;
  private marked = false;
  private pulls = 0;

  /** `grip` legt einen Punkt in der Höhe über dem Boden und seitlich der Mitte auf die Fläche. */
  constructor(spot: Spot, yaw: number, grip: (side: number, height: number, target: Vector3) => void, size = 1) {
    this.size = size;
    this.spot = spot;
    this.grip = grip;
    const { x, z } = spot.normal;
    // Der Katze liegt die Seite näher, in die sie schon schaut.
    const forward = Math.sin(yaw) * z - Math.cos(yaw) * x >= 0 ? 1 : -1;
    this.along = new Vector3(z * forward, 0, -x * forward);
    this.heading = spot.kind === 'rub' ? Math.atan2(this.along.x, this.along.z) : Math.atan2(-x, -z);
    this.side = Math.sign(-x * Math.cos(this.heading) + z * Math.sin(this.heading)) || 1;
    this.guide = { x: 0, z: 0, yaw: this.heading, speed: WALK };
    this.aim(RUB.from);
  }

  update(dt: number, cat: { x: number; z: number }): void {
    if (this.done) return;
    if (this.time < 0) {
      this.waited += dt;
      const { guide } = this;
      const far = Math.hypot(guide.x - cat.x, guide.z - cat.z);
      if (this.spot.kind === 'rub') this.rub = { side: this.side, cheek: smoothstep(-far, -0.2, -0.03), flank: 0 };
      if (far > ARRIVED && this.waited < PATIENCE) return;
      this.time = 0;
    }
    this.time += dt;
    if (this.spot.kind === 'rub') this.pass();
    else this.scratch();
  }

  private aim(s: number): void {
    const { point, normal } = this.spot;
    const [gap, way] = this.spot.kind === 'rub' ? [RUB.gap, s] : [SCRATCH.gap, 0];
    this.guide.x = point.x + (normal.x * gap + this.along.x * way) * this.size;
    this.guide.z = point.z + (normal.z * gap + this.along.z * way) * this.size;
  }

  private pass(): void {
    const t = clamp(this.time / RUB.time, 0, 1);
    this.aim(lerp(RUB.from, RUB.to, t * t * (3 - 2 * t)));
    const cheek = 1 - smoothstep(t, 0.38, 0.62);
    this.rub = { side: this.side, cheek, flank: smoothstep(t, 0.25, 0.5) * (1 - smoothstep(t, 0.85, 1)) };
    this.guide.yaw = this.heading + this.side * RUB.turnIn * (cheek - 0.6 * smoothstep(t, 0.6, 1));
    if (t > 0.3) this.mark();
    this.done = t >= 1;
  }

  private scratch(): void {
    const { rise, pulls, time, top, bottom, wide, sink } = SCRATCH;
    const t = this.time - rise;
    const end = pulls * time;
    if (this.time > rise + end + sink) return void (this.done = true);
    if (t > end) {
      const { point, normal } = this.spot;
      this.guide.x = point.x + normal.x * SCRATCH.back * this.size;
      this.guide.z = point.z + normal.z * SCRATCH.back * this.size;
      return void (this.claws = null);
    }
    this.claws ??= { left: new Vector3(), right: new Vector3() };
    for (const [i, paw] of [this.claws.left, this.claws.right].entries()) {
      // Abwechselnd: Eine Pfote zieht, die andere greift nach oben.
      const u = Math.max(0, t) / (time * 2) + i * 0.5;
      const at = u - Math.floor(u);
      const pull = smoothstep(at, 0, 0.5);
      const reach = smoothstep(at, 0.5, 1);
      this.grip((i ? -wide : wide) * this.size, lerp(top, bottom, pull - reach) * this.size, paw);
      paw.addScaledVector(this.spot.normal, 0.012 + 0.03 * Math.sin(Math.PI * clamp(at * 2 - 1, 0, 1)));
    }
    if (t > 0 && Math.floor(t / time) >= this.pulls && this.pulls < pulls) {
      this.pulls++;
      this.tell('pull');
      if (this.pulls === 2) this.mark();
    }
  }

  private mark(): void {
    if (this.marked) return;
    this.marked = true;
    this.tell('mark');
  }
}
