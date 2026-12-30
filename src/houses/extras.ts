import { glass, type Kit } from './kit.ts';
import { KIND, surface, type Surface } from './layers.ts';
import { add, type MeshBuilder, type Vec3 } from './mesh.ts';
import { holeOf } from './placing.ts';
import type { Item, Plan } from './plan.ts';
import { onWall, topAt, type Wall } from './walls.ts';

/** Geometrie zu compose.ts: Seitenteile, Glasbausteine, Windschutz, Erker, Farbfelder, Kamin vor der Wand. */

const UP: Vec3 = [0, 1, 0];

export interface Build {
  mesh: MeshBuilder;
  plan: Plan;
  colors: Record<string, Surface>;
  /** Setzt ein Bauteil des Bausatzes. */
  part: (name: keyof Kit & string, frame: { o: Vec3; r: Vec3; up: Vec3; n: Vec3 }, options?: { w?: number; h?: number; colors?: Record<string, Surface> }) => void;
  /** Nur Umrisse: ferne Stufe und Kollision */
  plain: boolean;
}

const axes = (wall: Wall): { r: Vec3; n: Vec3 } => ({ r: [wall.r[0], 0, wall.r[1]], n: [wall.n[0], 0, wall.n[1]] });

/** Scheibe aus satiniertem Glas, u und v um ihre untere Mitte */
function pane(mesh: MeshBuilder, center: Vec3, r: Vec3, n: Vec3, w: number, h: number, seed: number): void {
  const s = glass('frosted', seed, 0);
  const corner = (a: number, b: number) => mesh.vertex(center[0] + r[0] * a, center[1] + b, center[2] + r[2] * a, ...n, a, b, s);
  const [a, b, c, d] = [corner(-w / 2, 0), corner(w / 2, 0), corner(w / 2, h), corner(-w / 2, h)];
  mesh.triangle(a, b, c);
  mesh.triangle(a, c, d);
}

/** Lage des Türblatts in einem breiten Eingang */
export function leafOf(item: Item): { u: number; w: number } {
  const w = item.beside === 'both' ? 1.05 : item.beside ? 1.02 : item.w;
  const u = item.u + (item.beside === 'left' ? (item.w - w) / 2 : item.beside === 'right' ? (w - item.w) / 2 : 0);
  return { u, w };
}

/** Festes Glas neben der Haustür, in der Farbe der Tür gerahmt */
export function sidelights({ mesh, colors }: Build, wall: Wall, item: Item, inset: number): void {
  const { u, w } = leafOf(item);
  const { u0, u1, y0, y1 } = holeOf(item);
  const { r, n } = axes(wall);
  const s = colors.door!;
  for (const [a, b] of [[u0, u - w / 2], [u + w / 2, u1]] as const) {
    if (b - a < 0.15) continue;
    const box = (x: number, y: number, wide: number, high: number) => mesh.box(onWall(wall, x, y, inset + 0.03), r, UP, n, wide, high, 0.07, s, { ao: 0.9 });
    box(a + 0.03, y0, 0.06, y1 - y0);
    box(b - 0.03, y0, 0.06, y1 - y0);
    for (const [y, h] of [[y0, 0.12], [y1 - 0.07, 0.07], [y0 + (y1 - y0) * 0.36, 0.05]] as const) box((a + b) / 2, y, b - a - 0.12, h);
    pane(mesh, onWall(wall, (a + b) / 2, y0 + 0.1, inset + 0.03), r, n, b - a - 0.1, y1 - y0 - 0.15, item.seed);
  }
}

/** Glasbausteine im Treppenhaus: Scheibe hinter einem Raster aus Mörtelfugen */
export function glassBlocks({ mesh }: Build, wall: Wall, item: Item): void {
  const { u0, u1, y0, y1 } = holeOf(item);
  const { r, n } = axes(wall);
  const joint = surface('concrete', '#c6c3b8');
  const out = -0.09;
  pane(mesh, onWall(wall, item.u, y0, out), r, n, item.w, item.h, item.seed);
  const cols = Math.max(2, Math.round((u1 - u0) / 0.2));
  const rows = Math.max(2, Math.round((y1 - y0) / 0.2));
  for (let i = 0; i <= cols; i++) mesh.box(onWall(wall, u0 + ((u1 - u0) * i) / cols, y0, out), r, UP, n, 0.018, y1 - y0, 0.02, joint, { bottom: false });
  for (let i = 0; i <= rows; i++) mesh.box(onWall(wall, item.u, y0 + ((y1 - y0) * i) / rows - 0.009, out), r, UP, n, u1 - u0, 0.018, 0.02, joint);
}

