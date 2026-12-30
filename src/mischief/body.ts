/** Kleine starre Körper: fallen, kippen, rollen, liegen bleiben. Kennt weder Bild noch Ton. */
import { Matrix3, Quaternion, Vector3 } from 'three/webgpu';

export const STEP = 1 / 120;
const GRAVITY = 9.81;
/** Durchgänge je Rechenschritt, bis sich die Kontakte einig sind */
const ROUNDS = 5;
/** So viel Eindringen (m) bleibt stehen, sonst zittert es. */
const SLOP = 0.0015;
/** Anteil des Eindringens, der je Schritt verschwindet */
const PUSH_OUT = 0.25;
/** Langsamer als das prallt nichts ab (m/s). */
const BOUNCE_FROM = 0.5;
/** So ruhig (m/s, rad/s) und so lange (s), dann schläft der Körper. */
const CALM = { speed: 0.045, spin: 0.45, time: 0.35 };
/** Liegt es so lange (s) fast still, schläft es auch auf wackligem Grund. */
const PATIENCE = 3;

/** Was unter und neben den Körpern ist */
export interface Surroundings {
  /** Höhe der obersten Fläche bei x, z unterhalb von `top` */
  floor(x: number, z: number, top: number): number;
  /** Neigung des Bodens dort, Vorgabe eben */
  normal?(x: number, z: number, target: Vector3): Vector3;
  /** Weicher Boden dämpft den Aufprall: 1 Pflaster, 0.4 Wiese */
  hardness?(x: number, y: number, z: number): number;
  /** Nächste Wand in Reichweite, `normal` zeigt zum Körper */
  wall?(center: Vector3, radius: number): { normal: Vector3; distance: number } | null;
}

export interface Shape {
  /** Eckpunkte der Hülle, vom Schwerpunkt aus */
  points: readonly Vector3[];
  /** Schwerpunkt über dem Fußpunkt des Modells */
  center: Vector3;
  /** Kleinster und größter Abstand der Hülle vom Schwerpunkt */
  inner: number;
  outer: number;
  /** Trägheit je kg um die Achsen des Modells */
  inertia: Vector3;
}

/** Hülle aus den Eckpunkten eines Modells: die äußersten Punkte in gleichmäßig verteilten Richtungen. `soft` sind Blätter, sie geben nach. */
export function shapeOf(hard: ArrayLike<number>, soft: ArrayLike<number> = [], low = 0.5): Shape {
  const directions: Vector3[] = [new Vector3(0, 1, 0), new Vector3(0, -1, 0)];
  for (const tilt of [-0.95, -0.35, 0.35, 0.95]) {
    for (let i = 0; i < 12; i++) {
      const a = ((i + (tilt > 0 ? 0 : 0.5)) / 12) * Math.PI * 2;
      directions.push(new Vector3(Math.cos(a) * Math.cos(tilt), Math.sin(tilt), Math.sin(a) * Math.cos(tilt)));
    }
  }
  const [min, max] = [new Vector3(Infinity, Infinity, Infinity), new Vector3(-Infinity, -Infinity, -Infinity)];
  const p = new Vector3();
  for (let i = 0; i < hard.length; i += 3) {
    p.set(hard[i]!, hard[i + 1]!, hard[i + 2]!);
    min.min(p);
    max.max(p);
  }
  const center = new Vector3().addVectors(min, max).multiplyScalar(0.5);
  center.y = min.y + (max.y - min.y) * low;
  const far = directions.map(() => ({ reach: -Infinity, point: new Vector3() }));
  const add = (list: ArrayLike<number>, give: number) => {
    for (let i = 0; i < list.length; i += 3) {
      p.set(list[i]!, list[i + 1]!, list[i + 2]!).sub(center).multiplyScalar(give);
      for (const [k, d] of directions.entries()) {
        const reach = p.dot(d);
        if (reach > far[k]!.reach + 1e-6) {
          far[k]!.reach = reach;
          far[k]!.point.copy(p);
        }
      }
    }
  };
  add(hard, 1);
  add(soft, 0.72);
  const points: Vector3[] = [];
  for (const { point } of far) if (!points.some((q) => q.distanceTo(point) < 0.004)) points.push(point);
  const lengths = points.map((q) => q.length());
  const size = max.sub(min);
  const inertia = new Vector3(size.y ** 2 + size.z ** 2, size.x ** 2 + size.z ** 2, size.x ** 2 + size.y ** 2).divideScalar(11).addScalar(2e-5);
  return { points, center, inner: Math.min(size.x, size.y, size.z) / 2, outer: Math.max(...lengths), inertia };
}

