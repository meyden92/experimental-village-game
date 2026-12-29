import * as THREE from 'three/webgpu';
import { gallop, STILL, stance, strideLength, touchdown } from '../gait.ts';

const { Vector3 } = THREE;
const { clamp, lerp, smoothstep } = THREE.MathUtils;

/** Schritt im Stand, wenn eine Pfote nicht mehr richtig unter dem Körper steht */
const SHIFT_STEP = { time: 0.22, distance: 0.035, lift: 0.013 };

/** So viel Vorsprung holt eine Pfote im Schwung höchstens vor dem Körper heraus, in Metern. Was darüber geht, verteilt sich auf den ganzen Schwung. */
const OVERREACH = 0.35;

export interface Foot {
  /** Reihenfolge wie im Schrittzyklus: hinten links, vorn links, hinten rechts, vorn rechts */
  readonly index: number;
  readonly front: boolean;
  /** Ruhelage unter dem Körper in Modellachsen, vom Verhalten vorgegeben */
  readonly home: THREE.Vector3;
  /** Lage des Ballens in der Welt */
  readonly position: THREE.Vector3;
  /** Steht fest auf dem Boden */
  planted: boolean;
  /** Fortschritt der Standphase oder des Schwungs, 0 bis 1 */
  progress: number;
  /** Bodenhöhe unter der Pfote, in Modellachsen */
  ground: number;
  /** Das Bein reicht nicht mehr so weit: Die Pfote hebt vorzeitig ab, statt zu rutschen. */
  overstretched: boolean;
  /** Wohin die Pfote zeigt, in der Welt. Am Boden dreht sie sich nicht mit dem Körper. */
  heading: number;
  /** Dahin kam die Pfote im letzten Bild tatsächlich, in der Welt */
  readonly reached: THREE.Vector3;
}

export interface Walk {
  /** Modellachsen nach Welt */
  frame: THREE.Matrix4;
  inverse: THREE.Matrix4;
  /** Geschwindigkeit in der Welt */
  velocity: THREE.Vector3;
  speed: number;
  yawRate: number;
  /** Blickrichtung des Körpers in der Welt */
  yaw: number;
  phase: number;
  dt: number;
  /** Setzt einen Punkt in der Welt auf die Fläche unter ihm */
  settle: (point: THREE.Vector3) => void;
}

interface State extends Foot {
  from: THREE.Vector3;
  to: THREE.Vector3;
  shifting: boolean;
  /** Stelle im Zyklus, an der die Pfote abhob */
  lifted: number;
}

/**
 * Entscheidet, wo die Pfoten stehen. Eine stehende Pfote bleibt in der Welt liegen, bis sie abhebt,
 * deshalb kann sie nicht rutschen. Der Schwung zielt dorthin, wo der Körper beim Aufsetzen sein wird.
 */
export class Feet {
  readonly feet: readonly Foot[];
  private readonly states: State[];
  private walking = false;

  constructor(homes: THREE.Vector3[]) {
    this.states = homes.map((home, index) => ({
      index, front: index % 2 === 1, home: home.clone(), position: new Vector3(), planted: true, progress: 0.5, ground: 0, overstretched: false, reached: new Vector3(), heading: 0,
      from: new Vector3(), to: new Vector3(), shifting: false, lifted: 0,
    }));
    this.feet = this.states;
  }

  /** Stellt alle Pfoten sofort in ihre Ruhelage. Nach einem Sprung landen die hinteren `hindAhead` Meter weiter vorn. */
  place(walk: Walk, hindAhead = 0): void {
    for (const foot of this.states) {
      this.target(foot, walk, 0, foot.position);
      if (hindAhead && !foot.front) {
        ahead.setFromMatrixColumn(walk.frame, 2).normalize();
        walk.settle(foot.position.addScaledVector(ahead, hindAhead));
      }
      foot.planted = true;
      foot.shifting = false;
      foot.heading = walk.yaw;
      this.measure(foot, walk);
    }
  }

  /** Hebt alle Pfoten dort ab, wo sie gerade sind. Jede tritt mit ihrem nächsten Schritt wieder auf. */
  release(walk: Walk): void {
    for (const foot of this.states) {
      const raw = walk.phase - touchdown(foot.index, walk.speed);
      foot.lifted = raw - Math.floor(raw);
      foot.from.copy(foot.position);
      foot.planted = false;
      foot.progress = 0;
    }
    this.walking = true;
  }

  update(walk: Walk): void {
    const moving = walk.speed >= STILL;
    if (moving) this.stride(walk);
    else this.stand(walk);
    this.walking = moving;
    for (const foot of this.states) this.measure(foot, walk);
  }