/** Geländer vor einem bodentiefen Fenster */
export function railing({ mesh, plan, colors }: Build, wall: Wall, item: Item): void {
  const { r, n } = axes(wall);
  const w = item.w + 0.12;
  const at = (x: number, y: number) => onWall(wall, item.u + x, item.y + y, 0.05);
  const s = colors.railing!;
  mesh.box(at(0, 0.92), r, UP, n, w, 0.04, 0.04, s, { alongV: true });
  if (plan.style.balcony === 'glass' || plan.style.type === 'villa') {
    pane(mesh, at(0, 0.1), r, n, w - 0.04, 0.8, item.seed);
    pane(mesh, add(at(0, 0.1), n, -0.01), [-r[0], 0, -r[2]], [-n[0], 0, -n[2]], w - 0.04, 0.8, item.seed);
  } else {
    mesh.box(at(0, 0.08), r, UP, n, w, 0.03, 0.03, s, { alongV: true });
    const count = Math.round(w / 0.115);
    for (let i = 1; i < count; i++) mesh.box(at(-w / 2 + (w * i) / count, 0.1), r, UP, n, 0.014, 0.83, 0.014, s, { bottom: false });
  }
  for (const side of [-1, 1]) for (const y of [0.1, 0.9]) mesh.box(add(at(side * (w / 2 - 0.02), y), n, -0.03), r, UP, n, 0.03, 0.03, 0.06, s);
}

/** Verkleidung um die Haustür, zwei Zentimeter vor dem Putz */
export const FIELD_OUT = 0.022;
export function doorField({ mesh, plan }: Build, wall: Wall, item: Item, limit: number): void {
  const { field } = plan.extras;
  if (!field) return;
  const { u0, u1, y0, y1 } = holeOf(item);
  const { r, n } = axes(wall);
  const s = surface(field.layer, field.color, field.layer === 'boards' ? { kind: KIND.plank } : {});
  const top = Math.min(y1 + 0.32, limit);
  const others = plan.items.filter((o) => o !== item && o.wall === item.wall && o.y < top && o.y + o.h > y0).map(holeOf);
  const reach = (from: number, side: number) => {
    let to = from + side * 0.72;
    for (const o of others) {
      if (side > 0 && o.u0 > from - 0.01) to = Math.min(to, o.u0 - 0.12);
      if (side < 0 && o.u1 < from + 0.01) to = Math.max(to, o.u1 + 0.12);
    }
    return Math.min(Math.max(to, 0.04), wall.length - 0.04);
  };
  const [left, right] = [Math.min(reach(u0, -1), u0), Math.max(reach(u1, 1), u1)];
  const strip = (a: number, b: number, c: number, d: number) => {
    if (b - a > 0.05 && d - c > 0.05) mesh.box(onWall(wall, (a + b) / 2, c, FIELD_OUT / 2 - 0.004), r, UP, n, b - a, d - c, FIELD_OUT + 0.004, s, { ao: 0.92 });
  };
  strip(left, u0, y0 - 0.02, top);
  strip(u1, right, y0 - 0.02, top);
  strip(u0, u1, y1, top);
}

