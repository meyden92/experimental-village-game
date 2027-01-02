import * as THREE from 'three/webgpu';
import type { Ground } from '../world/terrain.ts';
import { groundNormal, WALKABLE_NY, type Colliders } from './collision.ts';
import { findLedges, Hang, type Ledge } from './ledge.ts';

/** Alle Maße in Metern und Sekunden. */
export const SPEED = { sneak: 0.6, walk: 2.2, run: 6.5, low: 1.4, perch: 1.6, perchRun: 3, swim: 0.75, swimRun: 1.1 };
/** Aus dem Stand geht die Katze erst ein Stück, bevor sie trabt. */
const ACCEL = { start: 3.8, stroll: 1, trot: 1.6, run: 6.5, brake: 6.5, air: 6 };
/** Höchste Drehrate in rad/s. Je schneller die Katze läuft, desto weiter wird der Bogen: `grip` ist die größte Querbeschleunigung in m/s². */
const TURN = { rate: 3.4, grip: 14, air: 4, ease: 7.5, push: 28 };
/** Drehen, wenn die Katze geführt wird, siehe Intent.guide */
const GUIDE_TURN = { ease: 7, rate: 3 };
/** Aus den Augen der Katze schaut der Körper immer dorthin, wohin der Spieler schaut. Seitwärts und rückwärts geht sie langsamer. */
const FACE = { ease: 18, rate: 9, side: 0.75, back: 0.55, /** Wer rennt, ändert die Richtung nicht auf der Stelle (m/s²) */ grip: 14 };
const GRAVITY = 13;
const MAX_FALL = 18;
/** Freier Sprung ohne erkanntes Ziel, rund 0,7 m hoch */
const HOP = { up: 4.2, forward: 1.5 };
/** Gezielter Sprung auf eine Kante oder über eine Lücke */
const LEAP = { up: 1.7, down: 0.9, reach: 1.3, runReach: 2.3, gapReach: 2.2, clearance: 0.14, inset: 0.14 };
/** Satz auf eine Maus: Die Vorderpfoten kommen `paws` vor der Körpermitte auf. */
const POUNCE = { paws: 0.17, arc: 0.05, rise: 0.05, up: 0.3, down: 2.2 };
/** Großer Satz mit Ziel, siehe CatMotion.aim. `quick` ist die volle Kraft eines kurzen Drucks auf die Taste, bis zu `land` Höhe landet die Katze gleich auf den Pfoten, darüber zieht sie sich hoch. */
const SPRING = {
  up: [1.7, 3.3], reach: [1.7, 3.7], quick: 2.3, land: 1.45, down: 6, back: 0.9,
  /** Weniger Weite je Meter Höhe */
  steep: 0.5,
  /** Richtungen neben der gewünschten, in rad */
  turns: [0, 0.14, -0.14, 0.3, -0.3],
  /** Was das Ziel vom Blick trennt: je rad zur Seite, je rad nach oben oder unten, schmale Simse, und ab wann nichts mehr passt */
  aside: 1.1, apart: 0.5, narrow: 0.2, most: 0.75,
  /** Ohne Kante: kürzester Satz und Schritt der Suche zurück */
  least: 0.9, retreat: 0.15,
};
/** Im Flug greift sie nach einer Kante in dieser Höhe über den Pfoten. */
const CATCH = { low: 0.26, high: 0.5, reach: 0.3, rising: 2, every: 4 };
const CLIMB = { up: 1.1, down: 0.9, side: 0.7, reach: 0.6, hold: 0.105, search: 0.3, mantle: 0.75 };
/** Stufen bis zu dieser Höhe läuft die Katze ohne Sprung hinauf und hinunter. */
const STEP_HEIGHT = 0.24;
const JUMP_BUFFER = 0.15;
const COYOTE = 0.1;
/** So lange quer drücken, bis die Katze von einem schmalen Grat herunterspringt */
const PERCH_LEAVE = 0.3;
/** Kürzer als jeder Körperradius, damit keine dünne Wand übersprungen wird. */
const MAX_MOVE = 0.03;

interface Shape {
  /** Höhe der Körpermitte über den Pfoten */
  center: number;
  radius: number;
}
const STAND: Shape = { center: 0.2, radius: 0.085 };
const CROUCH: Shape = { center: 0.125, radius: 0.06 };
/** Im Sprung sind die Beine angezogen. */
const TUCKED: Shape = { center: 0.17, radius: 0.06 };
const FRONT = 0.15;
const HIND = -0.12;
/** Zulässige Überlappung durch Rundung */
const SKIN = 0.004;

const UP = new THREE.Vector3(0, 1, 0);

export interface World {
  readonly ground: Ground;
  readonly colliders: Colliders;
}

export interface Intent {
  /** Wunschrichtung in Weltachsen, Länge 0 bis 1 */
  x: number;
  z: number;
  run: boolean;
  sneak: boolean;
  /** Nur in dem Schritt wahr, in dem gedrückt wurde */
  jump: boolean;
  /** Ziel des Sprungs, etwa eine Maus */
  prey?: { x: number; z: number } | null;
  /** Die Katze geht von selbst an diese Stelle, auch seitwärts, etwa um sich an einem Pfosten zu reiben. */
  guide?: Guide | null;
  /** Blick des Spielers aus den Augen der Katze: Der Körper folgt ihm, gelaufen wird auch seitwärts und rückwärts. */
  face?: number;
  /** Ziel aus `CatMotion.aim`, gilt zusammen mit `jump` */
  spring?: Spring | null;
}

/** Wohin der Spieler beim Ausholen zielt */
export interface Aim {
  heading: number;
  /** Auge der Kamera und Neigung ihres Blicks, nach oben positiv */
  eye: THREE.Vector3;
  rise: number;
  /** 0 bis 1 */
  power: number;
}

/** Ein großer Satz, der sicher frei ist */
export interface Spring {
  landing: THREE.Vector3;
  /** Neigung der Fläche dort */
  normal: THREE.Vector3;
  /** Oben zieht sie sich an dieser Kante hoch. */
  ledge: Ledge | null;
  /** 0 bis 1 */
  effort: number;
  leap: Leap;
}

export interface Guide {
  x: number;
  z: number;
  yaw: number;
  /** m/s */
  speed: number;
}

export type Mode = 'ground' | 'air' | 'leap' | 'climb' | 'hang';

export interface Leap {
  from: THREE.Vector3;
  to: THREE.Vector3;
  apex: number;
  timeUp: number;
  duration: number;
  /** Form der Vorwärtsbewegung: größer als 1 steigt erst und geht dann vor */
  ease: number;
  time: number;
  speedAfter: number;
  then: 'ground' | 'climb' | 'hang';
  ledge?: Ledge;
  effort?: number;
}

