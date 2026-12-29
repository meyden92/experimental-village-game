import * as THREE from 'three/webgpu';
import { Fn, If, Loop, exp, float, mix, smoothstep, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { App } from '../core/app.ts';
import { quality } from '../core/quality.ts';
import type { Daylight } from '../sky/daylight.ts';
import { sunlight } from '../sky/sunlight.ts';
import { air, WEST } from './air.ts';

/**
 * Bodennebel: eine flache Schicht über Wiesen, Feldern und Gräben, aus der Bäume und Dächer ragen. Eine Karte rund um die
 * Kamera kennt Bodenhöhe und offenes Land, der Blickstrahl sammelt den Nebel nur dort ein, wo er durch die Schicht geht.
 * Wie viel gerade liegt, sagt `groundFog` in src/sky/day.ts.
 */
const FOG = {
  /** Proben je Bildpunkt */
  steps: { mac: 7, hoch: 14, max: 24 }[quality.name],
  /** So weit (m) reicht der Blick durch den Nebel */
  reach: 900,
  /** Trübung je Meter an der dichtesten Stelle */
  thick: 0.03,
  /** Höhe der Schicht (m) an dünnen Stellen und so viel mehr an dichten */
  low: 0.7, more: 2.4,
  /** Schwaden: Größe des Musters in m, und wie langsam sie gegen den Wind bleiben */
  size: 640, slow: 0.22,
  /** Um die Kamera herum ist er dünn, damit die Katze zu sehen bleibt (m) */
  near: [3, 38] as const,
  /** Rest zwischen Häusern und auf Straßen */
  built: 0.1,
  /** Sonnenlicht, das der Nebel in den Blick streut: rundum und zur Sonne hin */
  glow: [0.006, 0.05] as const,
};
/** Karte: Zellen je Seite, Größe einer Zelle in m, Zeilen je Bild, neu nach so viel Weg (m) oder so vielen Bildern */
const MAP = { cells: 96, cell: 20, rows: 8, moved: 80, frames: 900 };
/** Wie gern sich Nebel über einer Bodenart hält */
const OPEN: Record<string, number> = { water: 1, meadow: 1, field: 0.9, bed: 0.4, lawn: 0.35, forest: 0.35, soil: 0.6, gravel: 0.15 };
/** Wo noch keine Kachel geladen ist, liegt meist offenes Land. */
const UNKNOWN = 0.75;
const SPOTS = [[-0.3, -0.3], [0.3, -0.25], [0, 0.05], [-0.25, 0.3], [0.3, 0.3]] as const;

type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

export class GroundFog {
  private readonly app: App;
  private readonly noise: THREE.Texture;
  /** r Bodenhöhe über `base`, g offenes Land */
  private readonly map = new THREE.DataTexture(new Uint16Array(MAP.cells ** 2 * 4), MAP.cells, MAP.cells, THREE.RGBAFormat, THREE.HalfFloatType);
  private readonly center = uniform(new THREE.Vector2());
  private readonly base = uniform(0);
  /** Karte in Arbeit: Höhe und Offenheit je Zelle */
  private readonly next = new Float32Array(MAP.cells ** 2 * 2);
  private readonly at = new THREE.Vector2(Infinity, 0);
  private row: number = MAP.cells;
  private age = 0;
  private drawn = false;

  constructor(app: App, noise: THREE.Texture) {
    this.app = app;
    this.noise = noise;
    this.map.name = 'Bodennebel / Karte';
    this.map.minFilter = this.map.magFilter = THREE.LinearFilter;
    this.map.needsUpdate = true;
  }

  /** Vor jedem Bild. Ohne Nebel ruht die Karte. */
  update(): void {
    if (sunlight.groundFog.value <= 0) return;
    const { x, z } = this.app.camera.position;
    const moved = Math.hypot(x - this.at.x, z - this.at.y);
    if (this.row >= MAP.cells && (moved > MAP.moved || ++this.age > MAP.frames)) {
      this.at.set(Math.round(x / MAP.cell) * MAP.cell, Math.round(z / MAP.cell) * MAP.cell);
      this.row = this.age = 0;
    }
    if (this.row >= MAP.cells) return;
    // Nach einem Sprung passt die alte Karte nicht mehr, dann entsteht die neue auf einmal.
    const jumped = !this.drawn || Math.hypot(this.at.x - this.center.value.x, this.at.y - this.center.value.y) > 3 * MAP.moved;
    const end = jumped ? MAP.cells : Math.min(MAP.cells, this.row + MAP.rows);
    while (this.row < end) this.fill(this.row++);
    if (this.row >= MAP.cells) this.publish();
  }

  private fill(row: number): void {
    const { ground, world } = this.app;
    const { cells, cell } = MAP;
    for (let i = 0; i < cells; i++) {
      const [x, z] = [this.at.x + (i + 0.5 - cells / 2) * cell, this.at.y + (row + 0.5 - cells / 2) * cell];
      let open = 0;
      for (const [dx, dz] of SPOTS) {
        const kind = world?.classAt(x + dx * cell, z + dz * cell);
        open += kind ? (OPEN[kind] ?? 0) : UNKNOWN;
      }
      const at = (row * cells + i) * 2;
      this.next[at] = ground.heightAt(x, z);
      this.next[at + 1] = open / SPOTS.length;
    }
  }

  /** Glättet über Nachbarzellen, damit keine Böschung und kein Hausdach eine Stufe in den Nebel macht. */
  private publish(): void {
    const { cells } = MAP;
    const { x, y } = this.at;
    const data = this.map.image.data as Uint16Array;
    const half = THREE.DataUtils.toHalfFloat;
    const base = this.app.ground.heightAt(x, y);
    const limit = (v: number) => Math.min(cells - 1, Math.max(0, v));
    for (let row = 0; row < cells; row++) {
      for (let i = 0; i < cells; i++) {
        let height = 0;
        let open = 0;
        for (let r = -1; r <= 1; r++) {
          for (let c = -1; c <= 1; c++) {
            const from = (limit(row + r) * cells + limit(i + c)) * 2;
            const weight = (r ? 1 : 2) * (c ? 1 : 2) / 16;
            height += this.next[from]! * weight;
            open += this.next[from + 1]! * weight;
          }
        }
        const to = (row * cells + i) * 4;
        data[to] = half(height - base);
        data[to + 1] = half(open);
      }
    }
    this.base.value = base;
    this.center.value.set(x, y);
    this.map.needsUpdate = true;
    this.drawn = true;
  }

  private land(position: V3): { height: F; open: F } {
    const at = position.xz.sub(this.center).div(MAP.cells * MAP.cell).add(0.5);
    const land = (texture(this.map, at).level(float(0)) as unknown as THREE.Node<'vec4'>).toVar();
    return { height: position.y.sub(this.base).sub(land.r), open: land.g };
  }

  /** Nebel vor einer Farbe: rgb kommt dazu, a bleibt von der Farbe übrig. `far` ist die Entfernung der Fläche dahinter, beim Himmel beliebig groß. */
  over(daylight: Daylight, eye: V3, direction: V3, far: F, jitter: F): THREE.Node<'vec4'> {
    return Fn(() => {
      const result = vec4(0, 0, 0, 1).toVar();
      const top = FOG.low + FOG.more;
      const reach = far.min(FOG.reach).toVar();
      // Höhe über dem Boden an beiden Enden. Dazwischen steigt der Boden ungefähr gleichmäßig.
      const from = this.land(eye).height.max(0).toVar();
      const to = this.land(eye.add(direction.mul(reach)) as unknown as V3).height.toVar();
      const slope = to.sub(from).toVar();
      const cross = float(top).sub(from).div(slope.abs().max(1e-3).mul(slope.lessThan(0).select(float(-1), float(1)))).clamp(0, 1).toVar();
      const start = from.greaterThan(top).select(cross, float(0)).mul(reach).toVar();
      const end = to.greaterThan(top).select(from.greaterThan(top).select(float(0), cross), float(1)).mul(reach).toVar();
      If(end.greaterThan(start), () => {
        const depth = float(0).toVar();
        const bright = float(0).toVar();
        const length = end.sub(start).toVar();
        const wind = vec2(...WEST).mul(air.travel.mul(FOG.slow));
        Loop(FOG.steps, ({ i }: { i: THREE.Node<'int'> }) => {
          // Nah dichter gesetzt, dort sieht man die Schwaden am besten.
          const share = float(i).add(jitter).div(FOG.steps).toVar();
          const along = start.add(share.mul(share).mul(length)).toVar();
          const point = eye.add(direction.mul(along)).toVar() as unknown as V3;
          const { height, open } = this.land(point);
          const swirl = texture(this.noise, point.xz.sub(wind).div(FOG.size)).level(float(0)) as unknown as THREE.Node<'vec4'>;
          const bank = smoothstep(0.3, 0.68, swirl.r.mul(0.55).add(swirl.g.mul(0.45))).toVar();
          const tall = bank.mul(FOG.more).add(FOG.low);
          const layer = smoothstep(tall, tall.mul(0.25), height).mul(bank.mul(0.75).add(0.25));
          const dense = layer.mul(mix(float(FOG.built), float(1), open)).mul(smoothstep(...FOG.near, along)).toVar();
          const passed = dense.mul(share.mul(2 / FOG.steps)).mul(length).mul(sunlight.groundFog.mul(FOG.thick)).toVar();
          if (quality.name !== 'mac') bright.addAssign(passed.mul(depth.negate().exp()).mul(daylight.sunlitAir(point)));
          depth.addAssign(passed);
        });
        const cover = exp(depth.negate()).oneMinus().toVar();
        const lit = quality.name === 'mac' ? cover : bright.min(cover);
        const toward = direction.dot(sunlight.direction).max(0).pow(6);
        const veil = daylight.sky.clear(vec3(direction.x, 0.07, direction.z).normalize() as unknown as V3);
        const glow = vec3(sunlight.color as unknown as V3).mul(toward.mul(FOG.glow[1]).add(FOG.glow[0]));
        result.assign(vec4(veil.mul(cover).add(glow.mul(lit)), cover.oneMinus()));
      });
      return result;
    })() as unknown as THREE.Node<'vec4'>;
  }

  dispose(): void {
    this.map.dispose();
  }
}
