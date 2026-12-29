import * as THREE from 'three/webgpu';
import { float, texture } from 'three/tsl';
import { shared } from '../core/shared.ts';
import type { App } from '../core/app.ts';
import { sunlight } from '../sky/sunlight.ts';

/** Zellen je Seite, Größe einer Zelle in m, Zeilen je Bild, neu nach so viel Weg (m) oder so vielen Bildern */
const MAP = { cells: 96, cell: 20, rows: 8, moved: 80, frames: 900 };
/** Wie gern sich Nebel über einer Bodenart hält */
const OPEN: Record<string, number> = { water: 1, meadow: 1, field: 0.9, bed: 0.4, lawn: 0.35, forest: 0.35, soil: 0.6, gravel: 0.15 };
/** Wie sehr sich eine Bodenart in der Mittagssonne aufheizt */
const HOT: Record<string, number> = { asphalt: 1, building: 0.6, paving: 0.7, gravel: 0.6, soil: 0.4, field: 0.15 };
/** Wo noch keine Kachel geladen ist, liegt meist offenes Land. */
const UNKNOWN = 0.75;
const SPOTS = [-0.34, 0, 0.34].flatMap((x) => [-0.34, 0, 0.34].map((z) => [x, z] as const));
/** Werte je Zelle: Bodenhöhe, offenes Land, Hitze */
const VALUES = 3;

type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

/** Grobe Karte rund um die Kamera, knapp 2 km breit: Bodenhöhe und Art des Landes für Bodennebel und flimmernde Hitze. */
export class LandMap {
  private readonly app: App;
  private readonly map = new THREE.DataTexture(new Uint16Array(MAP.cells ** 2 * 4), MAP.cells, MAP.cells, THREE.RGBAFormat, THREE.HalfFloatType);
  private readonly center = shared(new THREE.Vector2());
  private readonly base = shared(0);
  /** Karte in Arbeit */
  private readonly next = new Float32Array(MAP.cells ** 2 * VALUES);
  private readonly goal = new THREE.Vector2(Infinity, 0);
  private row: number = MAP.cells;
  private age = 0;
  private drawn = false;

  constructor(app: App) {
    this.app = app;
    this.map.name = 'Landkarte für Nebel und Hitze';
    this.map.minFilter = this.map.magFilter = THREE.LinearFilter;
    this.map.needsUpdate = true;
  }

  /** Vor jedem Bild. Ohne Nebel und Hitze ruht die Karte. */
  update(): void {
    if (sunlight.groundFog.value <= 0 && sunlight.heat.value <= 0) return;
    const { x, z } = this.app.camera.position;
    const moved = Math.hypot(x - this.goal.x, z - this.goal.y);
    if (this.row >= MAP.cells && (moved > MAP.moved || ++this.age > MAP.frames)) {
      this.goal.set(Math.round(x / MAP.cell) * MAP.cell, Math.round(z / MAP.cell) * MAP.cell);
      this.row = this.age = 0;
    }
    if (this.row >= MAP.cells) return;
    // Nach einem Sprung passt die alte Karte nicht mehr, dann entsteht die neue auf einmal.
    const jumped = !this.drawn || Math.hypot(this.goal.x - this.center.value.x, this.goal.y - this.center.value.y) > 3 * MAP.moved;
    const end = jumped ? MAP.cells : Math.min(MAP.cells, this.row + MAP.rows);
    while (this.row < end) this.fill(this.row++);
    if (this.row >= MAP.cells) this.publish();
  }

  private fill(row: number): void {
    const { ground, world } = this.app;
    const { cells, cell } = MAP;
    for (let i = 0; i < cells; i++) {
      const [x, z] = [this.goal.x + (i + 0.5 - cells / 2) * cell, this.goal.y + (row + 0.5 - cells / 2) * cell];
      let [open, hot] = [0, 0];
      for (const [dx, dz] of SPOTS) {
        const kind = world?.classAt(x + dx * cell, z + dz * cell);
        open += kind ? (OPEN[kind] ?? 0) : UNKNOWN;
        hot += kind ? (HOT[kind] ?? 0) : 0;
      }
      this.next.set([ground.heightAt(x, z), open / SPOTS.length, hot / SPOTS.length], (row * cells + i) * VALUES);
    }
  }

  /** Glättet über Nachbarzellen, damit keine Böschung und kein Hausdach eine Stufe macht. */
  private publish(): void {
    const { cells } = MAP;
    const { x, y } = this.goal;
    const data = this.map.image.data as Uint16Array;
    const half = THREE.DataUtils.toHalfFloat;
    const base = this.app.ground.heightAt(x, y);
    const limit = (v: number) => Math.min(cells - 1, Math.max(0, v));
    for (let row = 0; row < cells; row++) {
      for (let i = 0; i < cells; i++) {
        const sum = [0, 0, 0];
        for (let r = -1; r <= 1; r++) {
          for (let c = -1; c <= 1; c++) {
            const from = (limit(row + r) * cells + limit(i + c)) * VALUES;
            const weight = ((r ? 1 : 2) * (c ? 1 : 2)) / 16;
            for (let v = 0; v < VALUES; v++) sum[v]! += this.next[from + v]! * weight;
          }
        }
        data.set([half(sum[0]! - base), half(sum[1]!), half(sum[2]!)], (row * cells + i) * 4);
      }
    }
    this.base.value = base;
    this.center.value.set(x, y);
    this.map.needsUpdate = true;
    this.drawn = true;
  }

  /** Höhe eines Punkts über dem Boden, und ob dort offenes Land und heißer Boden liegt, 0 bis 1 */
  at(position: V3): { height: F; open: F; hot: F } {
    const at = position.xz.sub(this.center).div(MAP.cells * MAP.cell).add(0.5);
    const land = (texture(this.map, at).level(float(0)) as unknown as THREE.Node<'vec4'>).toVar();
    return { height: position.y.sub(this.base).sub(land.r), open: land.g, hot: land.b };
  }

  dispose(): void {
    this.map.dispose();
  }
}