  private stride(walk: Walk): void {
    const { speed, phase } = walk;
    const down = stance(speed);
    const cycle = strideLength(speed) / speed;
    for (const foot of this.states) {
      const raw = phase - touchdown(foot.index, speed);
      const at = raw - Math.floor(raw);
      if (foot.shifting && !foot.planted) {
        // Mitten im Umsetzen losgelaufen: Der kleine Schritt geht zu Ende, oder aus ihm wird gleich der erste große.
        if (at < down) {
          this.shift(foot, walk);
          continue;
        }
        foot.from.copy(foot.position);
        foot.lifted = at;
        foot.progress = 0;
      }
      foot.shifting = false;
      const spent = foot.planted ? (foot.overstretched || this.crossed(foot, walk)) && at > down * 0.15 : at > foot.lifted;
      if (at < down && !spent) {
        if (!foot.planted) {
          this.target(foot, walk, 0, foot.position, down * cycle * 0.5 - at * cycle);
          // Reichte das Bein nicht bis zum Ziel, setzt die Pfote dort auf, wo sie hinkam.
          if (foot.overstretched) walk.settle(foot.position.copy(foot.reached));
          foot.planted = true;
        }
        foot.progress = at / down;
        continue;
      }
      if (foot.planted) {
        // Beim Anlaufen hebt eine Pfote erst ab, wenn ihr Schwung noch lang genug ist.
        if (!this.walking && at > lerp(down, 1, 0.6)) continue;
        foot.from.copy(foot.position);
        foot.planted = false;
        foot.lifted = this.walking ? at : Math.min(at, down);
        foot.progress = 0;
      }
      const u = clamp((at - foot.lifted) / (1 - foot.lifted), 0, 1);
      const left = (1 - at) * cycle;
      this.target(foot, walk, left, foot.to, down * cycle * 0.5);
      foot.progress = Math.max(foot.progress, u);
      // Beim Wenden dreht sich ein Bein in der Luft mit dem Körper, sonst bleibt es weit abgespreizt zurück.
      local.setFromMatrixPosition(walk.frame);
      foot.from.sub(local).applyAxisAngle(UP, walk.yawRate * walk.dt * 0.9).add(local);
      this.swing(foot, walk, foot.progress, Math.min(foot.front ? 0.07 : 0.045, 0.018 + 0.018 * speed), gallop(speed), Math.max(0, speed * (1 - foot.lifted) * cycle - OVERREACH));
      foot.heading += angle(walk.yaw - foot.heading) * smoothstep(foot.progress, 0.1, 0.9);
    }
  }

  /** Ein kleiner Schritt in die Ruhelage */
  private shift(foot: State, walk: Walk): void {
    this.target(foot, walk, 0, foot.to);
    foot.progress = Math.min(1, foot.progress + walk.dt / SHIFT_STEP.time);
    foot.heading += angle(walk.yaw - foot.heading) * smoothstep(foot.progress, 0.1, 0.9);
    this.swing(foot, walk, foot.progress, SHIFT_STEP.lift);
    if (foot.progress >= 1) foot.planted = true;
  }

  /** Hat sich der Körper über eine stehende Pfote hinweg gedreht, sodass die Beine sich kreuzen? */
  private crossed(foot: State, walk: Walk): boolean {
    local.copy(foot.position).applyMatrix4(walk.inverse);
    return local.x * Math.sign(foot.home.x) < -0.035;
  }

  private stand(walk: Walk): void {
    let busy = this.states.filter((f) => !f.planted).length;
    for (const foot of this.states) {
      this.target(foot, walk, 0, foot.to);
      if (foot.planted) {
        const partner = this.states[(foot.index + 2) % 4]!;
        const off = foot.position.distanceTo(foot.to);
        if (off < SHIFT_STEP.distance || !partner.planted || (busy > 1 && off < SHIFT_STEP.distance * 3)) {
          foot.progress = 0.5;
          continue;
        }
        foot.planted = false;
        foot.progress = 0;
        foot.from.copy(foot.position);
        busy++;
      } else if (!foot.shifting) {
        // Beim Anhalten geht eine Pfote in der Luft von dort weiter, wo sie gerade ist.
        foot.progress = 0;
        foot.from.copy(foot.position);
      }
      foot.shifting = true;
      this.shift(foot, walk);
    }
  }

  /** Aufsetzpunkt nach `time` Sekunden, `lead` Sekunden vor der Ruhelage */
  private target(foot: State, walk: Walk, time: number, out: THREE.Vector3, lead = 0): void {
    // Bei einer schnellen Wende hört die Drehung auf, bevor die Pfote ihr Ziel erreicht.
    const turn = clamp(walk.yawRate * (time + lead), -0.45, 0.45);
    const { x, y, z } = foot.home;
    out.set(x * Math.cos(turn) + z * Math.sin(turn), y, z * Math.cos(turn) - x * Math.sin(turn));
    out.applyMatrix4(walk.frame);
    // In der Kurve läuft der Körper auf einem Bogen.
    out.addScaledVector(local.copy(walk.velocity).applyAxisAngle(UP, turn / 2), time + lead);
    walk.settle(out);
  }

  /** `trail`: Nach dem Abdruck im Galopp bleibt eine Hinterpfote erst gestreckt hinten, eine Vorderpfote klappt sofort nach vorn. */
  private swing(foot: State, walk: Walk, u: number, lift: number, trail = 0, rushed = 0): void {
    const { from, to, position } = foot;
    const along = lerp(u, foot.front ? 1 - (1 - u) ** 1.4 : u ** 1.22, trail);
    position.lerpVectors(from, to, smoothstep(along, 0, 1));
    if (rushed) position.addScaledVector(ahead.copy(walk.velocity).normalize(), rushed * along * (2 * along - 1) * (along - 1));
    up.setFromMatrixColumn(walk.frame, 1).normalize();
    const arc = Math.sin(Math.PI * clamp(u, 0, 1) ** 0.8) ** 1.35;
    // Über Stufen hinweg: Die Pfote bleibt über allem, was unter und kurz vor ihr liegt.
    let clear = 0;
    ahead.setFromMatrixColumn(walk.frame, 2).normalize();
    for (const reach of [0, 0.05]) {
      local.copy(position).addScaledVector(ahead, reach);
      const { y } = local;
      walk.settle(local);
      clear = Math.max(clear, local.y - y);
    }
    position.addScaledVector(up, Math.max(arc * lift, clear + arc * 0.025));
  }

  private measure(foot: State, walk: Walk): void {
    local.copy(foot.planted ? foot.position : foot.to).applyMatrix4(walk.inverse);
    foot.ground = local.y - foot.home.y;
  }
}
/** Kürzester Weg um den Kreis */
const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const UP = new Vector3(0, 1, 0);
const up = new Vector3();
const local = new Vector3();
const ahead = new Vector3();
