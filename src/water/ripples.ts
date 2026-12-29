import * as THREE from 'three/webgpu';
import { If, float, vec2 } from 'three/tsl';
import { shared, sharedList } from '../core/shared.ts';

/**
 * Wellenringe um die schwimmende Katze. Jeder Zug einer Vorderpfote stößt einen Ring an; schwimmt sie schneller,
 * als die Ringe laufen, überlagern sie sich von selbst zu einem Keil hinter ihr.
 */
export const RIPPLES = {
  rings: 14,
  /** Lebensdauer eines Rings (s) und wie schnell er nach außen läuft (m/s) */
  life: 2.8,
  speed: 0.34,
  /** Länge einer Welle und halbe Breite des Rings (m); er wird mit der Zeit breiter */
  length: 0.15,
  width: 0.07,
  widens: 0.045,
  /** Größte Neigung eines frischen Rings bei vollem Zug */
  tilt: 0.16,
  /** Züge je Sekunde auf der Stelle und bei 1 m/s, passend zu zwei Vorderpfoten in src/cat/model/paddle.ts */
  strokes: [2.7, 4.2],
  /** So weit vor der Mitte der Katze liegt die Brust, und so weit außen die Pfote (m). */
  chest: 0.17,
  paw: 0.05,
  /** Nur bis hierhin um die Katze und von der Kamera weg wird gerechnet (m). */
  around: 3.6,
  reach: 16,
};

/** Mitte (Ost, Süd), Alter und Stärke je Ring; Stärke 0 heißt frei */
const rings = Array.from({ length: RIPPLES.rings }, () => new THREE.Vector4());
const middle = shared(new THREE.Vector2());
const active = shared(0);
let next = 0;
let wait = 0;
let side = 1;

/** Einmal je Bild mit der gezeigten Lage der Katze */
export function updateRipples(dt: number, at: THREE.Vector3, yaw: number, speed: number, swimming: boolean): void {
  let alive = false;
  for (const ring of rings) {
    ring.z += dt;
    if (ring.z > RIPPLES.life) ring.w = 0;
    alive ||= ring.w > 0;
  }
  wait -= dt;
  if (swimming && wait <= 0) {
    const pace = Math.min(speed, 1);
    wait = 1 / (RIPPLES.strokes[0]! + (RIPPLES.strokes[1]! - RIPPLES.strokes[0]!) * pace);
    side = -side;
    const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
    rings[next]!.set(at.x + fx * RIPPLES.chest + fz * RIPPLES.paw * side, at.z + fz * RIPPLES.chest - fx * RIPPLES.paw * side, 0, 0.45 + 0.55 * pace);
    next = (next + 1) % rings.length;
    alive = true;
  }
  if (swimming) middle.value.set(at.x, at.z);
  active.value = alive ? 1 : 0;
}

/** Zusätzliche Neigung der Wasserfläche nach Ost und Süd. Aufruf innerhalb einer `Fn`. */
export function rippleLean(spot: THREE.Node<'vec3'>, distance: THREE.Node<'float'>): THREE.Node<'vec2'> {
  const lean = vec2(0).toVar();
  const list = sharedList(rings, 'vec4');
  const place = spot.xz.toVar();
  If(active.greaterThan(0).and(distance.lessThan(RIPPLES.reach)).and(place.sub(middle).length().lessThan(RIPPLES.around)), () => {
    for (let i = 0; i < RIPPLES.rings; i++) {
      const ring = (list.element(i) as unknown as THREE.Node<'vec4'>).toVar();
      const way = place.sub(ring.xy).toVar();
      const far = way.length().max(0.01).toVar();
      const width = ring.z.mul(RIPPLES.widens).add(RIPPLES.width);
      const off = far.sub(ring.z.mul(RIPPLES.speed).add(0.04)).toVar();
      const envelope = off.div(width).pow(2).negate().exp();
      const age = ring.z.div(RIPPLES.life).oneMinus().max(0).pow(1.5);
      const slope = off.mul((2 * Math.PI) / RIPPLES.length).cos().mul(envelope).mul(age).mul(ring.w).mul(RIPPLES.tilt);
      lean.addAssign(way.div(far).mul(slope));
    }
    // Weit weg sind die Ringe feiner als ein Bildpunkt und würden flimmern.
    lean.mulAssign(float(distance).smoothstep(RIPPLES.reach * 0.4, RIPPLES.reach).oneMinus());
  });
  return lean;
}