/** Feste Glaswand unter dem Vordach auf der Wetterseite des Eingangs */
export function screen({ mesh, plan, colors, plain }: Build, wall: Wall, item: Item, side: number, seed: number): void {
  const { r, n } = axes(wall);
  const u = item.u + side * (item.w / 2 + 0.3);
  if (u < 0.1 || u > wall.length - 0.1 || plan.items.some((o) => o !== item && o.wall === item.wall && Math.abs(o.u - u) < o.w / 2 + 0.05 && o.y < item.y + 2)) return;
  const deep = 0.98;
  const low = item.y - 0.02;
  const high = 2.02;
  const wood = plan.style.canopy === 'canopyWood' || plan.style.canopy === 'canopyGable';
  const s = wood ? colors.wood! : colors.railing!;
  const post = wood ? 0.09 : 0.045;
  const at = (out: number, y: number) => onWall(wall, u, y, out);
  if (plain) {
    mesh.box(at(deep / 2, low), r, UP, n, post, high, deep, s);
    return;
  }
  for (const out of [post / 2, deep - post / 2]) {
    // Der vordere Pfosten steht auf der Stufe oder im Boden.
    const foot = out > 0.5 ? plan.base - 0.3 : low;
    mesh.box(at(out, foot), r, UP, n, post, low + high - foot, post, s, { ao: 0.85 });
  }
  for (const [y, h] of [[0.1, 0.06], [wood ? 0.78 : 1.0, wood ? 0.07 : 0.035], [high - 0.06, 0.06]] as const) mesh.box(at(deep / 2, low + y), r, UP, n, post * 0.8, h, deep - 2 * post, s, { alongV: true });
  if (wood) mesh.box(at(deep / 2, low + 0.14), r, UP, n, 0.025, 0.66, deep - 2 * post, { ...colors.wood!, layer: surface('boards', '#ffffff').layer }, { ao: 0.9 });
  for (const face of [1, -1]) {
    const y = wood ? 0.84 : 0.14;
    pane(mesh, add(at(deep / 2, low + y), r, face * 0.005), [-n[0] * face, 0, -n[2] * face], [r[0] * face, 0, r[2] * face], deep - 2 * post, high - y - 0.05, seed);
  }
}

/** Erker im Erdgeschoss mit eigenem Pultdach */
export function oriels({ mesh, plan, part, colors, plain }: Build, roof: Surface, coat: Surface, foot: Surface): void {
  const { walls, base, style, extras } = plan;
  for (const { wall: index, u, y, w, h, depth } of extras.oriels) {
    const wall = walls[index]!;
    const { r, n } = axes(wall);
    const at = (x: number, up: number, out: number) => onWall(wall, u + x, y + up, out);
    const plinth = Math.max(y - base, 0.12);
    mesh.box(at(0, -(y - base) - 0.5, depth / 2 - 0.02), r, UP, n, w, plinth + 0.5, depth + 0.04, foot, { ao: 0.7, bottom: false });
    const from = plinth - (y - base);
    const sill = 0.82;
    const high = Math.min(1.35, h - sill - 0.15);
    const wide = w - 0.36;
    const beside = depth - 0.26;
    const lateral = beside > 0.4;
    const body = (x: number, up: number, out: number, bw: number, bh: number, bd: number, ao = 0.95) => mesh.box(at(x, up, out), r, UP, n, bw, bh, bd, coat, { ao });
    if (plain) body(0, from, depth / 2, w - 0.03, h - from, depth, 0.85);
    else {
      // Brüstung, Sturz und Eckpfeiler lassen die Öffnungen frei, die Fenster sitzen in der Leibung.
      body(0, from, depth / 2, w - 0.03, sill - from, depth, 0.85);
      body(0, sill + high, depth / 2, w - 0.03, h - sill - high, depth);
      const post = (w - 0.03 - wide) / 2;
      for (const side of [-1, 1]) {
        const x = side * (w / 2 - 0.015 - post / 2);
        if (lateral) {
          body(x, sill, depth - 0.08, post, high, 0.16);
          body(x, sill, 0.05, post, high, 0.1);
        } else body(x, sill, depth / 2, post, high, depth);
      }
    }

    // Dach: flach geneigt, vorn und seitlich mit Überstand
    const [over, rise, thick] = [0.16, 0.24, 0.07];
    const p = (x: number, out: number, up: number) => at(x, h + up, out);
    const half = w / 2 + over;
    const [a, b, c, d] = [p(-half, depth + over, 0), p(half, depth + over, 0), p(half, -0.02, rise), p(-half, -0.02, rise)] as const;
    const lift = (q: Vec3) => add(q, UP, thick);
    mesh.quad(lift(a), lift(b), lift(c), lift(d), roof);
    mesh.quad(b, a, d, c, colors.soffit ?? colors.wood!);
    mesh.quad(a, b, lift(b), lift(a), colors.zinc!);
    mesh.quad(b, c, lift(c), lift(b), colors.zinc!);
    mesh.quad(d, a, lift(a), lift(d), colors.zinc!);
    // Zwickel zwischen Mauer und Dach
    for (const side of [-1, 1]) {
      const x = side * (w / 2 - 0.015);
      const [q0, q1, q2] = [p(x, depth, -0.02), p(x, 0, -0.02), p(x, 0, rise)].map((q) => mesh.vertex(...q, r[0] * side, 0, r[2] * side, q[0] + q[2], q[1] - base, coat, 0.8)) as [number, number, number];
      if (side > 0) mesh.triangle(q0, q1, q2);
      else mesh.triangle(q1, q0, q2);
    }
    if (plain) {
      const dark = surface('plain', '#30363a', { rough: -0.4 });
      const { o } = { o: at(0, 0.9, depth + 0.005) };
      mesh.box(o, r, UP, n, w - 0.5, 1.25, 0.02, dark);
      continue;
    }
    const seed = (index * 0.37 + u * 0.13) % 1;
    const window = (name: string, o: Vec3, right: Vec3, out: Vec3, size: number, k: number) => {
      part(name, { o, r: right, up: UP, n: out }, { w: size, h: high, colors: { glass: glass('glass', (seed + k) % 1, 1 + ((index + k) % 4 | 0), size), frosted: glass('frosted', seed, 0) } });
      mesh.box(add(o, out, 0.06), right, UP, out, size + 0.04, 0.025, 0.12, colors.sill!, { ao: 0.9 });
    };
    window(style.bars ? 'windowBars2' : wide > 1.9 ? 'windowFixed' : 'window2', at(0, sill, depth - 0.07), r, n, wide, 0);
    if (lateral) {
      const mid = 0.1 + beside / 2;
      window('window1', at(w / 2 - 0.085, sill, mid), [-n[0], 0, -n[2]], r, beside, 0.3);
      window('window1', at(-w / 2 + 0.085, sill, mid), n, [-r[0], 0, -r[2]], beside, 0.6);
    }
  }
}

