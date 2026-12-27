import * as THREE from 'three/webgpu';
import route from '../../data/rundflug.json' with { type: 'json' };

export interface Stop {
  name: string;
  x: number;
  z: number;
  /** Blickpunkt über dem Boden (m) */
  y: number;
  /** Ab dieser Entfernung (m) wendet sich der Blick dorthin. */
  from: number;
}

/** Ohne Ziel geht der Blick so weit (m) voraus auf einen Punkt so hoch über dem Boden. */
const AHEAD = { distance: 95, height: 4 };
/** Näher als dieser Anteil von `from` schaut die Kamera ganz zum Ziel. */
const FULL = 0.55;
/** Liegt ein Ziel schräg hinter der Flugrichtung, lässt der Blick es wieder los (Kosinus). */
const PASSED = { gone: -0.5, seen: 0.35 };

const smooth = THREE.MathUtils.smoothstep;
const forward = new THREE.Vector3();
const way = new THREE.Vector3();
const toward = new THREE.Vector3();

/** Der Rundweg über das Dorf: eine geschlossene Linie und die Orte, zu denen die Kamera unterwegs schaut. */
export class Tour {
  readonly length: number;
  readonly stops: readonly Stop[] = route.stops;
  private readonly curve: THREE.CatmullRomCurve3;
  private readonly heightAt: (x: number, z: number) => number;

  constructor(heightAt: (x: number, z: number) => number) {
    this.heightAt = heightAt;
    const points = (route.path as [number, number, number][]).map(([x, z, height]) => new THREE.Vector3(x, heightAt(x, z) + height, z));
    this.curve = new THREE.CatmullRomCurve3(points, true, 'centripetal');
    this.curve.arcLengthDivisions = 6000;
    this.length = this.curve.getLength();
  }

  /** Stelle nach `meters`; der Weg läuft im Kreis. */
  at(meters: number, target: THREE.Vector3): THREE.Vector3 {
    return this.curve.getPointAt(this.share(meters), target);
  }

  /** Flugrichtung, Länge 1 */
  heading(meters: number, target: THREE.Vector3): THREE.Vector3 {
    return this.curve.getTangentAt(this.share(meters), target);
  }

  /** Blickrichtung (Länge 1) dort. Liefert den Ort, dem sie gilt, sonst null. */
  gaze(meters: number, target: THREE.Vector3): Stop | null {
    const at = this.at(meters, way);
    this.at(meters + AHEAD.distance, target);
    target.y = this.heightAt(target.x, target.z) + AHEAD.height;
    target.sub(at).normalize();
    this.heading(meters, forward).setY(0).normalize();
    let shown: Stop | null = null;
    let strongest = 0.4;
    toward.set(0, 0, 0);
    // Rathaus und Kirche liegen dicht beieinander, dort teilen sich beide den Blick.
    let rest = 1;
    for (const stop of this.stops) {
      const [dx, dz] = [stop.x - at.x, stop.z - at.z];
      const distance = Math.hypot(dx, dz);
      const ahead = (dx * forward.x + dz * forward.z) / distance;
      const share = (1 - smooth(distance, stop.from * FULL, stop.from)) * smooth(ahead, PASSED.gone, PASSED.seen);
      if (share === 0) continue;
      const dy = this.heightAt(stop.x, stop.z) + stop.y - at.y;
      const scale = share / Math.hypot(distance, dy);
      toward.x += dx * scale;
      toward.y += dy * scale;
      toward.z += dz * scale;
      rest *= 1 - share;
      if (share > strongest) [shown, strongest] = [stop, share];
    }
    target.multiplyScalar(rest).add(toward).normalize();
    return shown;
  }

  private share(meters: number): number {
    return THREE.MathUtils.euclideanModulo(meters, this.length) / this.length;
  }
}
