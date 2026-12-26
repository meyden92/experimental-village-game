import { LAYERS, LAYER_NAMES, type Surface } from './layers.ts';

export type Vec3 = [number, number, number];

export interface MeshData {
  /** x, y, z relativ zur Zellenecke */
  position: Float32Array;
  /** snorm8 × 4 */
  normal: Int8Array;
  uv: Float32Array;
  /** sRGB-Farbe und Umgebungsverdeckung, unorm8 × 4 */
  color: Uint8Array;
  /** Ebene, Rauheit, Metall, Art, unorm8 × 4 */
  surface: Uint8Array;
  index: Uint32Array;
}

const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));

/** Sammelt Ecken und Dreiecke eines Netzes, Koordinaten in Weltmetern. */
export class MeshBuilder {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];
  private readonly material: number[] = [];
  private readonly index: number[] = [];
  private readonly origin: readonly [number, number];
  /** Bauteile in der Reihenfolge ihrer Dreiecke, nur für die Ausgabe nach Blender */
  readonly groups: { name: string; triangle: number }[] | null;

  constructor(origin: readonly [number, number], grouped = false) {
    this.origin = origin;
    this.groups = grouped ? [] : null;
  }

  /** Alles, was jetzt folgt, gehört zu diesem Bauteil. */
  group(name: string): void {
    this.groups?.push({ name, triangle: this.triangles });
  }

  get triangles(): number {
    return this.index.length / 3;
  }

  /** u und v in Metern auf der Fläche. ao: 1 frei, 0 verdeckt. */
  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, s: Surface, ao = 1): number {
    const [su, sv] = LAYERS[LAYER_NAMES[s.layer]!];
    this.position.push(x - this.origin[0], y, z - this.origin[1]);
    this.normal.push(Math.round(nx * 127), Math.round(ny * 127), Math.round(nz * 127), 0);
    this.uv.push(u / su, v / sv);
    this.color.push(byte(s.color[0]), byte(s.color[1]), byte(s.color[2]), byte(ao));
    this.material.push(s.layer, byte(s.rough * 0.5 + 0.5), byte(s.metal), s.kind);
    return this.position.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.index.push(a, b, c);
  }

  /** Viereck a b c d gegen den Uhrzeigersinn, u von a nach b, v von a nach d. */
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, s: Surface, options: { ao?: readonly number[]; u0?: number; v0?: number; alongV?: boolean } = {}): void {
    const n = cross(sub(b, a), sub(d, a));
    if (length(n) < 1e-9) {
      const m = cross(sub(c, b), sub(a, b));
      if (length(m) < 1e-9) return;
      n[0] = m[0];
      n[1] = m[1];
      n[2] = m[2];
    }
    normalize(n);
    const { ao, u0 = 0, v0 = 0, alongV = false } = options;
    const w = length(sub(b, a));
    const h = length(sub(d, a));
    const corners: [Vec3, number, number][] = [[a, 0, 0], [b, w, 0], [c, w, h], [d, 0, h]];
    const [i0, i1, i2, i3] = corners.map(([p, u, v], i) =>
      this.vertex(...p, ...n, (alongV ? v : u) + u0, (alongV ? u : v) + v0, s, ao?.[i] ?? 1),
    ) as [number, number, number, number];
    this.triangle(i0, i1, i2);
    this.triangle(i0, i2, i3);
  }

  /** Quader mit Kanten entlang r, up, n um den Mittelpunkt der Grundfläche. */
  box(center: Vec3, r: Vec3, up: Vec3, n: Vec3, w: number, h: number, d: number, s: Surface, options: { ao?: number; bottom?: boolean; alongV?: boolean } = {}): void {
    const p = (a: number, b: number, c: number): Vec3 => [
      center[0] + r[0] * a * w * 0.5 + up[0] * b * h + n[0] * c * d * 0.5,
      center[1] + r[1] * a * w * 0.5 + up[1] * b * h + n[1] * c * d * 0.5,
      center[2] + r[2] * a * w * 0.5 + up[2] * b * h + n[2] * c * d * 0.5,
    ];
    const ao = [options.ao ?? 1, options.ao ?? 1, 1, 1];
    const o = { ao, alongV: options.alongV };
    this.quad(p(-1, 0, 1), p(1, 0, 1), p(1, 1, 1), p(-1, 1, 1), s, o);
    this.quad(p(1, 0, -1), p(-1, 0, -1), p(-1, 1, -1), p(1, 1, -1), s, o);
    this.quad(p(1, 0, 1), p(1, 0, -1), p(1, 1, -1), p(1, 1, 1), s, o);
    this.quad(p(-1, 0, -1), p(-1, 0, 1), p(-1, 1, 1), p(-1, 1, -1), s, o);
    this.quad(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1), s, { alongV: options.alongV });
    if (options.bottom !== false) this.quad(p(-1, 0, -1), p(1, 0, -1), p(1, 0, 1), p(-1, 0, 1), s, { alongV: options.alongV });
  }

  /** Rohr entlang einer Linie. */
  tube(path: readonly Vec3[], radius: number, sides: number, s: Surface): void {
    let prev: number[] | null = null;
    let side: Vec3 | null = null;
    let run = 0;
    path.forEach((p, i) => {
      const t = normalize(sub(path[Math.min(i + 1, path.length - 1)]!, path[Math.max(i - 1, 0)]!));
      const ref: Vec3 = side ? cross(side, t) : Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      side = normalize(cross(t, ref));
      const up = cross(side, t);
      if (i > 0) run += length(sub(p, path[i - 1]!));
      const ring: number[] = [];
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        const [c, d] = [Math.cos(a), Math.sin(a)];
        const n: Vec3 = [side[0] * c + up[0] * d, side[1] * c + up[1] * d, side[2] * c + up[2] * d];
        ring.push(this.vertex(p[0] + n[0] * radius, p[1] + n[1] * radius, p[2] + n[2] * radius, ...n, a * radius, run, s));
      }
      if (prev) {
        for (let k = 0; k < sides; k++) {
          this.triangle(prev[k]!, ring[k + 1]!, prev[k + 1]!);
          this.triangle(prev[k]!, ring[k]!, ring[k + 1]!);
        }
      }
      prev = ring;
    });
  }

  finish(): MeshData {
    return {
      position: new Float32Array(this.position),
      normal: new Int8Array(this.normal),
      uv: new Float32Array(this.uv),
      color: new Uint8Array(this.color),
      surface: new Uint8Array(this.material),
      index: new Uint32Array(this.index),
    };
  }
}

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export function normalize(a: Vec3): Vec3 {
  const l = length(a) || 1;
  a[0] /= l;
  a[1] /= l;
  a[2] /= l;
  return a;
}