interface Support {
  y: number;
  normal: THREE.Vector3;
  terrain: boolean;
}

interface Perch {
  /** Längsrichtung des Grats, null auf einer Pfostenspitze */
  axis: { x: number; z: number } | null;
  /** Abstand zur Gratmitte */
  offset: { x: number; z: number };
}

const RING_SAMPLES = 24;
const RING_RADIUS = 0.12;

const clamp = THREE.MathUtils.clamp;
const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

function approach(value: number, target: number, step: number): number {
  return value < target ? Math.min(value + step, target) : Math.max(value - step, target);
}

/**
 * Bewegung der Katze ohne Bild und Eingabegeräte. Immer mit festem Zeitschritt aufrufen.
 *
 * Fest ist nur eine Kugel in der Körpermitte: Sie steckt nie in einem Hindernis, notfalls
 * bleibt die Katze an der letzten freien Stelle. Kopf und Hinterteil schieben die Katze von
 * Wänden weg, geben in der Enge aber nach. So kann sie sich überall umdrehen.
 */
export class CatMotion {
  readonly position = new THREE.Vector3();
  /** Blickrichtung (sin yaw, 0, cos yaw) */
  yaw = 0;
  mode: Mode = 'ground';
  /** Tatsächliches Tempo über dem Boden oder an der Wand */
  speed = 0;
  verticalSpeed = 0;
  /** Änderung der Blickrichtung in rad/s */
  yawRate = 0;
  /** So schnell dreht sich die Katze gerade am Boden */
  private turn = 0;
  low = false;
  /** Fläche unter den Pfoten, beim Klettern die Wand */
  readonly surfaceNormal = new THREE.Vector3(0, 1, 0);
  /** Aufprall der letzten Landung in m/s */
  impact = 0;
  perch: Perch | null = null;

  private readonly world: World;
  private scale = 1;
  private stand = STAND;
  private crouch = CROUCH;
  private tucked = TUCKED;
  private readonly drift = new THREE.Vector3();
  private pace = 0;
  /** Laufrichtung. Nur mit `Intent.face` eine andere als die Blickrichtung. */
  private course = 0;
  private jumpWish = 0;
  private airTime = 0;
  private wedged = 0;
  private perchPush = 0;
  /** So weit ist die Katze vor einer Stufe schon angehoben. */
  private lift = 0;
  private leap: Leap | null = null;
  private hang: Hang | null = null;
  private ticks = 0;

  constructor(world: World) {
    this.world = world;
  }

  /** Setzt die Katze auf den Boden bei x, z oder auf die nächste freie Stelle darum herum. */
  place(x: number, z: number, yaw: number): void {
    this.position.set(x, this.world.ground.heightAt(x, z), z);
    this.yaw = this.course = yaw;
    this.mode = 'ground';
    this.low = false;
    this.leap = this.hang = null;
    this.pace = this.speed = this.verticalSpeed = this.yawRate = this.turn = 0;
    if (!this.fits(this.position, this.stand) || this.enclosed(this.position)) this.rescue();
  }

  step(dt: number, intent: Intent): void {
    const before = this.position.clone();
    const yawBefore = this.yaw;
    this.jumpWish = intent.jump ? JUMP_BUFFER : Math.max(0, this.jumpWish - dt);

    if (this.mode === 'leap') this.stepLeap(dt);
    else if (this.mode === 'hang') this.stepHang(dt);
    else {
      // Etwa ein nachgeladenes Gebäude steht plötzlich an dieser Stelle.
      if (!this.fits(this.position, this.shape)) this.rescue();
      if (this.mode === 'ground') this.stepGround(dt, intent);
      else if (this.mode === 'air') this.stepAir(dt, intent);
      else this.stepClimb(dt, intent);
    }

    const moved = this.position.clone().sub(before);
    this.speed = this.mode === 'climb' ? moved.length() / dt : Math.hypot(moved.x, moved.z) / dt;
    if (this.mode === 'leap' || this.mode === 'hang') this.verticalSpeed = moved.y / dt;
    this.yawRate = angleDiff(this.yaw, yawBefore) / dt;
  }

  /** Größe gegenüber der gebauten Katze. Tempo und Sprungkraft bleiben gleich, damit jeder Weg für jede Katze offen ist. */
  get size(): number {
    return this.scale;
  }

  set size(value: number) {
    this.scale = value;
    const grow = ({ center, radius }: Shape, by: number): Shape => ({ center: center * by, radius: radius * by });
    this.stand = grow(STAND, value);
    this.tucked = grow(TUCKED, value);
    // Geduckt macht sich auch eine große Katze so flach, dass sie unter Tore und Autos passt.
    this.crouch = grow(CROUCH, Math.min(1, value));
  }

  /** Mitte des festen Körpers */
  center(target: THREE.Vector3): THREE.Vector3 {
    return target.copy(this.position).addScaledVector(UP, this.shape.center);
  }

  /** Laufrichtung in der Ebene */
  get heading(): number {
    return this.course;
  }

  get radius(): number {
    return this.shape.radius;
  }

  private get shape(): Shape {
    return this.low ? this.crouch : this.stand;
  }

  // ---------------------------------------------------------------- Boden