/** Farbfelder zwischen den Fenstern zweier Geschosse */
export function panels({ mesh, plan }: Build): void {
  const s = surface('renderFine', plan.extras.panelColor, { kind: KIND.render });
  for (const { wall: index, u, y0, y1, w } of plan.extras.panels) {
    const wall = plan.walls[index]!;
    const { r, n } = axes(wall);
    mesh.box(onWall(wall, u, y0, 0.004), r, UP, n, w, y1 - y0, 0.026, s, { ao: 0.95 });
  }
}

/** Edelstahlkamin: vom Anschluss über dem Sockel gerade durch den Dachüberstand nach oben */
export function flue({ mesh, plan, colors }: Build): void {
  const at = plan.extras.flue;
  if (!at) return;
  const wall = plan.walls[at.wall]!;
  const { r, n } = axes(wall);
  const [low, high] = [plan.base + 0.35, Math.max(topAt(wall, at.u) + 1.25, wall.top + 0.1)];
  const out = 0.24;
  const p = (y: number) => onWall(wall, at.u, y, out);
  const s = { ...colors.steel!, metal: 0.85 };
  mesh.tube([p(low), p(high)], 0.095, 14, s);
  for (const [y, h] of [[low - 0.02, 0.05], [high - 0.02, 0.04]] as const) mesh.tube([p(y), p(y + h)], 0.115, 14, s);
  mesh.group('flueTop');
  mesh.tube([p(high + 0.12), p(high + 0.19)], 0.14, 12, s);
  mesh.box(p(high + 0.18), r, UP, n, 0.24, 0.015, 0.24, s);
  mesh.tube([p(high), p(high + 0.14)], 0.05, 8, s);
  mesh.group('flue');
  mesh.tube([p(low + 0.45), onWall(wall, at.u, low + 0.45, -0.02)], 0.07, 10, s);
  for (let y = low + 1.1; y < topAt(wall, at.u) - 0.3; y += 1.9) {
    mesh.tube([p(y), p(y + 0.05)], 0.108, 12, colors.zinc!);
    mesh.box(onWall(wall, at.u, y + 0.01, out / 2 - 0.04), r, UP, n, 0.03, 0.03, out - 0.06, colors.zinc!);
  }
}
