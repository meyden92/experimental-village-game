import type { Hole } from './walls.ts';
import { onWall, topAt } from './walls.ts';
import { add, cross, normalize, type MeshBuilder, type Vec3 } from './mesh.ts';
import { surface } from './layers.ts';
import { holeOf } from './placing.ts';
import type { Plan } from './plan.ts';
import { randomOf } from './context.ts';
import type { Detail } from './house.ts';

/** Kletterpflanze an der Wand: Efeu und Wilder Wein haften selbst, die Rose wächst am Spalier. */
export type ClimberKind = 'ivy' | 'vine' | 'rose';

export interface Climber {
  kind: ClimberKind;
  wall: number;
  /** Wurzel, dazu halbe Breite und Höhe des Bewuchses */
  u: number;
  half: number;
  height: number;
}

const GREENS: Record<ClimberKind, readonly string[]> = {
  ivy: ['#33491f', '#3d5526', '#2c411c', '#4a6430'],
  vine: ['#55772f', '#64873a', '#48692a', '#73924a'],
  rose: ['#46642e', '#547439', '#3b5727'],
};
const BLOOMS = ['#b3262b', '#d98a9c', '#e6dfd4', '#c2486a'];
/** Je Stufe: jedes wievielte Blatt gebaut wird und wie viel größer es dafür ist */
const LEAVES: Record<Exclude<Detail, 'solid'>, readonly [number, number]> = { near: [1, 1], shade: [4, 1.9], mid: [5, 2.1], far: [22, 4.2] };
/** Vor Türen und ihren Vordächern bleibt die Wand frei. */
const DOOR_ROOM = 1.7;

const UP: Vec3 = [0, 1, 0];

/** Sucht eine freie Stelle; room: Platz vor jeder Wand in Metern. */
export function climberOf(plan: Plan, room: readonly number[], kind: ClimberKind): Climber | undefined {
  const random = randomOf(`${plan.building.id}/ranken`);
  const spots = plan.walls.flatMap((wall, i) => (wall.grounded && wall.length > 3.5 && room[i]! > 1.5 && !plan.balconies.some((b) => b.wall === i) ? [i] : []));
  if (!spots.length) return undefined;
  for (let attempt = 0; attempt < 14; attempt++) {
    const i = spots[Math.floor(random() * spots.length)]!;
    const wall = plan.walls[i]!;
    const half = kind === 'rose' ? 0.6 : Math.min(1.2 + random() * 1.6, wall.length / 2 - 0.5);
    const u = half * 0.6 + 0.4 + random() * (wall.length - half * 1.2 - 0.8);
    const height = Math.min(kind === 'rose' ? 2.2 : 2.6 + random() * 3, topAt(wall, u) - plan.base - 0.35);
    if (height < 2 || plan.joints.some(([x, z]) => Math.hypot(x - onWall(wall, u, 0)[0], z - onWall(wall, u, 0)[2]) < half + 0.6)) continue;
    const free = plan.items.every((item) => {
      if (item.wall !== i) return true;
      const gap = Math.abs(item.u - u) - item.w / 2;
      return item.kind === 'window' ? gap > (kind === 'rose' ? half + 0.12 : 0.15) || item.y > plan.base + 3 : gap > (item.kind === 'cellar' ? 0.25 : half + DOOR_ROOM);
    });
    if (free) return { kind, wall: i, u, half, height };
  }
  return undefined;
}