  private stepGround(dt: number, intent: Intent): void {
    this.verticalSpeed = 0;
    this.airTime = 0;
    if (intent.guide) return this.follow(dt, intent.guide);
    let { x: wx, z: wz } = intent;
    let wish = Math.min(1, Math.hypot(wx, wz));

    if (this.jumpWish > 0 && intent.prey) {
      const pounce = this.findPounce(intent.prey);
      if (pounce) {
        this.jumpWish = 0;
        return void this.startLeap(pounce);
      }
    }
    if (this.jumpWish > 0 && intent.spring && this.launch(intent.spring)) return;
    if (this.jumpWish > 0 && this.jump(wx, wz)) return;

    let limit = intent.sneak ? SPEED.sneak : intent.run ? SPEED.run : SPEED.walk;
    if (this.low && !intent.sneak) limit = Math.min(limit, SPEED.low);
    if (this.swimming) limit = intent.run ? SPEED.swimRun : SPEED.swim;

    // Auf Zaun und Mauer: der Länge nach laufen, quer erst nach kurzem Halten hinunter.
    this.drift.set(0, 0, 0);
    this.perch = this.lift > 0.01 ? null : this.findPerch();
    if (this.perch) {
      limit = Math.min(limit, intent.run ? SPEED.perchRun : SPEED.perch);
      const { axis, offset } = this.perch;
      const along = axis ? (wx * axis.x + wz * axis.z) / (wish || 1) : 0;
      if (wish > 0 && axis && Math.abs(along) > 0.7) {
        wx = axis.x * Math.sign(along) * wish;
        wz = axis.z * Math.sign(along) * wish;
        this.perchPush = 0;
      } else if (wish > 0 && this.perchPush < PERCH_LEAVE) {
        this.perchPush += dt;
        this.pace = 0;
        limit = 0;
      } else if (wish === 0) this.perchPush = 0;
      if (this.perchPush < PERCH_LEAVE) {
        this.drift.set(offset.x, 0, offset.z).multiplyScalar(8).clampLength(0, 0.5);
      }
    } else this.perchPush = 0;

    let target = 0;
    if (intent.face !== undefined) {
      this.turn = clamp(angleDiff(intent.face, this.yaw) * FACE.ease, -FACE.rate, FACE.rate);
      this.yaw += this.turn * dt;
      this.glide(wx, wz, limit, intent.run, dt);
    } else if (wish > 0) {
      const diff = angleDiff(Math.atan2(wx, wz), this.yaw);
      const rate = Math.min(TURN.rate, TURN.grip / Math.max(0.1, this.pace));
      this.turn = approach(this.turn, clamp(diff * TURN.ease, -rate, rate), TURN.push * dt);
      // Stark abgewandt dreht sich die Katze erst um.
      target = limit * wish * Math.max(0.05, Math.cos(diff));
    } else this.turn = approach(this.turn, 0, TURN.push * dt);
    if (intent.face === undefined) {
      this.yaw += this.turn * dt;
      this.pace = approach(this.pace, target, (target > this.pace ? this.push(intent.run) : ACCEL.brake) * dt);
      this.course = this.yaw;
    }

    this.updateStance(intent.sneak);

    const fx = Math.sin(this.course);
    const fz = Math.cos(this.course);
    // Bergauf zählt die Strecke auf der Fläche, nicht auf der Karte.
    const slope = -(this.surfaceNormal.x * fx + this.surfaceNormal.z * fz) / this.surfaceNormal.y;
    const flat = this.pace / Math.hypot(1, slope);
    const vx = fx * flat + this.drift.x;
    const vz = fz * flat + this.drift.z;
    const steps = Math.max(1, Math.ceil((Math.hypot(vx, vz) * dt) / MAX_MOVE));
    const start = this.position.clone();
    for (let i = 0; i < steps; i++) {
      if (!this.walk((vx * dt) / steps, (vz * dt) / steps, wish > 0 && flat > 0)) break;
    }
    if (this.mode !== 'ground') return;

    // Vor einer Wand nicht mit vollem Tempo weiterschieben.
    const real = Math.hypot(this.position.x - start.x, this.position.z - start.z) / dt;
    if (real < flat * 0.6) this.pace = Math.max(real, Math.min(this.pace, 0.5));
  }

  private push(run: boolean): number {
    return run ? ACCEL.run : this.pace < ACCEL.stroll ? ACCEL.start : ACCEL.trot;
  }

  /** Ändert Tempo und Laufrichtung, ohne dass sich der Körper dafür dreht. */
  private glide(wx: number, wz: number, limit: number, run: boolean, dt: number): void {
    const wish = Math.min(1, Math.hypot(wx, wz));
    const ahead = wish > 0 ? Math.cos(angleDiff(Math.atan2(wx, wz), this.yaw)) : 0;
    const top = Math.min(limit, ahead > 0.3 ? limit : SPEED.walk) * (ahead >= 0 ? THREE.MathUtils.lerp(FACE.side, 1, ahead) : THREE.MathUtils.lerp(FACE.side, FACE.back, -ahead));
    const [x, z] = [Math.sin(this.course) * this.pace, Math.cos(this.course) * this.pace];
    const [dx, dz] = [wx * top - x, wz * top - z];
    const off = Math.hypot(dx, dz);
    if (off < 1e-6) return;
    // Schneller werden wie sonst auch, quer dazu greifen die Pfoten fester.
    const speeding = clamp((dx * wx + dz * wz) / (off * Math.max(wish, 1e-6)), 0, 1);
    const rate = wish > 0 ? THREE.MathUtils.lerp(FACE.grip, this.push(run), speeding) : ACCEL.brake;
    const part = Math.min(1, (rate * dt) / off);
    const [nx, nz] = [x + dx * part, z + dz * part];
    this.pace = Math.hypot(nx, nz);
    if (this.pace > 1e-4) this.course = Math.atan2(nx, nz);
  }

  private follow(dt: number, { x, z, yaw, speed }: Guide): void {
    this.pace = this.turn = 0;
    this.perch = null;
    this.yaw += clamp(angleDiff(yaw, this.yaw) * GUIDE_TURN.ease, -GUIDE_TURN.rate, GUIDE_TURN.rate) * dt;
    this.course = this.yaw;
    this.updateStance(false);
    this.drift.set(x - this.position.x, 0, z - this.position.z).multiplyScalar(1 / dt).clampLength(0, speed);
    this.walk(this.drift.x * dt, this.drift.z * dt, true);
  }

  /** Ein kleiner Schritt am Boden. false, wenn es nicht weitergeht oder die Katze fällt. */
  private walk(dx: number, dz: number, moving: boolean): boolean {
    const next = this.position.clone();
    next.x += dx;
    next.z += dz;
    this.yieldToWalls(next);
    if (!this.pushOutFlat(next)) return false;

    const support = this.findSupport(next.x, next.z, next.y + this.shape.center, next.y - STEP_HEIGHT);
    if (!support) {
      this.position.copy(next);
      this.fall(0);
      return false;
    }
    // Beim Hinabsteigen bleibt die Katze oben, bis der Körper an der Stufenkante vorbei ist.
    const heights = [moving ? this.stepAhead(next.setY(support.y), support) : support.y, support.y, this.position.y];
    const free = heights.find((y) => this.fits(next.setY(y), this.shape));
    if (free === undefined) return false;
    this.position.copy(next);
    this.lift = next.y - support.y;
    this.surfaceNormal.copy(support.normal);
    return true;
  }