interface Touch {
  arm: Vector3;
  normal: Vector3;
  depth: number;
  bounce: number;
  /** Bisher in diesem Schritt übertragener Stoß */
  push: number;
}

const r = new Vector3();
const u = new Vector3();
const w = new Vector3();
const t = new Vector3();
const s = new Vector3();
const spin = new Quaternion();
const turn = new Matrix3();
const back = new Matrix3();
const diagonal = new Matrix3();

export class Body {
  readonly position = new Vector3();
  readonly quaternion = new Quaternion();
  readonly velocity = new Vector3();
  readonly spin = new Vector3();
  readonly shape: Shape;
  readonly mass: number;
  asleep = false;
  /** Härtester Aufprall seit der letzten Abfrage: Änderung der Geschwindigkeit in m/s */
  impact = 0;
  friction = 0.55;
  bounce = 0.12;
  /** Bremst das Rollen (je Sekunde) */
  drag = 0.6;
  private calm = 0;
  private slow = 0;
  private readonly inverse = new Matrix3();
  private readonly touches: Touch[] = [];
  private readonly spare: Touch[] = [];
  /** Boden unter jedem Punkt, einmal je Bild abgetastet */
  private readonly floors: Float32Array;
  private level = 0;

  constructor(shape: Shape, mass: number) {
    this.shape = shape;
    this.mass = mass;
    this.floors = new Float32Array(shape.points.length);
  }

  /** Stellt den Körper mit dem Fußpunkt seines Modells an eine Stelle. */
  place(foot: Vector3, quaternion: Quaternion): void {
    this.quaternion.copy(quaternion);
    this.position.copy(this.shape.center).applyQuaternion(quaternion).add(foot);
  }

  /** Fußpunkt des Modells in der Welt */
  foot(target: Vector3): Vector3 {
    return target.copy(this.shape.center).negate().applyQuaternion(this.quaternion).add(this.position);
  }

  wake(): void {
    this.asleep = false;
    this.calm = this.slow = 0;
  }

  /** Stoß in kg m/s an einem Punkt der Welt */
  hit(impulse: Vector3, at: Vector3): void {
    this.wake();
    this.orient();
    this.apply(impulse, r.subVectors(at, this.position));
  }

  /** Geschwindigkeit an einem Punkt, vom Schwerpunkt aus */
  speedAt(arm: Vector3, target: Vector3): Vector3 {
    return target.crossVectors(this.spin, arm).add(this.velocity);
  }

  /** Einmal je Bild vor den Rechenschritten: tastet den Boden ab. */
  sense({ floor }: Surroundings): void {
    const { points } = this.shape;
    const { x, y, z } = this.position;
    this.level = floor(x, z, y + 0.01);
    // Weit in der Luft lohnt das Abtasten nicht.
    const near = y - this.shape.outer - this.level < 0.05 + Math.max(0, -this.velocity.y) * 0.05;
    for (const [i, point] of points.entries()) {
      if (!near) {
        this.floors[i] = this.level;
        continue;
      }
      r.copy(point).applyQuaternion(this.quaternion).add(this.position);
      // Von knapp über dem Punkt nach unten; steckt er schon im Boden, gilt die Höhe des Schwerpunkts.
      this.floors[i] = floor(r.x, r.z, Math.max(r.y + 0.03, Math.min(y, r.y + 0.12)));
    }
  }

