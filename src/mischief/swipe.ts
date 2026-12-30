/** Ablauf der Pfote: hingehen, antippen, wischen. Steht etwas erhöht, erst einmal prüfend stupsen, dann schauen, dann runter damit. */
import { MathUtils, Vector3 } from 'three/webgpu';
import type { Guide } from '../cat/motion.ts';

const { clamp, lerp, smoothstep } = MathUtils;

/** Abstand der Körpermitte vom Rand des Gegenstands (m), Gehtempo, längste Zeit für den Weg (s) */
const GAP = 0.295;
const WALK = 0.7;
const PATIENCE = 0.9;
/** Dauer eines Hiebs (s): heben, durchziehen, zurück; `pause` zwischen Stups und Hieb */
export const TAP = { lift: 0.2, strike: 0.1, back: 0.24, pause: 0.42 };

export class Swipe {
  readonly guide: Guide;
  /** Ziel der Pfote in der Welt, solange sie nicht am Boden steht */
  paw: Vector3 | null = null;
  readonly side: 1 | -1;
  done = false;
  /** Die Pfote trifft. `strength` ist 0.3 beim Stups, 1 beim Hieb. */
  onHit: (strength: number) => void = () => {};
  readonly target: Vector3;
  private readonly forward: Vector3;
  private readonly taps: number[];
  private readonly size: number;
  private waited = 0;
  private time = -1;
  private hits = 0;

  /** `target`: Stelle, die die Pfote trifft; `edge`: Halbmesser des Gegenstands */
  constructor(target: Vector3, edge: number, cat: { x: number; z: number }, high: boolean, size = 1, side: 1 | -1 = 1) {
    this.target = target;
    this.size = size;
    this.side = side;
    this.forward = new Vector3(target.x - cat.x, 0, target.z - cat.z);
    if (this.forward.length() < 0.02) this.forward.set(0, 0, 1);
    this.forward.normalize();
    const away = edge + GAP * size;
    this.guide = { x: target.x - this.forward.x * away, z: target.z - this.forward.z * away, yaw: Math.atan2(this.forward.x, this.forward.z), speed: WALK };
    this.taps = high ? [0.3, 1] : [1];
    this.edge = edge;
  }

  private readonly edge: number;

  update(dt: number, cat: { x: number; y: number; z: number }): void {
    if (this.done) return;
    if (this.time < 0) {
      this.waited += dt;
      if (Math.hypot(this.guide.x - cat.x, this.guide.z - cat.z) > 0.035 && this.waited < PATIENCE) return;
      this.time = 0;
    }
    this.time += dt;
    const length = TAP.lift + TAP.strike + TAP.back;
    const round = Math.min(this.taps.length - 1, Math.floor(this.time / (length + TAP.pause)));
    const t = this.time - round * (length + TAP.pause);
    if (t > length) {
      this.paw = null;
      this.done = round === this.taps.length - 1;
      return;
    }
    const strength = this.taps[round]!;
    const reach = 0.02 + 0.125 * strength;
    const rise = smoothstep(t, 0, TAP.lift);
    const pull = clamp((t - TAP.lift) / TAP.strike, 0, 1);
    const back = smoothstep(t, TAP.lift + TAP.strike, length);
    const { forward, target, size } = this;
    // Von der Pfote am Boden zur Stelle vor dem Gegenstand, hindurch und wieder herunter
    const along = lerp(-0.07, reach, pull * pull) * size - this.edge;
    const swing = (1 - pull) * 0.075 * this.side * size;
    this.paw ??= new Vector3();
    this.paw.set(target.x + forward.x * along + forward.z * swing, target.y + 0.03 * (1 - pull), target.z + forward.z * along - forward.x * swing);
    const [homeX, homeZ] = [cat.x + forward.x * 0.15 * size + forward.z * 0.035 * this.side, cat.z + forward.z * 0.15 * size - forward.x * 0.035 * this.side];
    const share = rise * (1 - back);
    this.paw.set(lerp(homeX, this.paw.x, share), lerp(cat.y + 0.02, this.paw.y, share), lerp(homeZ, this.paw.z, share));
    if (pull > 0.55 && this.hits === round) {
      this.hits++;
      this.onHit(strength);
    }
  }
}