  /** Hebt die Katze an, bevor sie an eine Stufe stößt. */
  private stepAhead(at: THREE.Vector3, support: Support): number {
    let height = support.y;
    const probe = new THREE.Vector3();
    for (const reach of [0.12, 0.18, 0.24, 0.3]) {
      probe.set(at.x + Math.sin(this.course) * reach, 0, at.z + Math.cos(this.course) * reach);
      for (const { y, normal } of this.world.colliders.surfacesBelow(
        probe.x,
        probe.z,
        support.y + STEP_HEIGHT,
        support.y + 0.02,
      )) {
        if (normal.y < WALKABLE_NY) continue;
        // Schrägen zählen nicht: Ihre Ebene geht schon durch die Pfoten.
        const rise = y + (normal.x * (probe.x - at.x) + normal.z * (probe.z - at.z)) / normal.y - support.y;
        probe.y = y;
        if (rise <= 0 || !this.fits(probe, this.shape)) continue;
        height = Math.max(height, support.y + Math.min(rise, STEP_HEIGHT) * clamp((0.34 - reach) / 0.1, 0, 1));
        break;
      }
    }
    return height;
  }

  /** Im tiefen Wasser. Auf Stegen und Brücken darüber nicht. */
  get swimming(): boolean {
    const { x, y, z } = this.position;
    const { ground } = this.world;
    return this.mode === 'ground' && !!ground.swimsAt?.(x, z) && Math.abs(y - ground.heightAt(x, z)) < 0.06;
  }

  /** Duckt sich von selbst, wo nur eine geduckte Katze durchpasst. */
  private updateStance(sneak: boolean): void {
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const probe = new THREE.Vector3();
    let low = sneak;
    for (const reach of [HIND, 0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3]) {
      if (low) break;
      probe.copy(this.position);
      probe.x += fx * reach * this.size;
      probe.z += fz * reach * this.size;
      if (this.fits(probe, this.stand)) continue;
      // Geht es auch geduckt nicht weiter, ist dort eine Wand und kein Durchschlupf.
      if (this.fits(probe, this.crouch)) low = true;
      else if (reach >= 0) break;
    }
    if (!low && this.low && !this.fits(this.position, this.stand)) return;
    if (low && !this.low && !this.fits(this.position, this.crouch)) return;
    this.low = low;
  }

  /** Prüft auf einem Ring um die Katze, ob sie auf etwas Schmalem steht. */
  private findPerch(): Perch | null {
    const { x, y, z } = this.position;
    const n = this.surfaceNormal;
    if (y - this.world.ground.heightAt(x, z) < 0.15) return null;
    let count = 0;
    let xx = 0;
    let xz = 0;
    let zz = 0;
    let mx = 0;
    let mz = 0;
    for (let i = 0; i < RING_SAMPLES; i++) {
      const angle = (i / RING_SAMPLES) * Math.PI * 2;
      const dx = Math.sin(angle) * RING_RADIUS;
      const dz = Math.cos(angle) * RING_RADIUS;
      const level = y - (n.x * dx + n.z * dz) / n.y;
      const hits = this.world.colliders.surfacesBelow(x + dx, z + dz, level + 0.06, level - 0.06);
      if (!hits.some((h) => h.normal.y >= WALKABLE_NY)) continue;
      count++;
      xx += dx * dx;
      xz += dx * dz;
      zz += dz * dz;
      mx += dx;
      mz += dz;
    }
    if (count === 0) return { axis: null, offset: { x: 0, z: 0 } };
    if (count > RING_SAMPLES * 0.7) return null;
    const angle = 0.5 * Math.atan2(2 * xz, xx - zz);
    const axis = { x: Math.cos(angle), z: Math.sin(angle) };
    const spread = Math.hypot(xx - zz, 2 * xz);
    if ((xx + zz - spread) / (xx + zz + spread) > 0.35) return null;
    const across = (-axis.z * mx + axis.x * mz) / count;
    return { axis, offset: { x: -axis.z * across, z: axis.x * across } };
  }

  // ---------------------------------------------------------------- Luft

  private fall(vertical: number): void {
    const speed = this.pace;
    this.mode = 'air';
    this.airTime = 0;
    this.wedged = 0;
    this.verticalSpeed = vertical;
    this.perch = null;
    this.drift.set(Math.sin(this.course) * speed, 0, Math.cos(this.course) * speed);
  }

  private stepAir(dt: number, intent: Intent): void {
    this.airTime += dt;
    const mayJump = (this.airTime < COYOTE && this.verticalSpeed <= 0) || this.wedged > 0.1;
    if (this.jumpWish > 0 && mayJump && this.jump(intent.x, intent.z)) return;

    const wish = Math.min(1, Math.hypot(intent.x, intent.z));
    if (wish > 0.5 && this.verticalSpeed < CATCH.rising && this.ticks++ % CATCH.every === 0 && this.catchLedge(Math.atan2(intent.x, intent.z))) return;
    if (wish > 0) {
      if (intent.face === undefined) this.yaw += clamp(angleDiff(Math.atan2(intent.x, intent.z), this.yaw), -TURN.air * dt, TURN.air * dt);
      const cap = Math.max(SPEED.walk, Math.hypot(this.drift.x, this.drift.z));
      this.drift.x += intent.x * ACCEL.air * dt;
      this.drift.z += intent.z * ACCEL.air * dt;
      this.drift.clampLength(0, cap);
    }
    if (intent.face !== undefined) this.yaw += clamp(angleDiff(intent.face, this.yaw) * FACE.ease, -FACE.rate, FACE.rate) * dt;
    if (this.low && this.fits(this.position, this.stand)) this.low = false;
    this.verticalSpeed = Math.max(this.verticalSpeed - GRAVITY * dt, -MAX_FALL);

    const velocity = new THREE.Vector3(this.drift.x, this.verticalSpeed, this.drift.z);
    const steps = Math.max(1, Math.ceil((velocity.length() * dt) / MAX_MOVE));
    const startY = this.position.y;
    for (let i = 0; i < steps; i++) {
      const next = this.position.clone().addScaledVector(velocity, dt / steps);
      this.yieldToWalls(next);
      if (!this.pushOut(next, velocity)) {
        velocity.set(0, 0, 0);
        break;
      }
      if (velocity.y <= 0) {
        const support = this.findSupport(next.x, next.z, next.y + this.shape.center, next.y);
        if (support) {
          this.course = intent.face === undefined || Math.hypot(velocity.x, velocity.z) < 0.05 ? this.yaw : Math.atan2(velocity.x, velocity.z);
          const landed = next.clone().setY(support.y);
          if (this.fits(landed, this.shape)) return this.land(landed, support, -velocity.y);
        }
      }
      this.position.copy(next);
    }
    // In einer Rinne eingeklemmt: nicht weiter beschleunigen und Abspringen erlauben.
    const sinking = this.verticalSpeed < -0.5 && startY - this.position.y < 0.15 * dt;
    this.wedged = sinking ? this.wedged + dt : 0;
    this.drift.set(velocity.x, 0, velocity.z);
    this.verticalSpeed = sinking ? -1 : velocity.y;
  }