  step(world: Surroundings, dt = STEP): void {
    if (this.asleep) return;
    const { position, velocity, shape } = this;
    velocity.y -= GRAVITY * dt;
    this.orient();
    this.collect(world);
    for (let k = 0; k < ROUNDS; k++) for (const touch of this.touches) this.solve(touch);
    const hard = world.hardness?.(position.x, position.y, position.z) ?? 1;
    let push = 0;
    let deepest = 0;
    for (const touch of this.touches) {
      push = Math.max(push, touch.push);
      deepest = Math.max(deepest, touch.depth);
      if (touch.depth > SLOP) position.addScaledVector(touch.normal, ((touch.depth - SLOP) * PUSH_OUT) / this.touches.length);
    }
    this.impact = Math.max(this.impact, (push / this.mass) * hard);
    if (this.touches.length > 0) {
      const slow = Math.exp(-this.drag * dt);
      this.spin.multiplyScalar(slow);
      velocity.x *= slow;
      velocity.z *= slow;
      if (deepest > 0.03) position.y += 0.004;
    }
    const wall = world.wall?.(position, shape.inner + 0.02);
    if (wall && wall.distance < shape.inner) {
      position.addScaledVector(wall.normal, shape.inner - wall.distance);
      const into = velocity.dot(wall.normal);
      if (into < 0) {
        velocity.addScaledVector(wall.normal, -into * 1.25);
        this.impact = Math.max(this.impact, -into * 0.8);
      }
    }
    position.addScaledVector(velocity, dt);
    this.spin.clampLength(0, 28);
    const angle = this.spin.length() * dt;
    if (angle > 1e-7) this.quaternion.premultiply(spin.setFromAxisAngle(u.copy(this.spin).normalize(), angle)).normalize();
    this.rest(dt);
  }

  private rest(dt: number): void {
    const [v, a] = [this.velocity.length(), this.spin.length()];
    const quiet = this.touches.length > 0 && v < CALM.speed + GRAVITY * dt && a < CALM.spin;
    this.calm = quiet ? this.calm + dt : 0;
    this.slow = this.touches.length > 0 && v < 0.2 && a < 2 ? this.slow + dt : 0;
    if (this.calm < CALM.time && this.slow < PATIENCE) return;
    this.asleep = true;
    this.velocity.set(0, 0, 0);
    this.spin.set(0, 0, 0);
  }

  /** Trägheit in der Lage von jetzt */
  private orient(): void {
    const { inertia } = this.shape;
    const { x, y, z, w: q } = this.quaternion;
    turn.set(1 - 2 * (y * y + z * z), 2 * (x * y - z * q), 2 * (x * z + y * q), 2 * (x * y + z * q), 1 - 2 * (x * x + z * z), 2 * (y * z - x * q), 2 * (x * z - y * q), 2 * (y * z + x * q), 1 - 2 * (x * x + y * y));
    diagonal.set(1 / (inertia.x * this.mass), 0, 0, 0, 1 / (inertia.y * this.mass), 0, 0, 0, 1 / (inertia.z * this.mass));
    this.inverse.copy(turn).multiply(diagonal).multiply(back.copy(turn).transpose());
  }

  private collect(world: Surroundings): void {
    this.spare.push(...this.touches);
    this.touches.length = 0;
    for (const [i, point] of this.shape.points.entries()) {
      r.copy(point).applyQuaternion(this.quaternion);
      const depth = this.floors[i]! - (this.position.y + r.y);
      if (depth < 0) continue;
      const touch = this.spare.pop() ?? { arm: new Vector3(), normal: new Vector3(), depth: 0, bounce: 0, push: 0 };
      touch.arm.copy(r);
      if (world.normal && this.floors[i]! - this.level < 0.05) world.normal(this.position.x + r.x, this.position.z + r.z, touch.normal);
      else touch.normal.set(0, 1, 0);
      touch.depth = depth;
      touch.push = 0;
      const into = this.speedAt(touch.arm, u).dot(touch.normal);
      touch.bounce = into < -BOUNCE_FROM ? -into * this.bounce : 0;
      this.touches.push(touch);
    }
  }

