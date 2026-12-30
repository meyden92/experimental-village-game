import * as THREE from 'three/webgpu';
import type { App, System } from '../core/app.ts';
import type { CatMotion } from '../cat/motion.ts';

export const TRAIL = {
  /** Felder je Kante und ihre Größe (m): gut 40 m im Quadrat, das mit der Katze wandert */
  cells: 512,
  cell: 0.08,
  /** Sekunden, bis sich niedergedrücktes Gras ganz aufgerichtet hat */
  lasts: 90,
  /** Halbe Breite der Spur einer normal großen Katze: bis `inner` ganz gedrückt, ab `outer` unberührt (m) */
  inner: 0.09,
  outer: 0.24,
  /** So stark legen sich Halme am Rand nach außen statt in Laufrichtung. */
  spread: 0.8,
  /** Abstand von der Katze, in dem die Spur ausläuft (m) */
  fade: [15, 18],
} as const;
/** Weiter weg wird vergessen, bevor dieselben Felder auf der anderen Seite wieder dran sind (m). */
const FORGET = 19;
/** Erst nach so viel Weg (m) wird neu gedrückt, und nach so viel Zeit (s) richtet sich das Gras ein Stück auf. */
const STRIDE = 0.03;
const TICK = 0.25;
/** Größere Sprünge von Bild zu Bild sind ein Ortswechsel (m). */
const JUMP = 1.5;
/** Höher über dem Boden steht die Katze auf etwas (m). */
const ABOVE = 0.08;

/** Je Feld die Richtung, in die das Gras liegt (Ost, Süd); ihre Länge sagt, wie stark. 128 heißt null. */
const bent = new Uint8Array(TRAIL.cells ** 2 * 2).fill(128);
export const trailMap = new THREE.DataTexture(bent, TRAIL.cells, TRAIL.cells, THREE.RGFormat);
trailMap.name = 'Grasspur';
trailMap.wrapS = trailMap.wrapT = THREE.RepeatWrapping;
trailMap.minFilter = trailMap.magFilter = THREE.LinearFilter;
trailMap.needsUpdate = true;

const wrap = (i: number): number => ((i % TRAIL.cells) + TRAIL.cells) % TRAIL.cells;

/** Merkt sich, wo die Katze durchs Gras gelaufen ist. Die Pflanzen lesen `trailMap` in near-cat.ts. */
export class GrassTrail implements System {
  private readonly app: App;
  private readonly motion: CatMotion;
  /** Druck 0…1, Richtung und Feld der Welt je Platz in der Karte */
  private readonly press = new Float32Array(TRAIL.cells ** 2);
  private readonly along = new Float32Array(TRAIL.cells ** 2 * 2);
  private readonly where = new Int32Array(TRAIL.cells ** 2 * 2);
  private active: number[] = [];
  private readonly last = new THREE.Vector3(Infinity, 0, 0);
  private wait = 0;

  constructor(app: App, motion: CatMotion) {
    this.app = app;
    this.motion = motion;
  }

  update(dt: number): void {
    const { motion, last } = this;
    const { x, y, z } = motion.position;
    const way = Math.hypot(x - last.x, z - last.z);
    const moved = way > STRIDE;
    this.wait += dt;
    if (this.wait >= TICK || way > JUMP) {
      this.rise(this.wait / TRAIL.lasts, x, z);
      this.wait = 0;
    }
    if (!moved) return;
    const walks = motion.mode === 'ground' && !motion.swimming && y - this.app.ground.heightAt(x, z) < ABOVE;
    if (walks && way < JUMP) this.tread(last.x, last.z, x, z, motion.size);
    // Im Sprung reißt die Spur ab, bei der Landung beginnt sie neu.
    last.set(walks ? x : Infinity, y, z);
  }

  /** Drückt das Gras auf dem Weg von a nach b nieder. */
  tread(ax: number, az: number, bx: number, bz: number, size = 1): void {
    const { cell, cells, inner, outer, spread } = TRAIL;
    const reach = outer * size;
    const [wx, wz] = [bx - ax, bz - az];
    const way = Math.max(Math.hypot(wx, wz), 1e-4);
    const [fx, fz] = [wx / way, wz / way];
    for (let iz = Math.floor((Math.min(az, bz) - reach) / cell); iz <= (Math.max(az, bz) + reach) / cell; iz++) {
      for (let ix = Math.floor((Math.min(ax, bx) - reach) / cell); ix <= (Math.max(ax, bx) + reach) / cell; ix++) {
        const [px, pz] = [(ix + 0.5) * cell - ax, (iz + 0.5) * cell - az];
        const t = THREE.MathUtils.clamp(px * fx + pz * fz, 0, way);
        const distance = Math.hypot(px - fx * t, pz - fz * t);
        const force = 1 - THREE.MathUtils.smoothstep(distance, inner * size, reach);
        if (force <= 0) continue;
        const i = wrap(iz) * cells + wrap(ix);
        if (this.press[i] === 0) this.active.push(i);
        else if (this.where[i * 2] !== ix || this.where[i * 2 + 1] !== iz) this.press[i] = 0;
        this.where[i * 2] = ix;
        this.where[i * 2 + 1] = iz;
        // Quer zum Weg nach außen, in der Mitte nach vorn
        const off = ((px * fz - pz * fx) / reach) * spread;
        const old = this.press[i]!;
        const [dx, dz] = [fx + fz * off, fz - fx * off];
        // Wer eine Spur nur streift, dreht sie nicht um.
        const turn = force / Math.max(force + old * (1 - force), 1e-4);
        const [mx, mz] = [this.along[i * 2]! * (1 - turn) + dx * turn, this.along[i * 2 + 1]! * (1 - turn) + dz * turn];
        const length = Math.max(Math.hypot(mx, mz), 1e-4);
        this.along[i * 2] = mx / length;
        this.along[i * 2 + 1] = mz / length;
        this.press[i] = Math.max(old, force);
        this.write(i);
      }
    }
    trailMap.needsUpdate = true;
  }

  /** Richtung und Stärke an einer Stelle der Welt, für Prüfungen */
  at(x: number, z: number): { x: number; z: number; press: number } {
    const [ix, iz] = [Math.floor(x / TRAIL.cell), Math.floor(z / TRAIL.cell)];
    const i = wrap(iz) * TRAIL.cells + wrap(ix);
    const here = this.where[i * 2] === ix && this.where[i * 2 + 1] === iz;
    return { x: this.along[i * 2]!, z: this.along[i * 2 + 1]!, press: here ? this.press[i]! : 0 };
  }

  dispose(): void {
    bent.fill(128);
    trailMap.dispose();
  }

  private rise(by: number, x: number, z: number): void {
    if (this.active.length === 0) return;
    const far = FORGET / TRAIL.cell;
    const [cx, cz] = [x / TRAIL.cell, z / TRAIL.cell];
    this.active = this.active.filter((i) => {
      const gone = Math.abs(this.where[i * 2]! - cx) > far || Math.abs(this.where[i * 2 + 1]! - cz) > far;
      this.press[i] = gone ? 0 : Math.max(0, this.press[i]! - by);
      this.write(i);
      return this.press[i]! > 0;
    });
    trailMap.needsUpdate = true;
  }

  private write(i: number): void {
    const press = this.press[i]! * 127;
    bent[i * 2] = Math.round(128 + this.along[i * 2]! * press);
    bent[i * 2 + 1] = Math.round(128 + this.along[i * 2 + 1]! * press);
  }
}