  private land(at: THREE.Vector3, support: Support, impact: number): void {
    this.position.copy(at);
    this.lift = 0;
    this.surfaceNormal.copy(support.normal);
    this.mode = 'ground';
    this.impact = impact;
    const forward = this.drift.x * Math.sin(this.course) + this.drift.z * Math.cos(this.course);
    // Aus großer Höhe federt die Katze erst ab.
    this.pace = Math.max(0, forward) * clamp(1.6 - impact / 10, 0.3, 1);
    this.verticalSpeed = 0;
    this.wedged = 0;
    this.perchPush = 0;
  }

  // ---------------------------------------------------------------- Sprung

  private jump(wx: number, wz: number): boolean {
    this.jumpWish = 0;
    const heading = Math.hypot(wx, wz) > 0.1 ? Math.atan2(wx, wz) : this.yaw;
    const reach = this.pace > 1 ? LEAP.runReach : LEAP.reach;
    for (const turn of [0, 0.22, -0.22, 0.45, -0.45]) {
      const leap = this.findLeap(heading + turn, reach);
      if (leap) return this.startLeap(leap);
    }
    const grab = this.findGrab(heading);
    if (grab) return this.startLeap(grab);
    const pull = this.findPull(heading, reach);
    if (pull) return this.startLeap(pull);

    // Aus dem Stand geht es dorthin, wohin gedrückt wird.
    if (this.pace < 0.1) this.course = heading;
    this.pace = Math.max(this.pace, Math.hypot(wx, wz) * HOP.forward);
    this.fall(HOP.up);
    this.airTime = COYOTE;
    return true;
  }

  private startLeap(leap: Leap): boolean {
    this.leap = leap;
    this.lift = 0;
    this.mode = 'leap';
    this.perch = null;
    this.low = false;
    if (leap.ledge) this.yaw = this.course = Math.atan2(-leap.ledge.outward.x, -leap.ledge.outward.z);
    else if (Math.hypot(leap.to.x - leap.from.x, leap.to.z - leap.from.z) > 0.05) {
      this.yaw = this.course = Math.atan2(leap.to.x - leap.from.x, leap.to.z - leap.from.z);
    }
    return true;
  }

  private stepLeap(dt: number): void {
    const leap = this.leap!;
    leap.time = Math.min(leap.time + dt, leap.duration);
    leapPoint(leap, leap.time, this.position);
    if (leap.time < leap.duration) return;

    this.leap = null;
    this.mode = leap.then;
    this.verticalSpeed = 0;
    this.impact = GRAVITY * (leap.duration - leap.timeUp);
    if (leap.then === 'climb') return;
    if (leap.then === 'hang') return this.grabLedge(leap.ledge!, leap.effort ?? 0);
    this.arrive(leap.speedAfter);
  }

  private arrive(speed: number): void {
    this.low = !this.fits(this.position, this.stand);
    this.pace = speed;
    const { x, y, z } = this.position;
    this.surfaceNormal.copy(this.findSupport(x, z, y + 0.1, y - 0.1)?.normal ?? UP);
    this.perchPush = 0;
    if (this.findPerch()) this.pace = 0;
  }

  // ---------------------------------------------------------------- Großer Satz und Hochziehen

  /**
   * Bestes Ziel für einen großen Satz aus dem Stand: eine Kante nahe am Blick, sonst eine Stelle weiter vorn, auch über
   * einen Graben oder vom Dach herunter. null, wenn kein Weg frei ist.
   */
  aim({ heading, eye, rise, power }: Aim): Spring | null {
    const { position: from, size } = this;
    if (this.mode !== 'ground' || this.swimming) return null;
    const { lerp } = THREE.MathUtils;
    const [up, reach] = [lerp(SPRING.up[0]!, SPRING.up[1]!, power), lerp(SPRING.reach[0]!, SPRING.reach[1]!, power)];
    const found: { ledge: Ledge; score: number; effort: number }[] = [];
    for (const turn of SPRING.turns) {
      const search = { from, heading: heading + turn, reach, back: SPRING.back, low: STEP_HEIGHT, high: up, size };
      for (const ledge of findLedges(this.world, search, (at) => this.fits(at, this.crouch))) {
        const { edge, depth } = ledge;
        const height = edge.y - from.y;
        const flat = Math.hypot(edge.x - from.x, edge.z - from.z);
        if (flat > reach - Math.max(0, height) * SPRING.steep) continue;
        const seen = Math.atan2(edge.y - eye.y, Math.hypot(edge.x - eye.x, edge.z - eye.z));
        const score = Math.abs(turn) * SPRING.aside + Math.abs(seen - rise) * SPRING.apart + (depth < 0.1 * size ? SPRING.narrow : 0) + flat * 0.03;
        if (score < SPRING.most) found.push({ ledge, score, effort: Math.max(height / SPRING.up[1]!, flat / SPRING.reach[1]!) });
      }
    }
    found.sort((a, b) => a.score - b.score);
    for (const { ledge, effort } of found.slice(0, 6)) {
      const leap = this.planLedge(ledge, effort);
      if (leap) return { landing: ledge.landing, normal: this.slopeAt(ledge.landing), ledge: leap.then === 'hang' ? ledge : null, effort, leap };
    }
    return this.aimAcross(heading, eye, rise, reach);
  }

  /** Weit nach vorn: bis dorthin, wo der Blick den Boden trifft. */
  private aimAcross(heading: number, eye: THREE.Vector3, rise: number, reach: number): Spring | null {
    const { position: from, world } = this;
    const [dx, dz] = [Math.sin(heading), Math.cos(heading)];
    const behind = (from.x - eye.x) * dx + (from.z - eye.z) * dz;
    const seen = rise < -0.02 ? (eye.y - from.y) / Math.tan(-rise) - behind : reach;
    for (let distance = clamp(seen, SPRING.least, reach); distance >= SPRING.least - 1e-6; distance -= SPRING.retreat) {
      const to = new THREE.Vector3(from.x + dx * distance, 0, from.z + dz * distance);
      const support = this.findSupport(to.x, to.z, from.y + STEP_HEIGHT, from.y - SPRING.down);
      if (!support || world.ground.swimsAt?.(to.x, to.z)) continue;
      to.y = support.y;
      if (!this.fits(to, this.crouch)) continue;
      const leap = this.planLeap(to, 0, 'ground');
      if (leap) return { landing: to, normal: support.normal, ledge: null, effort: distance / SPRING.reach[1]!, leap };
    }
    return null;
  }