  private solve(touch: Touch): void {
    const { arm, normal } = touch;
    this.speedAt(arm, u);
    const into = u.dot(normal);
    const wanted = (touch.bounce - into) / this.give(arm, normal);
    const before = touch.push;
    touch.push = Math.max(0, before + wanted);
    this.apply(w.copy(normal).multiplyScalar(touch.push - before), arm);
    // Reibung quer dazu, höchstens so viel, wie der Druck hergibt
    this.speedAt(arm, u);
    t.copy(u).addScaledVector(normal, -u.dot(normal));
    const slide = t.length();
    if (slide < 1e-5) return;
    t.divideScalar(slide);
    const grip = Math.min(slide / this.give(arm, t), this.friction * Math.max(0, touch.push - before * 0.5));
    this.apply(w.copy(t).multiplyScalar(-grip), arm);
  }

  /** So stark weicht ein Punkt einem Stoß in diese Richtung aus (1/kg). */
  private give(arm: Vector3, direction: Vector3): number {
    s.crossVectors(arm, direction).applyMatrix3(this.inverse).cross(arm);
    return 1 / this.mass + s.dot(direction);
  }

  private apply(impulse: Vector3, arm: Vector3): void {
    this.velocity.addScaledVector(impulse, 1 / this.mass);
    this.spin.add(s.crossVectors(arm, impulse).applyMatrix3(this.inverse));
  }
}

const gap = new Vector3();
const point = new Vector3();

/**
 * Etwas Unverrückbares, meist die Katze, schiebt den Körper vor sich her: eine Kugel mit Tempo. Liefert die Stärke in m/s, 0 ohne Berührung.
 */
export function shove(body: Body, center: Vector3, radius: number, velocity: Vector3): number {
  gap.subVectors(body.position, center);
  const { inner, outer } = body.shape;
  const across = Math.hypot(gap.x, gap.z);
  // Aufrecht ist ein Topf höher als breit: waagrecht zählt die schmale Seite.
  const reach = radius + inner * 0.95;
  if (across > reach || Math.abs(gap.y) > radius + outer) return 0;
  if (across < 1e-4) gap.set(velocity.x || 1, 0, velocity.z);
  gap.setY(0).normalize();
  body.wake();
  body.position.addScaledVector(gap, Math.min(0.03, (reach - across) * 0.5));
  point.copy(body.position).addScaledVector(gap, -inner);
  point.y = Math.min(body.position.y + outer * 0.6, Math.max(body.position.y - outer * 0.3, center.y));
  r.subVectors(point, body.position);
  const into = velocity.dot(gap) - body.speedAt(r, u).dot(gap);
  if (into <= 0) return 0;
  body.hit(w.copy(gap).multiplyScalar(into * body.mass * 0.75).clone(), point);
  return into;
}

/** Zwei Körper stoßen aneinander, als Kugeln gerechnet. */
export function bump(a: Body, b: Body): void {
  gap.subVectors(b.position, a.position);
  const reach = (a.shape.inner + b.shape.inner) * 0.95;
  const distance = gap.length();
  if (distance > reach || distance < 1e-5) return;
  gap.divideScalar(distance);
  const into = a.velocity.dot(gap) - b.velocity.dot(gap);
  const share = b.mass / (a.mass + b.mass);
  a.position.addScaledVector(gap, -(reach - distance) * share * 0.5);
  b.position.addScaledVector(gap, (reach - distance) * (1 - share) * 0.5);
  if (into <= 0.02) return;
  const push = (into * 1.15) / (1 / a.mass + 1 / b.mass);
  a.velocity.addScaledVector(gap, -push / a.mass);
  b.velocity.addScaledVector(gap, push / b.mass);
  a.impact = Math.max(a.impact, push / a.mass);
  b.impact = Math.max(b.impact, push / b.mass);
  a.wake();
  b.wake();
}