export function buildClimber(mesh: MeshBuilder, plan: Plan, detail: Detail): void {
  const { climber, base, items } = plan;
  if (!climber || detail === 'solid') return;
  const { kind, u: root, half, height } = climber;
  const wall = plan.walls[climber.wall]!;
  const random = randomOf(`${plan.building.id}/blätter`);
  const [every, scale] = LEAVES[detail];
  const n: Vec3 = [wall.n[0], 0, wall.n[1]];
  const r: Vec3 = [wall.r[0], 0, wall.r[1]];
  // Fensterläden stehen neben der Öffnung, auch sie bleiben frei.
  const holes: Hole[] = items.filter((i) => i.wall === climber.wall).map((i) => {
    const hole = holeOf(i);
    const side = i.blinds ? i.w * 0.56 : 0.05;
    return { u0: hole.u0 - side, u1: hole.u1 + side, y0: hole.y0 - 0.12, y1: hole.y1 + 0.04 };
  });
  const holeAt = (u: number, y: number, rim: number) => holes.find((h) => u > h.u0 - rim && u < h.u1 + rim && y > h.y0 - rim && y < h.y1 + rim);
  const greens = GREENS[kind].map((hex) => surface('plain', hex, { rough: 0.05 }));
  const bark = surface('timber', kind === 'ivy' ? '#5b4a38' : '#4b3a2c');
  const bloom = surface('plain', BLOOMS[Math.floor(random() * BLOOMS.length)]!, { rough: 0.1 });
  const lift = kind === 'rose' ? 0.06 : 0.012;
  let count = 0;

  /** Blatt mit Knick in der Mittelrippe, die Spitze hängt. */
  const leaf = (u: number, y: number) => {
    const [size, out, turn, lean, tone, sway] = [0.06 + random() * 0.055, lift + 0.02 + random() ** 1.6 * (kind === 'rose' ? 0.16 : 0.12), (random() - 0.5) * 1.8, 0.15 + random() * 0.7, random(), (random() - 0.5) * 0.9];
    if (count++ % every) return;
    const s = size * scale * (kind === 'rose' ? 0.62 : 1);
    if (y > topAt(wall, u) - 0.12 || u < 0.1 || u > wall.length - 0.1 || holeAt(u, y, 0)) return;
    const down = normalize(add(add([0, -Math.cos(turn), 0], r, Math.sin(turn)), n, lean * 0.6));
    const face = normalize(add(add(n, UP, lean * 0.6), r, sway));
    const side = normalize(cross(down, face));
    const front = cross(side, down);
    const at = onWall(wall, u, y, out);
    const ao = 0.45 + 0.55 * Math.min(out / 0.12, 1);
    // Außen stehen die jungen, hellen Blätter.
    const green = greens[Math.floor(tone * greens.length)]!;
    const glow = 0.8 + 0.45 * Math.min(out / 0.13, 1) + (tone * 37 % 1) * 0.15;
    const paint = { ...green, color: green.color.map((c) => Math.min(1, c * glow)) as [number, number, number] };
    const point = (along: number, across: number) => add(add(at, down, s * along), side, s * across);
    const [tip, left, right] = [point(1.15, 0), point(0.5, 0.6), point(0.5, -0.6)];
    const [a, b] = [normalize(add([...front], side, 0.35)), normalize(add([...front], side, -0.35))];
    const vertex = (p: Vec3, normal: Vec3, dim = 1) => mesh.vertex(...p, ...normal, 0, 0, paint, ao * dim);
    const wound = cross(add(left, at, -1), add(tip, at, -1));
    const flip = wound[0] * front[0] + wound[1] * front[1] + wound[2] * front[2] < 0;
    const face3 = (p: number, q: number, t: number) => (flip ? mesh.triangle(p, t, q) : mesh.triangle(p, q, t));
    if (detail !== 'near') {
      face3(vertex(at, a, 0.75), vertex(left, a), vertex(tip, a));
      face3(vertex(at, b, 0.75), vertex(tip, b), vertex(right, b));
      return;
    }
    // Aus der Nähe herzförmig: am Stiel breit, zur Spitze schmal
    const [sa, sb] = [vertex(at, a, 0.7), vertex(at, b, 0.7)];
    const [ta, tb] = [vertex(tip, a), vertex(tip, b)];
    const [la, rb] = [vertex(left, a), vertex(right, b)];
    face3(sa, vertex(point(-0.08, 0.44), a), la);
    face3(sa, la, ta);
    face3(sb, rb, vertex(point(-0.08, -0.44), b));
    face3(sb, tb, rb);
  };

  if (kind === 'rose' && detail !== 'far') {
    const slat = surface('timber', '#8a7a64');
    for (let i = 0; i < 5; i++) mesh.box(onWall(wall, root - half + 0.08 + (i * (half * 2 - 0.16)) / 4, base + 0.1, 0.045), r, UP, n, 0.028, height - 0.1, 0.016, slat);
    for (let i = 0; i < 6; i++) mesh.box(onWall(wall, root, base + 0.3 + (i * (height - 0.5)) / 5, 0.06), r, UP, n, half * 2, 0.028, 0.014, slat, { alongV: true });
  }

  const stems = kind === 'rose' ? 5 : Math.round(5 + half * 4);
  for (let k = 0; k < stems; k++) {
    const share = stems > 1 ? (k / (stems - 1)) * 2 - 1 : 0;
    let u = root + share * (kind === 'rose' ? 0.42 : 0.18);
    let y = base + 0.02;
    const goal = root + share * half * (0.7 + random() * 0.3);
    const reach = base + height * (1 - share * share * 0.45) * (0.75 + random() * 0.25);
    const path: Vec3[] = [onWall(wall, u, base - 0.1, lift + 0.01)];
    let bend = 0;
    for (let step = 0; step < 90 && y < reach; step++) {
      bend = bend * 0.7 + (random() - 0.5) * 0.09;
      let du = (goal - u) * 0.09 + bend;
      let dy = 0.1 + random() * 0.05;
      const hole = holeAt(u + du, y + dy, 0.12);
      if (hole) {
        // Um das Fenster herum, auf der näheren Seite
        du = u > (hole.u0 + hole.u1) / 2 ? 0.12 : -0.12;
        if (y < hole.y0 && u > hole.u0 && u < hole.u1) dy = 0.01;
      }
      u += du;
      y += dy;
      if (u < 0.15 || u > wall.length - 0.15 || y > topAt(wall, u) - 0.25) break;
      if (step % 3 === 0) path.push(onWall(wall, u, y, lift + 0.01));
      const thick = kind === 'rose' ? 0.15 : 0.24;
      const leaves = y < base + 0.5 && kind !== 'ivy' ? 3 : kind === 'rose' ? 13 : 8;
      for (let j = 0; j < leaves; j++) leaf(u + (random() + random() - 1) * thick, y + (random() - 0.5) * 0.2);
      if (kind === 'rose' && step > 4 && random() < 0.5) {
        const p = onWall(wall, u + (random() - 0.5) * 0.25, y, 0.13 + random() * 0.08);
        const s = 0.035 + random() * 0.02;
        if (detail === 'near') {
// Drei verdrehte Lagen, innen heller
          const pale = { ...bloom, color: bloom.color.map((c) => Math.min(1, c * 1.18 + 0.03)) as [number, number, number] };
          for (const [q, d, turn] of [[s, 0, 0.2], [s * 0.86, 0.012, 1], [s * 0.5, 0.024, 0.5]] as const) {
            const [c, e] = [Math.cos(turn), Math.sin(turn)];
            const across = add([r[0] * c, 0, r[2] * c], UP, e);
            const above = add([-r[0] * e, 0, -r[2] * e], UP, c);
            mesh.box(add(add(p, above, -q), n, d), across, above, n, q * 2, q * 2, 0.018, d > 0.02 ? pale : bloom);
          }
        } else if (detail !== 'far') mesh.box(add(p, UP, -s), r, UP, n, s * 2, s * 2, 0.03, bloom);
      }
    }
    if (detail !== 'far' && path.length > 1) mesh.tube(path, k === 0 && kind !== 'rose' ? 0.022 : 0.01, detail === 'near' ? 5 : 3, bark);
  }
}