  private slopeAt({ x, y, z }: THREE.Vector3): THREE.Vector3 {
    return this.findSupport(x, z, y + 0.1, y - 0.1)?.normal ?? UP;
  }

  /** Der Weg wird vom jetzigen Ort aus noch einmal geprüft. */
  private launch({ ledge, landing, effort }: Spring): boolean {
    const leap = ledge ? this.planHang(ledge, effort) : this.planLeap(landing.clone(), 0, 'ground');
    if (!leap) return false;
    this.jumpWish = 0;
    return this.startLeap(leap);
  }

  private planLedge(ledge: Ledge, effort: number): Leap | null {
    const direct = ledge.edge.y - this.position.y <= SPRING.land ? this.planLeap(ledge.landing.clone(), 0, 'ground') : null;
    return direct ?? this.planHang(ledge, effort);
  }

  /** Sprung, der mit den Vorderpfoten an der Kante endet. */
  private planHang(ledge: Ledge, effort: number): Leap | null {
    const { center } = this.stand;
    const start = Hang.start(ledge, center, this.size);
    if (start.y < this.position.y - 0.02 || !this.freePull(new Hang(ledge, start, center, this.size, effort))) return null;
    const leap = this.planLeap(start, 0, 'hang');
    return leap && { ...leap, ledge, effort };
  }

  private freePull(hang: Hang): boolean {
    const shape = { center: this.stand.center, radius: this.crouch.radius };
    const at = new THREE.Vector3();
    for (let i = 0; i < 14; i++) if (!this.fits(hang.at(i / 14, at), shape)) return false;
    return true;
  }

  /** Eine Mauer, die für einen gewöhnlichen Sprung etwas zu hoch ist */
  private findPull(heading: number, reach: number): Leap | null {
    const search = { from: this.position, heading, reach, back: 0, low: LEAP.up, high: SPRING.quick, size: this.size };
    for (const ledge of findLedges(this.world, search, (at) => this.fits(at, this.crouch))) {
      const leap = this.planHang(ledge, 0.4);
      if (leap) return leap;
    }
    return null;
  }

  /** Wer knapp zu kurz springt, bekommt die Kante noch zu fassen. */
  private catchLedge(heading: number): boolean {
    const { size } = this;
    const search = { from: this.position, heading, reach: CATCH.reach * size, back: 0, low: CATCH.low * size, high: CATCH.high * size, size };
    for (const ledge of findLedges(this.world, search, (at) => this.fits(at, this.crouch))) {
      if (!this.freePull(new Hang(ledge, this.position, this.shape.center, size, 0))) continue;
      this.grabLedge(ledge, 0);
      return true;
    }
    return false;
  }

  private grabLedge(ledge: Ledge, effort: number): void {
    this.hang = new Hang(ledge, this.position, this.stand.center, this.size, effort);
    this.mode = 'hang';
    this.low = false;
    this.pace = this.verticalSpeed = 0;
    this.surfaceNormal.copy(ledge.outward);
    this.yaw = this.course = Math.atan2(-ledge.outward.x, -ledge.outward.z);
  }

  private stepHang(dt: number): void {
    const hang = this.hang!;
    hang.time += dt;
    hang.at(hang.progress, this.position);
    if (hang.progress < 1) return;
    this.hang = null;
    this.mode = 'ground';
    this.verticalSpeed = this.impact = 0;
    this.arrive(0);
  }

  /** Die Kante, nach der sie greift. `grasp` wächst im Flug dorthin auf 1, danach zieht sie sich hoch (`pull` 0 bis 1). */
  get hold(): { ledge: Ledge; grasp: number; pull: number } | null {
    if (this.hang) return { ledge: this.hang.ledge, grasp: 1, pull: this.hang.progress };
    const { leap } = this;
    return leap?.ledge ? { ledge: leap.ledge, grasp: THREE.MathUtils.smoothstep(leap.time / leap.duration, 0.3, 1), pull: 0 } : null;
  }

  /** Sucht in einer Richtung die nächste Kante oder die andere Seite einer Lücke. */
  private findLeap(heading: number, reach: number): Leap | null {
    const { position: from, world } = this;
    const dx = Math.sin(heading);
    const dz = Math.cos(heading);
    const at = new THREE.Vector3();
    let gap = false;

    const surfacesAt = (distance: number) => {
      at.set(from.x + dx * distance, 0, from.z + dz * distance);
      const ground = world.ground.heightAt(at.x, at.z);
      const list = world.colliders
        .surfacesBelow(at.x, at.z, from.y + LEAP.up, Math.max(ground, from.y - LEAP.down))
        .filter((s) => s.normal.y >= WALKABLE_NY)
        .map((s) => ({ y: s.y, terrain: false }));
      return [...list, { y: ground, terrain: true }];
    };

    for (let distance = 0.12; distance <= Math.max(reach, LEAP.gapReach); distance += 0.05) {
      const surfaces = surfacesAt(distance);
      for (const { y, terrain } of surfaces) {
        const rise = y - from.y;
        const ledge = rise > STEP_HEIGHT && !terrain && distance <= reach;
        const across = gap && rise > (terrain ? -0.3 : -LEAP.down) && rise <= STEP_HEIGHT;
        if (!ledge && !across) continue;
        at.y = y;
        if (!this.fits(at, this.crouch)) continue;

        // Etwas hinter der Kante landen, auf einem schmalen Grat in dessen Mitte.
        let far = distance;
        let narrow = false;
        while (far - distance < LEAP.inset) {
          const more = surfacesAt(far + 0.02).find((s) => Math.abs(s.y - y) < 0.05 + (far - distance));
          at.y = more?.y ?? 0;
          if (!more || !this.fits(at, this.crouch)) {
            narrow = true;
            break;
          }
          far += 0.02;
        }
        const landing = narrow ? (distance + far) / 2 : far;
        const to = surfacesAt(landing).find((s) => Math.abs(s.y - y) < 0.05 + (far - distance));
        if (!to) continue;
        const speedAfter = narrow ? 0 : Math.min(this.pace, SPEED.walk);
        const target = new THREE.Vector3(from.x + dx * landing, to.y, from.z + dz * landing);
        const leap = this.planLeap(target, speedAfter, 'ground');
        if (leap) return leap;
      }
      // An einem steilen Hang liegt alles höher als eine Stufe, dann ist hier kein Boden für eine Lücke.
      const floor = surfaces.find((s) => s.y <= from.y + STEP_HEIGHT);
      if (floor && floor.y < from.y - 0.35) gap = true;
    }
    return null;
  }

  /** Sprung, der mit den Vorderpfoten auf der Beute endet */
  private findPounce(prey: { x: number; z: number }): Leap | null {
    const { x, y, z } = this.position;
    const [dx, dz] = [prey.x - x, prey.z - z];
    const distance = Math.hypot(dx, dz);
    const share = Math.max(0.06, distance - POUNCE.paws * this.size) / Math.max(distance, 1e-3);
    const to = new THREE.Vector3(x + dx * share, 0, z + dz * share);
    const support = this.findSupport(to.x, to.z, y + POUNCE.up, y - POUNCE.down);
    if (!support) return null;
    to.y = support.y;
    return this.fits(to, this.crouch) ? this.planLeap(to, 0, 'ground', POUNCE.arc + distance * POUNCE.rise) : null;
  }

  /** Bahn zum Ziel, die nirgends anstößt, sonst null. */
  private planLeap(to: THREE.Vector3, speedAfter: number, then: Leap['then'], arc = 0): Leap | null {
    const from = this.position.clone();
    const distance = Math.hypot(to.x - from.x, to.z - from.z);
    const rise = to.y - from.y;
    // An eine Kante greift sie im höchsten Punkt.
    const apex = Math.max(0, rise) + (then === 'hang' ? 0.03 : LEAP.clearance + distance * 0.08 + arc);
    const timeUp = Math.sqrt((2 * apex) / GRAVITY);
    const duration = timeUp + Math.sqrt((2 * (apex - rise)) / GRAVITY);
    const samples = Math.ceil((distance + 2 * apex - rise) / 0.05);
    const at = new THREE.Vector3();
    next: for (const ease of then === 'hang' ? [1, 1.5, 2.2, 3.2, 0.6, 0.35] : [1, 1.5, 2.2, 3.2, 0.6]) {
      const leap: Leap = { from, to, apex, timeUp, duration, ease, time: 0, speedAfter, then };
      // Am Absprung ist die Katze sicher frei, am Ziel wurde schon geprüft.
      for (let i = 1; i < samples; i++) {
        leapPoint(leap, (duration * i) / samples, at);
        if (at.y < this.world.ground.heightAt(at.x, at.z) - 0.02) continue next;
        if (!this.fits(at, this.tucked)) continue next;
      }
      return leap;
    }
    return null;
  }

  // ---------------------------------------------------------------- Klettern

  private findGrab(heading: number): Leap | null {
    const { colliders } = this.world;
    const core = this.center(new THREE.Vector3());
    const dir = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
    const probe = new THREE.Vector3();
    for (const reach of [0.1, 0.3, CLIMB.reach]) {
      // Etwas höher greifen, damit die Katze sichtbar an den Stamm springt.
      probe.copy(core).addScaledVector(dir, reach);
      probe.y += 0.35;
      const hit = colliders.closest(probe, CLIMB.search, 'climbable', true);
      if (!hit) continue;
      const outward = hit.normal.clone().setY(0);
      if (outward.lengthSq() < 0.1) continue;
      outward.normalize();
      if (outward.dot(dir) > -0.2) continue;
      const to = hit.point.clone().addScaledVector(outward, CLIMB.hold * this.size);
      to.y -= this.stand.center;
      if (!this.fits(to, this.stand)) continue;
      const leap = this.planLeap(to, 0, 'climb');
      if (leap) {
        this.surfaceNormal.copy(outward);
        return leap;
      }
    }
    return null;
  }

  private stepClimb(dt: number, intent: Intent): void {
    const { colliders } = this.world;
    const core = this.center(new THREE.Vector3());
    const hit = colliders.closest(core, CLIMB.search, 'climbable', true);
    if (!hit) {
      this.pace = 0;
      return this.fall(0);
    }
    const outward = hit.normal.clone().setY(0);
    if (outward.lengthSq() > 0.05) this.surfaceNormal.lerp(outward.normalize(), Math.min(1, 15 * dt)).setY(0).normalize();
    const n = this.surfaceNormal;
    this.yaw = this.course = Math.atan2(-n.x, -n.z);

    const away = intent.x * n.x + intent.z * n.z;
    if (this.jumpWish > 0) {
      this.jumpWish = 0;
      const heading = away > 0.1 || Math.hypot(intent.x, intent.z) < 0.1 ? Math.atan2(n.x, n.z) : Math.atan2(intent.x, intent.z);
      const back = this.yaw;
      this.yaw = this.course = heading;
      const leap = this.findLeap(heading, LEAP.runReach);
      if (leap) return void this.startLeap(leap);
      if (Math.sin(heading) * n.x + Math.cos(heading) * n.z < 0) this.yaw = this.course = back + Math.PI;
      this.pace = 2.4;
      this.fall(2.8);
      return;
    }

    const side = new THREE.Vector3().crossVectors(UP, n);
    const rise = -away * (away < 0 ? CLIMB.up : CLIMB.down);
    const shift = (intent.x * side.x + intent.z * side.z) * CLIMB.side;
    if (rise > 0.2 && this.mantle()) return;

    const next = core.clone().addScaledVector(side, shift * dt);
    next.y += rise * dt;
    const grip = colliders.closest(next, CLIMB.search, 'climbable', true);
    // Oben oder am Rand endet die Fläche: dort festhalten.
    if (!grip || Math.abs(grip.normal.y) > 0.75) return;
    const pull = CLIMB.hold * this.size - grip.distance;
    next.addScaledVector(grip.normal.clone().setY(0).normalize(), clamp(pull, -1.5 * dt, 1.5 * dt));
    next.y -= this.stand.center;
    if (!this.pushOut(next, null)) return;

    if (rise < 0) {
      const support = this.findSupport(next.x, next.z, next.y + this.stand.center, next.y);
      if (support) {
        next.y = support.y;
        if (!this.fits(next, this.stand)) return;
        this.surfaceNormal.copy(support.normal);
        this.position.copy(next);
        this.mode = 'ground';
        this.pace = 0;
        return;
      }
    }
    this.position.copy(next);
  }

  /** Zieht sich auf eine Fläche hinter der Wand oder dem Stamm. */
  private mantle(): boolean {
    const { position: p, surfaceNormal: n } = this;
    const to = new THREE.Vector3();
    for (let depth = 0.12; depth <= 0.45; depth += 0.03) {
      to.set(p.x - n.x * depth, 0, p.z - n.z * depth);
      for (const s of this.world.colliders.surfacesBelow(to.x, to.z, p.y + CLIMB.mantle, p.y + 0.05)) {
        if (s.normal.y < WALKABLE_NY) continue;
        to.y = s.y;
        if (!this.fits(to, this.crouch)) continue;
        const leap = this.planLeap(to.clone(), 0, 'ground');
        if (leap) return this.startLeap(leap);
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- Kollision

  private fits(at: THREE.Vector3, shape: Shape): boolean {
    probeCenter.set(at.x, at.y + shape.center, at.z);
    return !this.world.colliders.overlaps(probeCenter, shape.radius - SKIN);
  }

  /** Höchste begehbare Fläche unter den Pfoten zwischen `top` und `bottom`. */
  private findSupport(x: number, z: number, top: number, bottom: number): Support | null {
    const { ground, colliders } = this.world;
    const under = (px: number, pz: number) =>
      colliders.surfacesBelow(px, pz, top, bottom).find((s) => s.normal.y >= WALKABLE_NY);

    let best: Support | null = null;
    const terrain = ground.heightAt(x, z);
    if (terrain >= bottom) best = { y: terrain, normal: groundNormal(ground, x, z, new THREE.Vector3()), terrain: true };
    const middle = under(x, z);
    if (middle && (!best || middle.y >= best.y)) best = { ...middle, terrain: false };

    // Der Rand zählt nur, wenn er deutlich höher liegt; auf Schrägen gilt die Mitte.
    for (const [dx, dz] of FOOT_SAMPLES) {
      const edge = under(x + dx, z + dz);
      if (edge && (!best || edge.y > best.y + 0.08)) best = { ...edge, terrain: false };
    }
    return best;
  }

  /** Schiebt die Katze weg, wenn Kopf oder Hinterteil an eine Wand stoßen. */
  private yieldToWalls(at: THREE.Vector3): void {
    const { center, radius } = this.shape;
    const n = this.mode === 'ground' ? this.surfaceNormal : UP;
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const slope = -(n.x * fx + n.z * fz) / n.y;
    const flat = 1 / Math.hypot(1, slope);
    const c = new THREE.Vector3();
    for (const reach of [FRONT * this.size, HIND * this.size]) {
      const r = reach * flat;
      c.set(at.x + fx * r, at.y + center + slope * r, at.z + fz * r);
      const hit = this.world.colliders.closest(c, radius, 'all', true);
      if (!hit) continue;
      const nx = hit.normal.x;
      const nz = hit.normal.z;
      const flatness = Math.hypot(nx, nz);
      if (flatness < 0.3) continue;
      // Liegt die Wand zwischen Körpermitte und Kopf, muss der Kopf zurück und nicht hindurch.
      const crossed = (nx * fx + nz * fz) * Math.sign(reach) > 0.3;
      const push = (crossed ? -(radius + hit.distance) : radius - hit.distance) / flatness;
      const length = clamp(push, -MAX_MOVE, MAX_MOVE);
      at.x += nx * length;
      at.z += nz * length;
    }
  }

  /** Schiebt die Körpermitte waagrecht aus Hindernissen. false, wenn das nicht gelingt. */
  private pushOutFlat(at: THREE.Vector3): boolean {
    const { center, radius } = this.shape;
    for (let i = 0; i < 6; i++) {
      probeCenter.set(at.x, at.y + center, at.z);
      const hit = this.world.colliders.closest(probeCenter, radius);
      if (!hit) return this.reachable(at);
      const flatness = Math.hypot(hit.normal.x, hit.normal.z);
      if (flatness < 0.25) break;
      const push = (radius - hit.distance + 0.0005) / flatness / flatness;
      at.x += hit.normal.x * Math.min(push, radius);
      at.z += hit.normal.z * Math.min(push, radius);
    }
    return this.fits(at, this.shape) && this.reachable(at);
  }

  /** Wie pushOutFlat, aber in alle Richtungen. Nimmt `velocity` den Anteil in die Wand. */
  private pushOut(at: THREE.Vector3, velocity: THREE.Vector3 | null): boolean {
    const { center, radius } = this.shape;
    for (let i = 0; i < 6; i++) {
      probeCenter.set(at.x, at.y + center, at.z);
      const hit = this.world.colliders.closest(probeCenter, radius);
      if (!hit) return this.reachable(at);
      at.addScaledVector(hit.normal, radius - hit.distance + 0.0005);
      const into = velocity?.dot(hit.normal) ?? 0;
      if (into < 0) velocity!.addScaledVector(hit.normal, -into);
    }
    return this.fits(at, this.shape) && this.reachable(at);
  }

  /** Verhindert, dass eine Korrektur die Katze auf die andere Seite einer dünnen Wand schiebt. */
  private reachable(at: THREE.Vector3): boolean {
    return at.distanceTo(this.position) < this.shape.radius;
  }

  /** Im Inneren eines Körpers zeigt die nächste Fläche darüber nach oben, unter einem Dach nach unten. */
  private enclosed(at: THREE.Vector3): boolean {
    const above = this.world.colliders.surfacesBelow(at.x, at.z, at.y + 60, at.y + this.stand.center);
    return (above.at(-1)?.normal.y ?? 0) > 0.01;
  }

  /** Letzter Ausweg, wenn ein Hindernis auf der Katze erschienen ist: nächste freie Stelle. */
  private rescue(): void {
    const { x, y, z } = this.position;
    const at = new THREE.Vector3();
    for (let ring = 0; ring <= 40; ring++) {
      const count = Math.max(1, ring * 6);
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2;
        const px = x + Math.sin(angle) * ring * 0.1;
        const pz = z + Math.cos(angle) * ring * 0.1;
        const support = this.findSupport(px, pz, y + 2, Math.min(y, this.world.ground.heightAt(px, pz)));
        if (!support) continue;
        at.set(px, support.y, pz);
        if (!this.fits(at, this.stand) || this.enclosed(at)) continue;
        this.position.copy(at);
        this.surfaceNormal.copy(support.normal);
        this.mode = 'ground';
        this.low = false;
        this.pace = 0;
        return;
      }
    }
  }
}

const probeCenter = new THREE.Vector3();

const FOOT_SAMPLES: [number, number][] = [
  ...Array.from({ length: 4 }, (_, i): [number, number] => ringPoint(i / 4, 0.03)),
  ...Array.from({ length: 8 }, (_, i): [number, number] => ringPoint(i / 8, 0.06)),
];

function ringPoint(turn: number, radius: number): [number, number] {
  return [Math.sin(turn * Math.PI * 2) * radius, Math.cos(turn * Math.PI * 2) * radius];
}

/** Ort der Pfoten nach `time` Sekunden */
export function leapPoint(leap: Leap, time: number, target: THREE.Vector3): THREE.Vector3 {
  target.lerpVectors(leap.from, leap.to, Math.pow(time / leap.duration, leap.ease));
  target.y = leap.from.y + leap.apex - (GRAVITY / 2) * (time - leap.timeUp) ** 2;
  return target;
}
