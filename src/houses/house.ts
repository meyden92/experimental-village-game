import { KIND, layerOf, LAYERS, rgb as rgbOf, surface, TILES_PER_LAYER, type LayerName, type Surface } from './layers.ts';
import { add, cross, dot, length, MeshBuilder, normalize, sub, type Vec3 } from './mesh.ts';
import { glass, place, type Frame, type Kit, type Palette } from './kit.ts';
import { holeOf } from './placing.ts';
import { isResidential, type Balcony, type Item, type Plan } from './plan.ts';
import type { Attached } from './attached.ts';
import type { Site } from './context.ts';
import { randomOf } from './context.ts';
import { buildSlab, roofOf, type RoofEdge, type RoofPlane } from './roof.ts';
import { doorField, FIELD_OUT, flue, glassBlocks, leafOf, oriels, panels, railing, screen, sidelights, type Build } from './extras.ts';
import { buildClimber } from './climber.ts';
import { paletteOf, plankColor, type Style } from './style.ts';
import { buildWall, fits, footDirt, occlusion, onWall, topAt, type Band, type Wall } from './walls.ts';
import type { Cover, Glazing, Parapet, RoofBox, RoofTerrace, SolarField } from './survey.ts';

/** near: alle Bauteile, shade: gleicher Umriss für den Schatten von near, mid: einfache Bauteile, far: nur Flächen, solid: Körper für die Kollision */
export type Detail = 'near' | 'shade' | 'mid' | 'far' | 'solid';

const UP: Vec3 = [0, 1, 0];
const REVEAL = 0.22;
const SHADE = 1.2;
const GROUND = 0.5;
const TILE_WIDTH = LAYERS.pantile[0] / TILES_PER_LAYER;
const TILE_ROW = LAYERS.pantile[1] / TILES_PER_LAYER;

/** Oben am Dach kommt niemand nah genug heran, um die feine Fassung zu sehen. */
const ON_ROOF = new Set(['ridgeTile', 'vergeTile', 'snowGuard', 'gutterBracket', 'pipeClamp', 'dish', 'snowLog', 'roofStep', 'antenna', 'chimneyHood', 'chimneyCap', 'chimneyPots', 'chimneyCowl', 'solarModule', 'ventPipe']);

interface Job {
  mesh: MeshBuilder;
  plan: Plan;
  kit: Kit;
  detail: Detail;
  lod: 0 | 1;
  roof: RoofPlane[];
  thickness: number;
  colors: Record<string, Surface>;
  /** legt Lage und Auswahl der Bauteile fest, in jeder Stufe gleich */
  random: () => number;
  /** Alterung und einzelne Ziegel; nicht jede Stufe hat sie, darum ein eigener Strom */
  aging: () => number;
  /** An dieser Tür hängt die Hausnummer. */
  frontDoor: Item | undefined;
}

/** Dachflächen mit Überstand und die Dicke des Dachs. */
export function roofFor({ style, building }: Plan, site: Site): { planes: RoofPlane[]; thickness: number } {
  const thin = style.roofLayer === 'felt' || style.roofLayer === 'trapezoid';
  return {
    planes: roofOf(building, { eave: style.eave, verge: style.verge }, site),
    thickness: style.type === 'garageFlat' ? 0.26 : thin ? 0.14 : 0.2,
  };
}

export function buildHouse(mesh: MeshBuilder, plan: Plan, site: Site, kit: Kit, detail: Detail): void {
  const { style, building } = plan;
  const { planes, thickness } = roofFor(plan, site);
  const job: Job = {
    mesh,
    plan,
    kit,
    detail,
    lod: detail === 'near' ? 0 : 1,
    roof: planes,
    thickness,
    colors: paletteOf(style),
    random: randomOf(`${building.id}/bau`),
    aging: randomOf(`${building.id}/alterung`),
    frontDoor: frontDoorOf(plan, site),
  };
  if (plan.attached) {
    if (plan.attached.bay) bay(job, plan.attached.bay.bottom);
    else balconyTower(job, plan.attached);
    return;
  }
  if (style.type === 'carport') {
    carport(job, site);
    roofs(job);
    return;
  }
  walls(job);
  roofs(job);
  if (detail === 'far') {
    for (const item of plan.items) panel(job, item);
    extras(job);
    gutters(job);
    solar(job);
    for (const spec of plan.survey.covers ?? []) cover(job, spec);
    surveyRoof(job);
    if (isResidential(style) || plan.survey.onRoof) onRoof(job);
    buildClimber(mesh, plan, detail);
    return;
  }
  for (const item of plan.items) opening(job, item);
  if (detail !== 'solid') relief(job);
  extras(job);
  for (const b of plan.balconies) balcony(job, b);
  if (detail === 'solid') return;
  barnTimber(job);
  bareBrick(job);
  buildClimber(mesh, plan, detail);
  gutters(job);
  solar(job);
  for (const spec of plan.survey.covers ?? []) cover(job, spec);
  surveyRoof(job);
  if (isResidential(style) || plan.survey.onRoof) onRoof(job);
}

function wallFrame(wall: Wall, u: number, y: number, out = 0): Frame {
  return { o: onWall(wall, u, y, out), r: [wall.r[0], 0, wall.r[1]], up: UP, n: [wall.n[0], 0, wall.n[1]] };
}

function paint({ colors }: Job, over: Record<string, Surface> = {}): Palette {
  return (role, layer) => {
    const known = over[role] ?? colors[role] ?? colors.trim!;
    if (layer === 'plain' || known.kind !== KIND.solid) return known;
    return { ...known, layer: layerOf(layer) };
  };
}

function part(job: Job, name: string, frame: Frame, options: Parameters<typeof place>[5] & { colors?: Record<string, Surface> } = {}): void {
  job.mesh.group(name);
  place(job.mesh, job.kit[name]!, ON_ROOF.has(name) ? 1 : job.lod, frame, paint(job, options.colors), options);
  job.mesh.group('');
}

function build(job: Job): Build {
  const { mesh, plan, colors, detail } = job;
  return { mesh, plan, colors, part: (name, frame, options) => part(job, name, frame, options), plain: detail === 'far' || detail === 'solid' };
}

function extras(job: Job): void {
  const { plan: { style, extras: own }, detail } = job;
  const b = build(job);
  if (own.oriels.length) oriels(b, roofSurface(style), render(style.wallLayer, style.wall), footSurface(style));
  if (detail === 'solid') return;
  if (own.panels.length) panels(b);
  if (own.flue) flue(b);
}

// ---------------------------------------------------------------- Wände

function render(layer: LayerName, color: string): Surface {
  return surface(layer, color, { kind: layer.startsWith('render') ? KIND.render : layer === 'boards' ? KIND.plank : KIND.solid });
}

/** Höhe, ab der die Wand ihre zweite Oberfläche trägt. */
function upperFrom({ style, base, floor }: Plan, wall: Wall): number {
  if (!style.upper) return Number.POSITIVE_INFINITY;
  const eave = Math.min(topAt(wall, 0.05), topAt(wall, wall.length - 0.05));
  switch (style.upper.from) {
    case 'middle': return base + Math.max((eave - base) * 0.55, 1.6);
    case 'storey': return floor + style.storeyHeight;
    case 'fascia': return eave - Math.min(1.1, (eave - base) * 0.22);
    case 'gable': return eave - 0.05;
  }
}

/** Wie viel Spritzschmutz die Wand über dem Sockel trägt: Ställe viel, frisch gestrichene Häuser wenig, die eigenen Modelle rechnen ihren selbst. */
const soilOf = ({ type, realTiles }: Style): number => (realTiles ? 0 : type === 'barn' ? 0.8 : type === 'shed' ? 0.7 : type === 'settler' ? 0.55 : type === 'villa' ? 0.2 : 0.35);

function footSurface(style: Style): Surface {
  return render(style.baseLayer ?? (style.wallLayer === 'boards' || style.wallLayer === 'trapezoid' ? 'renderOld' : 'renderFine'), style.base);
}

function walls({ mesh, plan, detail }: Job): void {
  const { style, base, items } = plan;
  const main = render(style.wallLayer, style.wall);
  const foot = footSurface(style);
  plan.walls.forEach((wall, i) => {
    const bands: Band[] = [];
    if (wall.grounded) bands.push({ until: base + style.baseHeight, surface: foot });
    const clad = plan.extras.clad.get(i);
    if (clad) bands.push({ until: Number.POSITIVE_INFINITY, surface: render(clad.layer, clad.color) });
    else if (style.upper) {
      bands.push({ until: upperFrom(plan, wall), surface: main }, { until: Number.POSITIVE_INFINITY, surface: render(style.upper.layer, style.upper.color) });
    } else bands.push({ until: Number.POSITIVE_INFINITY, surface: main });
    buildWall(mesh, wall, base, {
      bands,
      holes: detail === 'far' ? [] : items.filter((item) => item.wall === i).map(holeOf),
      below: GROUND,
      reveal: REVEAL,
      shade: detail === 'solid' ? 0 : SHADE,
      soil: detail === 'solid' || detail === 'far' ? 0 : soilOf(style),
    });
  });
}

// ---------------------------------------------------------------- Öffnungen

function opening(job: Job, item: Item): void {
  const { mesh, plan, detail } = job;
  const { style } = plan;
  const wall = plan.walls[item.wall]!;
  const { u0, u1, y0, y1 } = holeOf(item);
  if (detail === 'solid') {
    const p = (u: number, y: number) => onWall(wall, u, y, -REVEAL + 0.02);
    mesh.quad(p(u0, y0), p(u1, y0), p(u1, y1), p(u0, y1), job.colors.trim!);
    if (item.kind === 'window') {
      const { o, r, up, n } = wallFrame(wall, item.u, y0 - 0.02, 0.0);
      mesh.box(o, r, up, n, item.w, 0.03, 0.11, job.colors.trim!);
    }
    if (hasSteps(plan, item)) steps(job, wall, item);
    return;
  }
  const panes = {
    glass: glass('glass', item.seed, item.curtain, item.w),
    frosted: glass('frosted', item.seed, 0),
  };
  const inset = item.kind === 'window' || item.kind === 'terrace' ? -REVEAL + 0.035 : -REVEAL + 0.06;
  if (item.part === 'oriel') return;
  if (item.part === 'glassBlocks') {
    glassBlocks(build(job), wall, item);
    return;
  }
  const leaf = leafOf(item);
  part(job, item.part, wallFrame(wall, leaf.u, y0, inset), { w: leaf.w, h: item.h, colors: panes, mirror: item.beside ? item.beside === 'left' : item.seed > 0.5 });
  if (item.beside) sidelights(build(job), wall, item, inset);
  if (item.kind === 'terrace' && y0 > plan.floor + 1 && !plan.balconies.some((b) => b.wall === item.wall && Math.abs(b.u - item.u) < b.w / 2 && Math.abs(b.y - y0) < 0.3)) railing(build(job), wall, item);

  if (item.kind === 'window') {
    const sill = plan.style.type === 'settler' ? 'sillStone' : 'sillMetal';
    // Knapper Überstand: von unten flach gesehen ist die Unterseite sonst ein schwarzer Schlitz.
    part(job, sill, wallFrame(wall, item.u, y0, -0.035), { w: item.w + 0.04 });
    // Hinten schließt die Bank bis unter den Rahmen an.
    const { o, r, up, n } = wallFrame(wall, item.u, y0 + 0.004, -REVEAL / 2 - 0.065);
    mesh.box(o, r, up, n, item.w, 0.016, REVEAL - 0.11, sill === 'sillStone' ? job.colors.stone! : job.colors.sill!, { ao: 0.7, bottom: false });
    if (detail === 'near') wear(job, wall, item);
    if (style.surround) surround(job, wall, item);
    if (item.blinds) {
      const name = style.shutter === 'boards' ? 'blindBoards' : style.shutter === 'panel' ? 'blindPanel' : 'blind';
      for (const side of [-1, 1]) {
        part(job, name, wallFrame(wall, item.u + side * (item.w * 0.75 + 0.03), y0 + 0.01, 0.012), { w: item.w / 2, h: item.h - 0.02, mirror: side > 0 });
      }
    }
  }
  if ((item.kind === 'window' || item.kind === 'terrace') && item.w > 0.68) rollerShutter(job, wall, item, inset);
  if (style.flowers && item.kind === 'window' && item.w > 0.9 && item.closed === 0 && item.seed > 0.3 && fits(wall, { u0: item.u - item.w / 2, u1: item.u + item.w / 2, y0: y0 - 0.45, y1: y0 }, 0, 0) && y0 > plan.floor + 0.5 && !plan.balconies.some((b) => b.wall === item.wall && Math.abs(b.u - item.u) < b.w / 2 && b.y < y0 && b.y > y0 - 1.5)) {
    part(job, 'flowerBox', wallFrame(wall, item.u, y0 - 0.05, 0.055), { w: item.w - 0.12, mirror: item.seed > 0.65 });
  }
  if (style.awning && item.kind === 'terrace' && y0 < plan.floor + 0.3 && Math.min(topAt(wall, u0 - 0.2), topAt(wall, u1 + 0.2), eaveOver(job, wall, item.u)) > y1 + 0.5) {
    part(job, 'awning', wallFrame(wall, item.u, y1 + 0.22), { w: item.w + 0.7 });
  }
  if (item.kind === 'door' && isResidential(style) && y0 < plan.floor + 0.3) entrance(job, wall, item);
  else if (hasSteps(plan, item)) steps(job, wall, item);
}

/** Stufen gibt es nur vor Türen im Erdgeschoss. Gilt für Bild und Kollision, sonst steht vor jeder Heuluke eine unsichtbare Treppe. */
function hasSteps({ base, floor, style }: Plan, { kind, y }: Item): boolean {
  if (y >= floor + 0.3) return false;
  return kind === 'door' ? isResidential(style) || y > base + 0.2 : kind === 'terrace' && y > base + 0.2;
}

/**
 * Dieselbe Wand noch einmal, 3 mm davor: dirt (Läufer) und crack (Risse) stehen in den Ecken,
 * am Rand sind beide 0, darum sieht man die Kante nicht.
 */
function patch({ mesh, plan }: Job, wall: Wall, [u0, u1]: [number, number], [y0, y1]: [number, number], at: (s: number, t: number) => { dirt?: number; crack?: number }): void {
  const { style, base } = plan;
  if (plan.extras.clad.has(plan.walls.indexOf(wall))) return;
  const change = upperFrom(plan, wall);
  if (y0 < change && y1 > change) return;
  const [layer, color] = y0 >= change ? [style.upper!.layer, style.upper!.color] : [style.wallLayer, style.wall];
  if (!layer.startsWith('render')) return;
  if (u0 < 0.02 || u1 > wall.length - 0.02 || y0 < base + style.baseHeight + 0.01 || y1 - y0 < 0.15 || y1 > Math.min(topAt(wall, u0), topAt(wall, u1))) return;
  const wallSurface = render(layer, color);
  const n = 4;
  const rows = Array.from({ length: n + 1 }, (_, r) =>
    Array.from({ length: n + 1 }, (_, c) => {
      const [u, y] = [u0 + ((u1 - u0) * c) / n, y0 + ((y1 - y0) * r) / n];
      const { dirt = 0, crack = 0 } = at(c / n, r / n);
      return mesh.vertex(...onWall(wall, u, y, 0.003), wall.n[0], 0, wall.n[1], u, y - base, { ...wallSurface, metal: Math.max(dirt, wall.grounded ? footDirt(base, soilOf(style), y) : 0), rough: crack }, occlusion(wall, base, SHADE, u, y));
    }),
  );
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      mesh.triangle(rows[r]![c]!, rows[r]![c + 1]!, rows[r + 1]![c + 1]!);
      mesh.triangle(rows[r]![c]!, rows[r + 1]![c + 1]!, rows[r + 1]![c]!);
    }
  }
}

/** Läufer unter der Fensterbank, Risse an den Fensterecken. */
function wear(job: Job, wall: Wall, item: Item): void {
  const { plan: { items, base, style }, aging: random } = job;
  const { u0, u1, y0, y1 } = holeOf(item);
  const clear = (a: number, b: number, c: number, d: number) => !items.some((o) => o !== item && o.wall === item.wall && a < o.u + o.w / 2 + 0.05 && b > o.u - o.w / 2 - 0.05 && c < o.y + o.h + 0.05 && d > o.y - 0.1);
  const top = y0 - 0.012;
  const drop = Math.max(base + style.baseHeight + 0.02, top - 0.6 - random() * 0.8);
  const [a, b] = [u0 - 0.14, u1 + 0.14];
  if (clear(a, b, drop, top)) patch(job, wall, [a, b], [drop, top], (s, t) => ({ dirt: s === 0 || s === 1 ? 0 : t * (s === 0.5 ? 0.55 : 1) }));
  for (const side of [-1, 1]) {
    for (const up of [0, 1]) {
      if (random() > 0.6) continue;
      const u = side < 0 ? u0 : u1;
      const [c0, c1] = side < 0 ? [u - 0.62, u - 0.001] : [u + 0.001, u + 0.62];
      const [d0, d1] = up ? [y1 - 0.1, y1 + 0.5] : [y0 - 0.62, y0 - 0.013];
      if (!up && clear(a, b, drop, top)) continue;
      if (clear(c0, c1, d0, d1)) patch(job, wall, [c0, c1], [d0, d1], (s, t) => ({ crack: Math.max(0, 1 - Math.hypot(side < 0 ? 1 - s : s, up ? t - 0.2 : 1 - t) * 1.25) * (s === (side < 0 ? 0 : 1) || t === 1 || t === 0 ? 0 : 1) }));
    }
  }
}

/** Fernsicht: eine Fläche je Öffnung. */
function panel({ mesh, plan, colors }: Job, item: Item): void {
  if (item.part === 'oriel') return;
  const wall = plan.walls[item.wall]!;
  const { u0, u1, y0, y1 } = holeOf(item);
  const p = (u: number, y: number, out: number) => onWall(wall, u, y, out);
  const face = (a: number, b: number, c: number, d: number, out: number, s: Surface) => mesh.quad(p(a, c, out), p(b, c, out), p(b, d, out), p(a, d, out), s);
  if (item.kind === 'window' || item.kind === 'terrace') {
    if (plan.style.surround && item.kind === 'window') face(u0 - 0.11, u1 + 0.11, y0, y1 + 0.14, 0.012, surface('renderFine', plan.style.surroundColor, { kind: KIND.render }));
    face(u0, u1, y0, y1, 0.02, colors.frame!);
    const split = y1 - 0.08 - (y1 - y0 - 0.16) * item.closed;
    if (item.closed < 0.95) face(u0 + 0.09, u1 - 0.09, y0 + 0.1, split, 0.035, surface('plain', '#30363a', { rough: -0.4 }));
    if (item.closed > 0.05) face(u0 + 0.05, u1 - 0.05, split, y1 - 0.03, 0.035, colors.shutter!);
    if (item.blinds) for (const s of [-1, 1]) face(item.u + s * item.w * 0.78 - item.w / 4, item.u + s * item.w * 0.78 + item.w / 4, y0, y1, 0.03, colors.accent!);
  } else {
    const wood = item.part === 'gateTilt' || item.part === 'gateBarn' || item.part === 'gateSliding';
    face(u0, u1, y0, y1, 0.02, item.part === 'doorBoards' ? surface('boards', plankColor(plan.style)) : wood ? surface('boards', plan.style.wood) : item.kind === 'garage' || item.kind === 'gate' ? colors.gate! : colors.door!);
  }
}

function surround(job: Job, wall: Wall, item: Item): void {
  const { u0, u1, y0, y1 } = holeOf(item);
  const s = surface('renderFine', job.plan.style.surroundColor, { kind: KIND.render });
  const w = 0.11;
  const strip = (cu: number, y: number, width: number, height: number) => {
    const { o, r, up, n } = wallFrame(wall, cu, y, 0.004);
    job.mesh.box(o, r, up, n, width, height, 0.024, s, { ao: 0.95 });
  };
  strip(u0 - w / 2, y0, w, y1 - y0);
  strip(u1 + w / 2, y0, w, y1 - y0);
  strip(item.u, y1, u1 - u0 + 2 * w, w + 0.03);
}

/** Abgefallener Putz an alten Mauern: Vom Sockel her und an den Ecken liegt das Ziegelwerk frei, darum ein Rand aus grauem Unterputz. */
function bareBrick(job: Job): void {
  const { mesh, plan } = job;
  const { building, style, walls, items, base } = plan;
  if (style.wallLayer !== 'renderOld' || style.realTiles) return;
  const random = randomOf(`${building.id}/putzschaden`);
  if (random() > (style.type === 'barn' ? 0.75 : 0.22)) return;
  // Staubig vom Kalk, die Ebene bringt ein kräftiges Rot mit.
  const brick = surface('brick', ['#8a9089', '#7f857f', '#979a90'][Math.floor(random() * 3)]!, { rough: 0.15 });
  const under = surface('renderCoarse', ['#a39a8a', '#978f82', '#aaa294'][Math.floor(random() * 3)]!, { kind: KIND.render });
  const coat = render(style.wallLayer, style.wall);
  const low = base + style.baseHeight + 0.004;
  walls.forEach((wall, i) => {
    if (!wall.grounded || wall.length < 4 || plan.extras.clad.has(i)) return;
    // Oft steht ein Fenster oder Tor im Weg, dann kommt der nächste Versuch.
    let count = Math.floor(random() * Math.min(wall.length / 4, 2.7));
    const taken: [number, number][] = [];
    for (let tries = 0; count > 0 && tries < 14; tries++) {
      const wide = 0.3 + random() ** 2 * 0.9;
      const high = wide * (0.32 + random() * 0.4);
      const reach = wide * 1.25;
      const u = random() < 0.4 ? (random() < 0.5 ? reach + 0.05 : wall.length - reach - 0.05) : reach + random() * (wall.length - reach * 2);
      // Die meisten sitzen auf dem Sockel auf, wo die Nässe hochzieht.
      const y = random() < 0.7 ? low + high * random() * 0.6 : low + high * 1.3 + random() * 1.3;
      const hole = { u0: u - reach, u1: u + reach, y0: Math.max(y - high * 1.25, low), y1: y + high * 1.25 };
      if (hole.u0 < 0.03 || hole.u1 > wall.length - 0.03 || hole.y1 > Math.min(upperFrom(plan, wall), topAt(wall, hole.u0), topAt(wall, hole.u1)) - 0.1) continue;
      if (items.some((o) => o.wall === i && o.u - o.w / 2 - 0.2 < hole.u1 && o.u + o.w / 2 + 0.2 > hole.u0 && o.y - 0.25 < hole.y1 && o.y + o.h + 0.2 > hole.y0)) continue;
      // Über einem Knick der Mauer stünde die flache Stelle teils im Putz.
      const [left, mid, right] = [hole.u0, u, hole.u1].map((v) => onWall(wall, v, y)) as [Vec3, Vec3, Vec3];
      if (Math.hypot((left[0] + right[0]) / 2 - mid[0], (left[2] + right[2]) / 2 - mid[2]) > 0.004) continue;
      if (taken.some(([a, b]) => a < hole.u1 && b > hole.u0)) continue;
      taken.push([hole.u0, hole.u1]);
      count--;
      const n = 48;
      const phase = Array.from({ length: 5 }, () => random() * Math.PI * 2);
      const wave = (t: number, k: number, size: number) => Math.sin(t * k + phase[k % 5]!) * size;
      const outline = (jag: number) => Array.from({ length: n }, (_, j): [number, number] => {
        const t = (j / n) * Math.PI * 2;
        const r = 0.9 + wave(t, 2, 0.1) + wave(t, 3, 0.07) + wave(t, 6, 0.035) + wave(t, 11, 0.025) + (random() - 0.5) * jag;
        return [Math.cos(t) * r * wide, Math.sin(t) * r * high];
      });
      const at = (du: number, dy: number, out: number, s: Surface, dark = 1) => {
        const h = Math.max(y + dy, low);
        return mesh.vertex(...onWall(wall, u + du, h, out), wall.n[0], 0, wall.n[1], u + du, h - base, s, occlusion(wall, base, SHADE, u + du, h) * dark);
      };
      const [bricks, edge] = [outline(0.09), outline(0.05)];
      const middle = at(0, 0, 0.009, brick);
      // Der Unterputz ist verschieden breit stehen geblieben, oben wirft die Kante Schatten.
      const rings = [
        bricks.map(([x, z], j) => { const k = 0.8 + wave(j / 4, 2, 0.07); return at(x * k, z * k, 0.009, brick, z > high * 0.2 ? 0.55 : 0.85); }),
        bricks.map(([x, z], j) => { const k = 0.82 + wave(j / 4, 2, 0.07); return at(x * k, z * k, 0.012, under, 0.95); }),
        edge.map(([x, z]) => at(x * 0.99, z * 0.99, 0.012, under, z > high * 0.2 ? 0.6 : 0.9)),
        edge.map(([x, z]) => at(x, z, 0.018, coat)),
        edge.map(([x, z]) => at(x + Math.sign(x) * 0.02, z + Math.sign(z) * 0.02, 0.001, coat)),
      ];
      for (let j = 0; j < n; j++) {
        const next = (j + 1) % n;
        mesh.triangle(middle, rings[0]![j]!, rings[0]![next]!);
        for (let k = 1; k < rings.length; k++) {
          const [from, to] = [rings[k - 1]!, rings[k]!];
          mesh.triangle(from[j]!, to[j]!, to[next]!);
          mesh.triangle(from[j]!, to[next]!, from[next]!);
        }
      }
    }
  });
}

/** Holzwerk am Stadel: Gurtbretter, Eckbretter, Lüftungsschlitze neben der Ladeluke, manchmal ein Aufzugsbalken. */
function barnTimber(job: Job): void {
  const { mesh, plan, colors, detail } = job;
  const { style, walls, items, base } = plan;
  if (style.type !== 'barn') return;
  const random = randomOf(`${plan.building.id}/holzwerk`);
  const [hoist, slits, belts] = [random() < 0.5, random() < 0.7, random() < 0.85];
  // Später ersetzte Bretter sind heller als die alte Schalung.
  const wood = surface('timber', ['#8f7f6a', '#7d6a54', '#9a917f', '#6e5237'][Math.floor(random() * 4)]!, { rough: 0.1 });
  const dark = surface('plain', '#17130f', { rough: 0.3 });
  const box = (wall: Wall, u: number, y: number, w: number, h: number, out: number, s: Surface, lying = false) => {
    const { o, r, up, n } = wallFrame(wall, u, y, out / 2 - 0.005);
    mesh.box(o, r, up, n, w, h, out + 0.01, s, { ao: 0.85, alongV: lying });
  };
  walls.forEach((wall, i) => {
    if (!wall.grounded || wall.length < 3) return;
    const own = items.filter((item) => item.wall === i).map(holeOf);
    const eave = Math.min(topAt(wall, 0.05), topAt(wall, wall.length - 0.05));
    const from = style.wallLayer === 'boards' ? base + style.baseHeight : style.upper?.layer === 'boards' ? upperFrom(plan, wall) : Number.POSITIVE_INFINITY;
    const gable = wall.top - eave > 1.5;
    /** Brett quer über die Wand, vor Öffnungen unterbrochen */
    const board = (y: number, h: number, out: number) => {
      let u = 0.01;
      for (const hole of own.filter((o) => o.y0 < y + h + 0.03 && o.y1 > y - 0.03).toSorted((a, b) => a.u0 - b.u0)) {
        if (hole.u0 - 0.1 - u > 0.15) box(wall, (u + hole.u0 - 0.1) / 2, y, hole.u0 - 0.1 - u, h, out, wood, true);
        u = Math.max(u, hole.u1 + 0.1);
      }
      if (wall.length - 0.01 - u > 0.15) box(wall, (u + wall.length - 0.01) / 2, y, wall.length - 0.01 - u, h, out, wood, true);
    };
    if (from < wall.top - 0.6 && style.upper && from < eave - 0.1) board(from - 0.05, 0.16, 0.05);
    if (gable && from < eave + 0.2 && belts) board(eave - 0.22, 0.2, 0.045);
    if (from < eave - 1) {
      for (const u of [0.08, wall.length - 0.08]) {
        if (!own.some((o) => o.u0 < u + 0.12 && o.u1 > u - 0.12)) box(wall, u, from, 0.14, eave - from - 0.02, 0.03, wood);
      }
    }
    const hatch = gable ? own.find((o) => o.y0 > base + 2 && o.y1 > wall.top - 2.2) : undefined;
    if (!hatch || from > hatch.y0) return;
    const middle = (hatch.u0 + hatch.u1) / 2;
    if (slits) {
      for (const side of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          const u = middle + side * (1.15 + k * 0.17);
          if (u > 0.4 && u < wall.length - 0.4 && topAt(wall, u + side * 0.1) - 0.3 > hatch.y0 + 0.75) box(wall, u, hatch.y0 + 0.1, 0.06, 0.65, 0.008, dark);
        }
      }
    }
    if (hoist) {
      const y = hatch.y1 + 0.28;
      if (y + 0.5 > wall.top) return;
      box(wall, middle, y, 0.14, 0.18, 0.95, wood);
      if (detail !== 'near') return;
      const hook = onWall(wall, middle, y, 0.82);
      mesh.tube([hook, add(hook, UP, -0.16)], 0.012, 6, colors.zinc!);
      const { r, up, n } = wallFrame(wall, middle, y, 0);
      mesh.box(add(hook, UP, -0.3), r, up, n, 0.05, 0.16, 0.14, colors.zinc!);
    }
  });
}

/** Eckstreifen und Band zwischen den Geschossen, zwei Zentimeter vor dem Putz. */
function relief({ mesh, plan }: Job): void {
  const { style, walls, items, balconies, base, floor } = plan;
  if (!style.corners && !style.belt) return;
  const strip = (wall: Wall, u0: number, u1: number, y0: number, y1: number, color: string) => {
    const { o, r, up, n } = wallFrame(wall, (u0 + u1) / 2, y0, 0.004);
    mesh.box(o, r, up, n, u1 - u0, y1 - y0, 0.032, surface('renderFine', color, { kind: KIND.render }), { ao: 0.95 });
  };
  // Ein Versatz in der Flucht ist keine Hausecke.
  const goesOn = (wall: Wall, u: number) => {
    const [x, , z] = onWall(wall, u, 0, 0);
    return walls.some((o) => o !== wall && o.grounded && o.n[0] * wall.n[0] + o.n[1] * wall.n[1] > 0.95 && [0, o.length].some((end) => {
      const [ox, , oz] = onWall(o, end, 0, 0);
      return Math.hypot(ox - x, oz - z) < 0.7;
    }));
  };
  walls.forEach((wall, i) => {
    if (!wall.grounded || wall.length < 2.4) return;
    const low = base + style.baseHeight;
    if (style.corners) {
      for (const [u0, u1] of [[0.01, 0.34], [wall.length - 0.34, wall.length - 0.01]] as const) {
        if (goesOn(wall, u0 < wall.length / 2 ? 0 : wall.length)) continue;
        const top = Math.min(topAt(wall, u0), topAt(wall, u1)) - 0.04;
        const blocked = items.some((o) => o.wall === i && o.u - o.w / 2 < u1 + 0.05 && o.u + o.w / 2 > u0 - 0.05);
        if (top - low > 1.5 && !blocked) strip(wall, u0, u1, low, top, style.corners);
      }
    }
    if (style.belt) {
      const y = floor + style.storeyHeight - 0.08;
      const hole = { u0: 0.01, u1: wall.length - 0.01, y0: y, y1: y + 0.14 };
      const blocked = balconies.some((b) => b.wall === i) || items.some((o) => o.wall === i && o.y < hole.y1 + 0.05 && o.y + o.h > hole.y0 - 0.05);
      if (!blocked && fits(wall, hole, 0, 0.2)) strip(wall, hole.u0, hole.u1, hole.y0, hole.y1, style.belt);
    }
  });
}

function rollerShutter(job: Job, wall: Wall, item: Item, inset: number): void {
  const { style } = job.plan;
  if (style.shutter !== 'box' && style.shutter !== 'flush') return;
  const { u0, u1, y0, y1 } = holeOf(item);
  const box = style.shutter === 'box' ? 0.17 : 0;
  const z = -0.085;
  // Bündig: vorstehende Kästen lesen sich flach gesehen als schwarze Zacken an der Wand.
  if (box) part(job, 'shutterBox', wallFrame(wall, item.u, y1 - box, -0.05), { w: item.w - 0.004, h: 0.16 });
  for (const u of [u0 + 0.026, u1 - 0.026]) part(job, 'guideRail', wallFrame(wall, u, y0 + 0.02, z), { h: y1 - y0 - box - 0.02 });
  const drop = (y1 - y0 - box - 0.03) * Math.max(item.closed, 0.03);
  const slats = Math.floor(drop / 0.05);
  const top = y1 - box;
  for (let i = 0; i < slats; i++) part(job, 'slat', wallFrame(wall, item.u, top - (i + 1) * 0.05, z), { w: item.w - 0.08 });
  part(job, 'slatEnd', wallFrame(wall, item.u, top - slats * 0.05 - 0.05, z), { w: item.w - 0.08 });
  void inset;
}

function steps(job: Job, wall: Wall, item: Item): void {
  const { mesh, plan } = job;
  const rise = item.y - plan.base;
  if (rise < 0.08) return;
  const stone = surface('concrete', '#87837a');
  const tread = surface('concrete', '#b0aca1');
  const wide = item.w + (item.kind === 'terrace' ? 0.6 : 0.7);
  const landing = rise > 0.4 ? 1.05 : 0.45;
  const count = Math.max(0, Math.round(rise / 0.17) - 1);
  for (let i = 0; i <= count; i++) {
    const depth = landing + i * 0.29;
    const h = rise - i * (rise / (count + 1)) - 0.015;
    const { o, r, up, n } = wallFrame(wall, item.u, plan.base - GROUND, depth / 2);
    const inner = i === 0 ? 0 : 0.001 * i;
    mesh.box(o, r, up, n, wide - inner, GROUND + h - 0.045, depth - 0.02, stone, { ao: 0.7, bottom: false });
    // Trittplatte mit kleinem Überstand
    const plate = wallFrame(wall, item.u, plan.base + h - 0.045, depth / 2);
    mesh.box(plate.o, plate.r, plate.up, plate.n, wide + 0.07 - inner, 0.045, depth + 0.045, tread, { ao: 0.75 });
  }
  if (job.detail === 'solid' || count < 3) return;
  // Geländer auf beiden Seiten
  for (const side of [-1, 1]) {
    const u = item.u + side * (wide / 2 - 0.05);
    const at = (out: number, y: number) => onWall(wall, u, y, out);
    const far = landing + count * 0.29;
    mesh.tube([at(0.02, item.y + 0.92), at(landing, item.y + 0.92), at(far, plan.base + rise / (count + 1) + 0.92)], 0.02, 8, job.colors.railing!);
    mesh.tube([at(landing, item.y - 0.02), at(landing, item.y + 0.92)], 0.016, 6, job.colors.railing!);
    mesh.tube([at(far - 0.1, plan.base), at(far - 0.1, plan.base + rise / (count + 1) + 1)], 0.016, 6, job.colors.railing!);
  }
}

function entrance(job: Job, wall: Wall, item: Item): void {
  const { plan, random } = job;
  const { style } = plan;
  steps(job, wall, item);
  const head = item.y + item.h;
  const above = Math.min(topAt(wall, Math.max(item.u - 0.9, 0.02)), topAt(wall, Math.min(item.u + 0.9, wall.length - 0.02)));
  // Unter einer tiefen Traufe ist kein Platz für ein Vordach, dort schützt das Dach selbst.
  const floors = plan.balconies.filter((b) => b.wall === item.wall && Math.abs(b.u - item.u) < b.w / 2 + 1 && b.y > head).map((b) => b.y - 0.35);
  const clear = Math.min(above, eaveOver(job, wall, item.u), ...floors) - head;
  if (style.canopy === 'canopyGlass' && clear > 0.5) part(job, 'canopyGlass', wallFrame(wall, item.u, head + 0.16), { w: item.w + 0.75 });
  if (style.canopy === 'canopyArch' && clear > 0.65) part(job, 'canopyArch', wallFrame(wall, item.u, head + 0.56), { w: item.w + 0.6 });
  const gabled = style.canopy === 'canopyGable' && clear > 1.1 && item.w < 1.3;
  if (gabled) {
    const { o, r, up, n } = wallFrame(wall, item.u, head + 0.3);
    part(job, 'canopyGable', { o, r, up, n });
    const pitch = Math.atan2(0.55, 0.95);
    const top = add(o, up, 0.55 + 0.03 / Math.cos(pitch));
    for (const side of [-1, 1]) {
      const down: Vec3 = [r[0] * side * Math.cos(pitch), -Math.sin(pitch), r[2] * side * Math.cos(pitch)];
      const normal: Vec3 = [r[0] * side * Math.sin(pitch), Math.cos(pitch), r[2] * side * Math.sin(pitch)];
      const back = [top, add(top, down, 1.24)] as const;
      const front = back.map((p) => add(p, n, 1.2)) as [Vec3, Vec3];
      const lift = (p: Vec3) => add(p, normal, 0.05);
      // Reihenfolge so, dass beide Hälften nach außen zeigen
      const face = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, s: Surface) => (side > 0 ? job.mesh.quad(a, b, c, d, s) : job.mesh.quad(b, a, d, c, s));
      face(lift(front[1]), lift(back[1]), lift(back[0]), lift(front[0]), roofSurface(style));
      face(front[1], back[1], lift(back[1]), lift(front[1]), job.colors.tile!);
      face(front[0], front[1], lift(front[1]), lift(front[0]), job.colors.tile!);
    }
    job.mesh.tube([add(top, up, 0.045), add(add(top, up, 0.045), n, 1.21)], 0.065, 8, job.colors.tile!);
  }
  if (style.canopy === 'canopySlab' && clear > 0.35) part(job, 'canopySlab', wallFrame(wall, item.u, head + 0.12), { w: item.w + 0.9 });
  if (style.canopy === 'canopyWood' && clear > 0.75) {
    part(job, 'canopyWood', wallFrame(wall, item.u, head + 0.42), { w: item.w + 0.85 });
    // Ziegel auf dem Vordach
    const tilt = (14 * Math.PI) / 180;
    const { o, r, n } = wallFrame(wall, item.u, head + 0.42);
    const slope: Vec3 = [-n[0] * Math.cos(tilt), Math.sin(tilt), -n[2] * Math.cos(tilt)];
    const normal = normalize(cross(r, slope));
    const foot = add(add(o, slope, -1.1), normal, 0.03);
    const w = item.w + 0.9;
    const top = roofSurface(style);
    const a = add(foot, r, -w / 2);
    const b = add(foot, r, w / 2);
    const long = 1.12;
    const lift = (p: Vec3, k: number) => add(p, normal, k);
    job.mesh.quad(lift(a, 0.05), lift(b, 0.05), lift(add(b, slope, long), 0.05), lift(add(a, slope, long), 0.05), top);
    job.mesh.quad(a, b, lift(b, 0.05), lift(a, 0.05), job.colors.tile!);
    job.mesh.quad(b, add(b, slope, long), lift(add(b, slope, long), 0.05), lift(b, 0.05), job.colors.tile!);
    job.mesh.quad(add(a, slope, long), a, lift(a, 0.05), lift(add(a, slope, long), 0.05), job.colors.tile!);
  }
  const side = item.u > wall.length / 2 ? -1 : 1;
  const field = plan.extras.field && item === job.frontDoor;
  if (field) doorField(build(job), wall, item, Math.min(above, ...floors) - 0.05);
  const proud = field ? FIELD_OUT : 0;
  if (hasScreen(job, item) && clear > 0.35) screen(build(job), wall, item, -side, item.seed);
  const free = (u: number, y: number) =>
    u > 0.2 && u < wall.length - 0.2 && !plan.items.some((o) => o.wall === item.wall && Math.abs(o.u - u) < o.w / 2 + 0.24 && y > o.y - 0.3 && y < o.y + o.h + 0.3);
  const spots: [string, number, number][] = [
    [style.type === 'villa' ? 'lampCube' : style.type === 'settler' || random() < 0.5 ? 'lantern' : 'lampRound', 0.32, 1.95],
    ['mailbox', 0.5, 1.35],
    ['bell', 0.24, 1.2],
  ];
  for (const [name, off, y] of spots) {
    for (const s of [side, -side]) {
      const u = item.u + s * (item.w / 2 + off);
      if (!free(u, item.y + y)) continue;
      part(job, name, wallFrame(wall, u, item.y + y, proud));
      break;
    }
  }
  if (plan.number && item === job.frontDoor) numberSign(job, wall, item, side, proud);
}

const hasScreen = ({ plan, frontDoor }: Job, item: Item): boolean => plan.extras.screen && item === frontDoor;

/** Die Haustür, die am ehesten zur Straße zeigt. */
export function frontDoorOf(plan: Plan, site: Site): Item | undefined {
  const facing = ({ wall }: Item) => plan.walls[wall]!.n[0] * site.front[0] + plan.walls[wall]!.n[1] * site.front[1];
  return plan.items.filter((o) => o.kind === 'door' && o.y < plan.floor + 0.3).sort((a, b) => facing(b) - facing(a))[0];
}

/** Hausnummer als Emailleschild oder als einzelne Ziffern, zwischen Lampe und Briefkasten. */
function numberSign(job: Job, wall: Wall, item: Item, side: number, proud: number): void {
  const { plan } = job;
  const { style } = plan;
  const pick = randomOf(`${plan.building.id}/nummer`)();
  const plate = style.type !== 'villa' && pick < 0.7;
  const white = pick > 0.45;
  const wallDark = luma(style.wall) < 0.45;
  const dark = plate ? white : !wallDark;
  const colors = { ...(white && { numberPlate: surface('plain', '#e4e3dc', { rough: -0.3 }) }), digit: surface('plain', dark ? '#26282a' : '#e9e9e4', { rough: -0.2 }) };
  const h = plate ? 0.1 : 0.15;
  const gap = h * 0.14;
  const glyphs = [...plan.number!].map((char) => ({ name: `digit${char}`, w: job.kit[`digit${char}`]!.size[0] * h }));
  const long = glyphs.reduce((sum, { w }) => sum + w + gap, -gap);
  const width = plate ? Math.max(0.17, long + 0.07) : long;
  const y = item.y + 1.55;
  const fits = (u: number) =>
    u - width / 2 > 0.05 && u + width / 2 < wall.length - 0.05 &&
    !plan.items.some((o) => o !== item && o.wall === item.wall && Math.abs(o.u - u) < (o.w + width) / 2 + (o.blinds ? o.w / 2 : 0) + 0.05 && y + 0.2 > o.y - 0.05 && y < o.y + o.h + 0.05);
  // Neben der Tür unter der Lampe, bei wenig Platz dichter an der Tür.
  const beside = [Math.max(0.32, width / 2 + 0.16), width / 2 + 0.07].flatMap((off) => [side, -side].map((s) => item.u + s * (item.w / 2 + off))).find(fits);
  if (beside === undefined) return;
  if (plate) part(job, 'numberPlate', wallFrame(wall, beside, y, proud), { w: width, colors });
  let left = beside - long / 2;
  for (const { name, w } of glyphs) {
    part(job, name, wallFrame(wall, left + w / 2, y + (plate ? (0.17 - h) / 2 : 0.01), proud + (plate ? 0.003 : 0)), { w, h, colors });
    left += w + gap;
  }
}

function luma(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return (0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255;
}

/** Unterkante der Rinne über einer Wandstelle, unendlich ohne Traufe. */
function eaveOver({ roof }: Job, wall: Wall, u: number): number {
  const [x, , z] = onWall(wall, u, 0);
  let y = Number.POSITIVE_INFINITY;
  for (const { edges } of roof) {
    for (const { kind, out, a0, b0, a } of edges) {
      if (kind !== 'eave' || out[0] * wall.n[0] + out[1] * wall.n[1] < 0.9) continue;
      const l2 = (b0[0] - a0[0]) ** 2 + (b0[2] - a0[2]) ** 2 || 1;
      const t = ((x - a0[0]) * (b0[0] - a0[0]) + (z - a0[2]) * (b0[2] - a0[2])) / l2;
      const off = Math.abs((x - a0[0]) * out[0] + (z - a0[2]) * out[1]);
      if (t > -0.05 && t < 1.05 && off < 0.3) y = Math.min(y, a[1] - 0.12);
    }
  }
  return y;
}

function balcony(job: Job, { wall: index, u, y, w, depth, posts }: Balcony): void {
  const { mesh, plan, colors, detail } = job;
  const { style } = plan;
  const wall = plan.walls[index]!;
  const wood = style.balcony === 'boards' || style.balcony === 'carved' || style.balcony === 'slats';
  const slab = wallFrame(wall, u, y - 0.14, depth / 2);
  const slabSurface = wood ? colors.wood! : surface('concrete', '#c4c1b8');
  mesh.box(slab.o, slab.r, slab.up, slab.n, w, 0.14, depth, slabSurface, { ao: 0.7, alongV: wood });
  const rail = 0.95;
  if (detail === 'solid' || style.balcony === 'solid') {
    const s = style.balcony === 'solid' ? render(style.wallLayer, style.wall) : colors.wood!;
    const front = wallFrame(wall, u, y, depth - 0.06);
    mesh.box(front.o, front.r, front.up, front.n, w, rail, 0.1, s);
    for (const side of [-1, 1]) {
      const f = wallFrame(wall, u + side * (w / 2 - 0.05), y, depth / 2);
      mesh.box(f.o, f.r, f.up, f.n, 0.1, rail, depth - 0.1, s);
    }
    if (detail === 'solid') return;
  } else {
    const r: Vec3 = [wall.r[0], 0, wall.r[1]];
    const n: Vec3 = [wall.n[0], 0, wall.n[1]];
    const sides: { from: Vec3; along: Vec3; out: Vec3; long: number }[] = [
      { from: onWall(wall, u, y, depth), along: r, out: n, long: w },
      { from: add(onWall(wall, u, y, depth / 2), r, w / 2), along: [-n[0], 0, -n[2]], out: r, long: depth },
      { from: add(onWall(wall, u, y, depth / 2), r, -w / 2), along: n, out: [-r[0], 0, -r[2]], long: depth },
    ];
    for (const { from, along, out, long } of sides) {
      const at = (x: number, h: number, z = 0): Vec3 => add([from[0] + along[0] * x, from[1] + h, from[2] + along[2] * x], out, z);
      const beam = wood ? colors.wood! : colors.railing!;
      mesh.box(at(0, rail - 0.03, -0.03), along, UP, out, long + 0.06, 0.05, 0.1, beam, { alongV: true });
      if (style.balcony === 'glass' || style.balcony === 'slats') {
        const count = Math.max(1, Math.round(long));
        for (let i = 0; i < count; i++) part(job, style.balcony === 'glass' ? 'railGlass' : 'railSlats', { o: at(-long / 2 + ((i + 0.5) * long) / count, 0, -0.05), r: along, up: UP, n: out }, { w: long / count });
        continue;
      }
      for (const h of wood ? [0.12, 0.68] : [0.07]) mesh.box(at(0, h, -0.05), along, UP, out, long, wood ? 0.08 : 0.03, 0.05, beam, { alongV: true });
      const carved = style.balcony === 'carved';
      const pitch = carved ? 0.19 : wood ? 0.14 : 0.12;
      const count = Math.max(1, Math.round(long / pitch));
      for (let i = 0; i < count; i++) {
        const x = -long / 2 + ((i + 0.5) * long) / count;
        part(job, carved ? 'railCarved' : wood ? 'railBoard' : 'railBar', { o: at(x, -0.06, wood ? -0.025 : -0.05), r: along, up: UP, n: out }, wood ? { w: long / count, h: rail - 0.0 } : { h: rail });
      }
    }
  }
  if (style.flowers) {
    const count = Math.max(1, Math.floor((w - 0.3) / 1.05));
    for (let i = 0; i < count; i++) part(job, 'flowerBox', wallFrame(wall, u + (i - (count - 1) / 2) * 1.05, y + rail - 0.24, depth + 0.03), { mirror: i % 2 === 1 });
  }
  // Pfosten bis zum Boden tragen die breiten Balkone.
  if (posts) {
    for (const x of w > 5.5 ? [-1, 0, 1] : [-1, 1]) {
      const f = wallFrame(wall, u + x * (w / 2 - 0.12), plan.base - GROUND, depth - 0.12);
      mesh.box(f.o, f.r, f.up, f.n, wood ? 0.14 : 0.1, y - 0.14 - plan.base + GROUND, wood ? 0.14 : 0.1, wood ? colors.wood! : colors.railing!, { ao: 0.8, bottom: false });
    }
    const beam = wallFrame(wall, u, y - 0.3, depth - 0.12);
    if (wood) mesh.box(beam.o, beam.r, beam.up, beam.n, w, 0.16, 0.12, colors.wood!, { ao: 0.75, alongV: true });
  }
  // Kragbalken
  for (let i = 0, count = Math.max(2, Math.round(w / 1.6)); i <= count; i++) {
    const f = wallFrame(wall, u - w / 2 + 0.12 + ((w - 0.24) * i) / count, y - 0.32, depth / 2 - 0.02);
    if (wood) mesh.box(f.o, f.r, f.up, f.n, 0.12, 0.18, depth - 0.06, colors.wood!, { ao: 0.7 });
  }
}

// ---------------------------------------------------------------- Dach

function roofSurface(style: Style): Surface {
  return surface(style.roofLayer, style.roof, { kind: KIND.roof });
}

const tiled = (style: Style) => style.roofLayer === 'pantile' || style.roofLayer === 'waveTile' || style.roofLayer === 'beaver';

function roofs(whole: Job): void {
  const { plan, roof } = whole;
  // Anders gedeckte Flächen bekommen ihren eigenen Stil, auch für Ortgang, First und Traufe.
  const parts = (plan.roofParts ?? []).map(({ at, style }) => ({ at, job: { ...whole, plan: { ...plan, style }, colors: paletteOf(style) } }));
  for (const plane of roof) roofPlane(parts.find(({ at }) => at.some(([x, z, y]) => contains(plane, x, z, 0) && (y === undefined || Math.abs(plane.height(x, z) - plan.base - y) < 0.1)))?.job ?? whole, plane);
}

function roofPlane(job: Job, plane: RoofPlane): void {
  const { mesh, plan, thickness, colors, detail } = job;
  const { style } = plan;
  const under = surface('boards', style.soffit, { rough: 0.05 });
  const flatEdge = surface('plain', '#54585b', { metal: 0.4 });
  const board = style.type === 'villa' ? colors.trim! : colors.wood!;
  // Flache Stücke eines Ziegeldachs, etwa auf einer Gaube, sind mit heller Bahn gedeckt.
  const tiles = tiled(style) && plane.slope > 0.06;
  buildSlab(mesh, plane, {
    top: tiles || !tiled(style) ? roofSurface(style) : surface('felt', '#a4aba8', { kind: KIND.roof }),
    under,
    side: style.type === 'garageFlat' || !tiles ? flatEdge : board,
    thickness,
  });
  if (detail === 'solid' || detail === 'far') return;
  const close = detail === 'near' || detail === 'shade';
  const real = style.realTiles && close && tiles && style.roofLayer !== 'beaver' && plane.slope > 0.1;
  if (real) realTiles(job, plane);
  for (const edge of plane.edges) {
    if (tiles && edge.kind === 'eave' && style.roofLayer !== 'beaver' && !real) eaveTiles(job, plane, edge);
    if (tiles && (edge.kind === 'verge' || edge.kind === 'top')) vergeTiles(job, plane, edge);
    if (edge.kind === 'eave' && edge.overhang > 0.2 && close && style.type !== 'villa') rafters(job, plane, edge);
    if (edge.kind === 'verge' && edge.overhang > 0.22 && style.type !== 'villa') purlins(job, plane, edge);
    if (tiles && edge.kind === 'shared') ridge(job, plane, edge);
    if (edge.kind === 'abut' && plane.slope > 0.05) flashing(job, plane, edge);
  }
}

/** Höhe der Ziegelwelle an der Stelle u entlang der Traufe, wie in tools/houses/textures.py. */
function tileWave({ roofLayer }: Style, u: number): number {
  const f = (((u / TILE_WIDTH) % 1) + 1) % 1;
  if (roofLayer === 'pantile') {
    const d = Math.abs(((f * 2 + 0.5) % 1) - 0.5) * 2;
    return d < 0.62 ? Math.sqrt(1 - (d / 0.62) ** 2) * 0.03 : 0;
  }
  return (0.5 + 0.5 * Math.cos(f * 4 * Math.PI)) ** 1.15 * 0.036;
}

/** Brennfarben: die meisten nah am Grundton, einige dunkelbraun, einige orange. */
function fired(color: readonly [number, number, number], random: () => number): [number, number, number] {
  const pick = random();
  const [r, g, b] = pick < 0.18 ? [0.74, 0.7, 0.72] : pick < 0.3 ? [0.86, 0.84, 0.86] : pick > 0.76 ? [1.16, 1.07, 0.98] : [1, 1, 1];
  const k = 0.93 + random() * 0.14;
  return [Math.min(color[0] * r * k, 1), Math.min(color[1] * g * k, 1), Math.min(color[2] * b * k, 1)];
}

/** Jeder Ziegel ein eigener Körper: mit Nase, Überdeckung und kleinen Fehlern beim Verlegen. */
function realTiles({ mesh, plan, thickness, aging: random, detail }: Job, plane: RoofPlane): void {
  const { style } = plan;
  const us = plane.edges.map(({ a }) => dot(a, plane.e));
  const vs = plane.edges.map(({ a }) => dot(a, plane.s));
  const [u0, u1] = [Math.floor(Math.min(...us) / TILE_WIDTH), Math.ceil(Math.max(...us) / TILE_WIDTH)];
  const rows = Math.ceil((Math.max(...vs) - plane.v0) / TILE_ROW);
  const origin = plane.edges[0]!.a;
  const [ou, ov] = [dot(origin, plane.e), dot(origin, plane.s)];
  const base: Vec3 = [origin[0], origin[1] + thickness, origin[2]];
  const at = (u: number, v: number, h: number): Vec3 => add(add(add(base, plane.e, u - ou), plane.s, v + plane.v0 - ov), plane.n, h);
  const down: Vec3 = [-plane.s[0], -plane.s[1], -plane.s[2]];
  // Vier Abschnitte treffen beim Schatten jeden Wellenberg, mehr zeigt keine Schattenkarte.
  const n = detail === 'shade' ? 4 : 12;
  const strips = detail === 'shade' ? ([[0, 3], [3, 5]] as const) : ([[0, 1], [2, 3], [3, 4], [4, 5]] as const);
  for (let row = 0; row < rows; row++) {
    const v = row * TILE_ROW - 0.04;
    for (let col = u0; col < u1; col++) {
      const left = col * TILE_WIDTH;
      const fitsIn = [[0.02, 0.05], [0.98, 0.05], [0.02, 0.98], [0.98, 0.98]].every(([p, q]) => {
        const [x, , z] = at(left + p! * TILE_WIDTH, v + q! * TILE_ROW, 0);
        return contains(plane, x, z, 0);
      });
      if (!fitsIn) continue;
      const tone: Surface = { ...surface('plain', style.roof, { rough: 0.2, kind: KIND.tile }), color: fired(rgbOf(style.roof), random) };
      const lift = 0.026 + random() * 0.007;
      const twist = (random() - 0.5) * 0.007;
      const slip = (random() - 0.5) * 0.012;
      const skew = (random() - 0.5) * 0.008;
      let last: number[] | null = null;
      for (let i = 0; i <= n; i++) {
        const f = i / n;
        const u = left + f * TILE_WIDTH;
        const w = tileWave(style, left + Math.min(Math.max(f, 0.002), 0.998) * TILE_WIDTH);
        const slope = (tileWave(style, u + 0.008) - tileWave(style, u - 0.008)) / 0.016;
        const normal = normalize([plane.n[0] - plane.e[0] * slope, plane.n[1] - plane.e[1] * slope, plane.n[2] - plane.e[2] * slope]);
        const nose = v + slip + (f - 0.5) * skew;
        const h = w + lift + (f - 0.5) * twist;
        const back = v + TILE_ROW + 0.03;
        // In den Mulden ist es dunkler, unter der Nase des nächsten Ziegels am dunkelsten.
        const open = 0.72 + 0.28 * Math.min(w / 0.02, 1);
        const ring = [
          mesh.vertex(...at(u, nose + 0.004, h - 0.024), ...down, u, nose, tone, 0.45),
          mesh.vertex(...at(u, nose, h - 0.004), ...down, u, nose, tone, 0.85),
          mesh.vertex(...at(u, nose, h - 0.004), ...normalize(add(normal, plane.s, -0.55)), u, nose, tone, open),
          mesh.vertex(...at(u, nose + 0.012, h), ...normal, u, nose + 0.012, tone, open),
          mesh.vertex(...at(u, back - 0.07, w + 0.006), ...normal, u, back - 0.07, tone, open * 0.92),
          mesh.vertex(...at(u, back, w - 0.002), ...normal, u, back, tone, 0.35),
        ];
        if (last) {
          const q = last;
          for (const [a, b] of strips) {
            mesh.triangle(q[a]!, ring[a]!, ring[b]!);
            mesh.triangle(q[a]!, ring[b]!, q[b]!);
          }
        }
        last = ring;
      }
    }
  }
}

/** Erste Ziegelreihe als echte Welle; von unten sieht man genau diese Kante. */
function eaveTiles({ mesh, plan, thickness, colors, detail }: Job, plane: RoofPlane, edge: RoofEdge): void {
  const dir = sub(edge.b, edge.a);
  const long = length(dir);
  if (long < 0.4) return;
  normalize(dir);
  const { style } = plan;
  const top = roofSurface(style);
  const wave = (u: number) => tileWave(style, u);
  const u0 = dot(edge.a, plane.e);
  const sign = Math.sign(dot(dir, plane.e)) || 1;
  const steps = Math.max(2, Math.round(long / (detail === 'near' ? 0.0375 : 0.075)));
  const v = dot(edge.a, plane.s) - plane.v0;
  const reach = 0.3;
  let last: number[] | null = null;
  for (let i = 0; i <= steps; i++) {
    const t = (long * i) / steps;
    const p = add(edge.a, dir, t);
    const u = u0 + sign * t;
    const h = wave(u) + 0.022;
    const slope = (wave(u + sign * 0.01) - wave(u - sign * 0.01)) / 0.02;
    const normal = normalize([plane.n[0] - dir[0] * slope, plane.n[1] - dir[1] * slope, plane.n[2] - dir[2] * slope]);
    // Die Ziegel stehen 4 cm über die Traufe hinaus.
    const nose = add(add([p[0], p[1] + thickness, p[2]], plane.s, -0.04), plane.n, h);
    const back = add(add([p[0], p[1] + thickness, p[2]], plane.s, reach), plane.n, wave(u) - 0.004);
    const low = add(add([p[0], p[1] + thickness, p[2]], plane.s, -0.04), plane.n, h - 0.022);
    const face: Vec3 = [-plane.s[0], -plane.s[1], -plane.s[2]];
    const lip = colors.tile!;
    const ring = [
      mesh.vertex(...low, ...face, u, 0, lip, 0.7),
      mesh.vertex(...nose, ...face, u, 0.02, lip),
      mesh.vertex(...nose, ...normal, u, v + 0.02, top),
      mesh.vertex(...back, ...normal, u, v + reach, top),
      mesh.vertex(...low, ...[-plane.n[0], -plane.n[1], -plane.n[2]] as Vec3, u, 0, lip, 0.5),
      mesh.vertex(...add([p[0], p[1] + thickness, p[2]], plane.s, 0.01), ...[-plane.n[0], -plane.n[1], -plane.n[2]] as Vec3, u, 0.05, lip, 0.4),
    ];
    if (last) {
      const q = last;
      for (const [a, b] of [[0, 1], [2, 3], [5, 4]] as const) {
        mesh.triangle(q[a]!, ring[a]!, ring[b]!);
        mesh.triangle(q[a]!, ring[b]!, q[b]!);
      }
    }
    last = ring;
  }
}

function singleTile({ colors, aging }: Job): Surface {
  const tile = colors.tile!;
  return { ...tile, color: fired(tile.color, aging) };
}

function vergeTiles(job: Job, plane: RoofPlane, edge: RoofEdge): void {
  const { thickness } = job;
  let [from, to] = [edge.a, edge.b];
  if (from[1] > to[1]) [from, to] = [to, from];
  const dir = sub(to, from);
  const long = length(dir);
  if (long < 0.3) return;
  normalize(dir);
  // Von außen gesehen nach rechts, damit das Bauteil nicht gespiegelt wird.
  const out: Vec3 = [edge.out[0], 0, edge.out[1]];
  const up = normalize(cross(out, dir));
  const mirror = up[1] < 0;
  if (mirror) for (let k = 0; k < 3; k++) up[k] = -up[k]!;
  const r: Vec3 = mirror ? [-dir[0], -dir[1], -dir[2]] : dir;
  const count = Math.max(1, Math.round(long / 0.34));
  const w = long / count;
  if (job.detail === 'mid') {
    const mid = add(from, dir, long / 2);
    job.mesh.box(add([mid[0], mid[1] + thickness, mid[2]], up, -0.07), r, up, out, long, 0.1, 0.03, job.colors.tile!);
    return;
  }
  for (let i = 0; i < count; i++) {
    const p = add(add(from, dir, (i + 0.5) * w), out, (job.aging() - 0.5) * 0.012);
    part(job, 'vergeTile', { o: [p[0], p[1] + thickness + (job.aging() - 0.5) * 0.008, p[2]], r, up, n: out }, { w: w + 0.012, mirror, colors: { tile: singleTile(job) } });
  }
  void plane;
}

function ridge(job: Job, plane: RoofPlane, edge: RoofEdge): void {
  const { roof, thickness, detail } = job;
  const other = roof[edge.other];
  if (!other || roof.indexOf(plane) > edge.other) return;
  const rise = (p: RoofPlane, sign: number) => (-(p.n[0] * edge.out[0] + p.n[2] * edge.out[1]) * sign) / p.n[1];
  if (rise(plane, 1) < 0.06 || rise(other, -1) < 0.06) {
    // Kehle: Blechstreifen
    if (rise(plane, 1) < -0.06 && rise(other, -1) < -0.06) valley(job, plane, other, edge);
    return;
  }
  const dir = sub(edge.b, edge.a);
  const long = length(dir);
  if (long < 0.3) return;
  normalize(dir);
  const up = normalize([plane.n[0] + other.n[0], plane.n[1] + other.n[1], plane.n[2] + other.n[2]]);
  const n = normalize(cross(dir, up));
  const upright = cross(n, dir);
  const count = Math.max(1, Math.round(long / 0.36));
  if (detail === 'mid') {
    const mid = add(edge.a, dir, long / 2);
    part(job, 'ridgeTile', { o: [mid[0], mid[1] + thickness + 0.03, mid[2]], r: dir.map((d) => (d * long) / 0.38) as Vec3, up: upright, n });
    return;
  }
  for (let i = 0; i < count; i++) {
    const p = add(add(edge.a, dir, ((i + 0.5) * long) / count), n, (job.aging() - 0.5) * 0.014);
    const tilt = (job.aging() - 0.5) * 0.03;
    const r = normalize(add([...dir], upright, tilt));
    part(job, 'ridgeTile', { o: [p[0], p[1] + thickness + 0.03 + (job.aging() - 0.5) * 0.01, p[2]], r, up: cross(n, r), n }, { colors: { tile: singleTile(job) } });
  }
}

function valley({ mesh, thickness, colors }: Job, a: RoofPlane, b: RoofPlane, edge: RoofEdge): void {
  const lift = (p: Vec3): Vec3 => [p[0], p[1] + thickness + 0.012, p[2]];
  for (const [plane, sign] of [[a, -1], [b, 1]] as const) {
    const shift = (p: Vec3): Vec3 => {
      const [x, z] = [p[0] + edge.out[0] * sign * 0.13, p[2] + edge.out[1] * sign * 0.13];
      return [x, plane.height(x, z), z];
    };
    const [p, q] = [lift(edge.a), lift(edge.b)];
    const [r, s] = [lift(shift(edge.b)), lift(shift(edge.a))];
    if (sign < 0) mesh.quad(p, q, r, s, colors.zinc!);
    else mesh.quad(q, p, s, r, colors.zinc!);
  }
}

/** Anschluss an eine höhere Wand: Blechwinkel. */
function flashing({ mesh, thickness, colors }: Job, plane: RoofPlane, edge: RoofEdge): void {
  const lift = (p: Vec3, h: number, back: number): Vec3 => {
    const [x, z] = [p[0] - edge.out[0] * back, p[2] - edge.out[1] * back];
    return [x, plane.height(x, z) + thickness + h, z];
  };
  mesh.quad(lift(edge.b, 0.02, 0.02), lift(edge.a, 0.02, 0.02), lift(edge.a, 0.2, 0.012), lift(edge.b, 0.2, 0.012), colors.cladding!);
  mesh.quad(lift(edge.a, 0.022, 0.02), lift(edge.b, 0.022, 0.02), lift(edge.b, 0.022, 0.16), lift(edge.a, 0.022, 0.16), colors.cladding!);
}

function rafters(job: Job, plane: RoofPlane, edge: RoofEdge): void {
  const dir = sub(edge.b, edge.a);
  const long = length(dir);
  if (long < 0.8) return;
  normalize(dir);
  const n: Vec3 = normalize(cross(dir, plane.n));
  const count = Math.max(1, Math.round((long - 0.5) / 0.82));
  for (let i = 0; i <= count; i++) {
    const p = add(edge.a, dir, 0.3 + ((long - 0.6) * i) / count);
    part(job, 'rafter', { o: add(add(p, n, -0.07), plane.n, -0.002), r: dir, up: plane.n, n }, { h: job.plan.style.type === 'shed' ? 0.07 : 0.14, ao: 0.75 });
  }
}

function purlins(job: Job, plane: RoofPlane, edge: RoofEdge): void {
  const [p, q] = [edge.a0, edge.b0];
  const run = Math.hypot(q[0] - p[0], q[2] - p[2]);
  if (run < 1.2) return;
  const n: Vec3 = [edge.out[0], 0, edge.out[1]];
  const r: Vec3 = [n[2], 0, -n[0]];
  const high = p[1] > q[1] ? p : q;
  const low = high === p ? q : p;
  // An einer Kehle läuft das Ortbrett bis in den Rinnenkasten, die unterste Pfette sitzt dort weiter oben.
  const intoValley = plane.edges.some((e) => (length(sub(e.a0, low)) < 0.1 || length(sub(e.b0, low)) < 0.1) && (e.kind === 'shared' || (e.kind === 'eave' && length(sub(e.b, e.a)) < 0.7)));
  const spots = [intoValley ? 0.27 : 0.06, ...(run > 3.6 ? [0.55] : [])];
  // Firstpfette nur einmal setzen
  const top = plane.edges.some((e) => e.kind === 'shared' && (length(sub(e.a0, high)) < 0.1 || length(sub(e.b0, high)) < 0.1) && job.roof.indexOf(plane) < e.other);
  if (top) spots.push(1);
  for (const t of spots) {
    const x = low[0] + (high[0] - low[0]) * t;
    const z = low[2] + (high[2] - low[2]) * t;
    const down = t === 1 ? 0.02 : 0.07 * Math.tan(plane.slope) + 0.01;
    const o: Vec3 = [x + n[0] * (edge.overhang - 0.07), plane.height(x, z) - down, z + n[2] * (edge.overhang - 0.07)];
    part(job, 'purlin', { o, r, up: UP, n }, { ao: 0.75 });
  }
}

// ---------------------------------------------------------------- Rinnen und Fallrohre

function gutters(job: Job): void {
  const { mesh, plan, roof, thickness, colors, detail } = job;
  const { style, base } = plan;
  // eigener Strom: Die Fernstufe baut weniger davor und soll trotzdem dieselbe Wahl treffen.
  const random = randomOf(`${plan.building.id}/rinne`);
  if (style.type === 'shed' && random() < 0.5) return;
  const pipes: Vec3[] = [];
  for (const plane of roof) {
    for (const [i, edge] of plane.edges.entries()) {
      const drop = style.type === 'garageFlat' || plane.slope < 0.02;
      if (drop || edge.kind !== 'eave' || edge.overhang < 0.08) continue;
      const long = length(sub(edge.b, edge.a));
      if (long < 0.7) {
        const count = plane.edges.length;
        const valleys = plane.edges[(i + count - 1) % count]!.kind === 'shared' && plane.edges[(i + 1) % count]!.kind === 'shared';
        if (valleys && long > 0.2 && detail !== 'far') rainHead(job, edge);
        continue;
      }
      const out: Vec3 = [edge.out[0], 0, edge.out[1]];
      const r = normalize(sub(edge.b, edge.a));
      const up = normalize(cross(out, r));
      const n = cross(r, up);
      const at = (t: number, down: number, far: number): Vec3 =>
        add(add([edge.a[0] + r[0] * t, edge.a[1] + r[1] * t + thickness - down, edge.a[2] + r[2] * t], out, far), up, 0);
      const rim = 0.03;
      const far = -0.004;
      if (detail === 'far') {
        // Aus der Ferne zählt nur die Linie an der Traufe.
        mesh.quad(at(0, rim + 0.13, 0.13), at(long, rim + 0.13, 0.13), at(long, rim, 0.13), at(0, rim, 0.13), colors.zinc!);
        continue;
      }
      part(job, 'gutter', { o: at(long / 2, rim, far + 0.125), r, up, n }, { w: long });
      if (detail === 'near') {
        for (let i = 0, count = Math.max(1, Math.round(long / 0.8)); i <= count; i++) {
          part(job, 'gutterBracket', { o: at(0.08 + ((long - 0.16) * i) / count, rim, far + 0.127), r, up, n });
        }
      }
      // Fallrohr an der Hausecke, wenn darunter eine Wand steht
      const ends = long > 11 ? [0, 1] : [random() < 0.5 ? 0 : 1];
      for (const end of ends) {
        const corner = end ? edge.b0 : edge.a0;
        const wall = plan.walls.find(
          (w) => w.grounded && w.n[0] * edge.out[0] + w.n[1] * edge.out[1] > 0.95 && w.chain.some((c) => Math.hypot(c[1] - corner[0], c[2] - corner[2]) < 0.25),
        );
        if (!wall || plan.joints.some(([x, z]) => Math.hypot(x - corner[0], z - corner[2]) < 0.5)) continue;
        const uc = wall.chain.reduce((best, c) => (Math.hypot(c[1] - corner[0], c[2] - corner[2]) < Math.hypot(best[1] - corner[0], best[2] - corner[2]) ? c : best))[0];
        let u = uc < wall.length / 2 ? uc + 0.11 : uc - 0.11;
        if (plan.items.some((i) => i.wall === plan.walls.indexOf(wall) && Math.abs(i.u - u) < i.w / 2 + 0.06)) continue;
        u = Math.min(Math.max(u, 0.06), wall.length - 0.06);
        const foot = onWall(wall, u, base, 0.085);
        if (pipes.some((p) => Math.hypot(p[0] - foot[0], p[2] - foot[2]) < 1.5)) continue;
        pipes.push(foot);
        const rimY = edge.a[1] + thickness - rim - 0.07;
        const reach = (foot[0] - edge.a[0]) * r[0] + (foot[2] - edge.a[2]) * r[2];
        const start = at(Math.min(Math.max(reach, 0.08), long - 0.08), 0, far + 0.0625);
        const bend = edge.overhang * 0.75 + 0.1;
        const path: Vec3[] = [
          [start[0], rimY + 0.02, start[2]],
          [start[0], rimY - 0.05, start[2]],
          [start[0] - out[0] * 0.03, rimY - 0.09, start[2] - out[2] * 0.03],
          [foot[0] + out[0] * 0.03, rimY - 0.07 - bend, foot[2] + out[2] * 0.03],
          [foot[0], rimY - 0.12 - bend, foot[2]],
          [foot[0], base + 0.12, foot[2]],
          [foot[0], base - GROUND, foot[2]],
        ];
        if (path[4]![1] < base + 0.4) continue;
        mesh.tube(path, 0.042, detail === 'near' ? 12 : 6, colors.zinc!);
        if (detail === 'near') {
          for (let y = base + 0.5; y < path[4]![1]; y += 1.9) part(job, 'pipeClamp', { o: [foot[0], y, foot[2]], r: [wall.r[0], 0, wall.r[1]], up: UP, n: out });
        }
      }
    }
  }
}

/** Rinnenkasten, wo zwei Kehlen zwischen Quergiebeln zusammenlaufen, mit Fallrohr an der nächsten freien Stelle der Wand. */
function rainHead({ mesh, plan, thickness, colors, detail }: Job, edge: RoofEdge): void {
  const out: Vec3 = [edge.out[0], 0, edge.out[1]];
  const r = normalize(sub(edge.b, edge.a));
  const wide = length(sub(edge.b, edge.a)) + 0.14;
  const mid = add(add(edge.a, sub(edge.b, edge.a), 0.5), out, 0.055);
  const top = mid[1] + thickness + 0.035;
  const zinc = colors.zinc!;
  // Breiter als die Lücke, damit beide Ortgänge sauber auf dem Kasten enden; darunter läuft er als Trichter zum Rohr zu.
  mesh.box([mid[0], top - 0.07, mid[2]], r, UP, out, wide, 0.14, 0.17, zinc);
  mesh.box([mid[0], top - 0.004, mid[2]], r, UP, out, wide + 0.024, 0.016, 0.194, zinc);
  mesh.box([mid[0], top - 0.135, mid[2]], r, UP, out, wide + 0.014, 0.012, 0.184, zinc);
  const ring = (y: number, half: number, deep: number): Vec3[] =>
    [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([i, k]) => { const q = add(add(mid, r, i! * half), out, k! * deep); return [q[0], y, q[2]]; });
  const [upper, lower] = [ring(top - 0.14, wide / 2, 0.085), ring(top - 0.26, 0.055, 0.055)];
  for (let i = 0; i < 4; i++) {
    const k = (i + 1) % 4;
    const corners = [lower[i]!, lower[k]!, upper[k]!, upper[i]!] as const;
    const facing = cross(sub(corners[1], corners[0]), sub(corners[3], corners[0]));
    if (facing[1] < 0) mesh.quad(...corners, zinc);
    else mesh.quad(corners[1], corners[0], corners[3], corners[2], zinc);
  }
  const corner = add(edge.a0, sub(edge.b0, edge.a0), 0.5);
  const reach = (w: (typeof plan.walls)[number]): [number, number] => {
    const [, x, z] = w.chain[0]!;
    return [(corner[0] - x) * w.r[0] + (corner[2] - z) * w.r[1], Math.abs((corner[0] - x) * w.n[0] + (corner[2] - z) * w.n[1])];
  };
  const wall = plan.walls.find((w) => w.grounded && w.n[0] * edge.out[0] + w.n[1] * edge.out[1] > 0.95 && reach(w)[1] < 0.3 && reach(w)[0] > 0.1 && reach(w)[0] < w.length - 0.1);
  if (!wall) return;
  const own = plan.items.filter((i) => i.wall === plan.walls.indexOf(wall));
  const free = (u: number) => u > 0.1 && u < wall.length - 0.1 && own.every((i) => Math.abs(i.u - u) > i.w / 2 + 0.12);
  const from = reach(wall)[0];
  const u = [0, 0.15, -0.15, 0.3, -0.3, 0.45, -0.45, 0.6, -0.6, 0.8, -0.8, 1, -1].map((d) => from + d).find(free);
  if (u === undefined) return;
  const foot = onWall(wall, u, plan.base, 0.085);
  const low = top - 0.27;
  const bend = low - 0.12 - edge.overhang * 0.75 - Math.abs(u - from) * 0.6;
  if (bend < plan.base + 0.6) return;
  mesh.tube([
    [mid[0], low + 0.03, mid[2]],
    [mid[0], low - 0.05, mid[2]],
    [foot[0], bend, foot[2]],
    [foot[0], bend - 0.08, foot[2]],
    [foot[0], plan.base - GROUND, foot[2]],
  ], 0.042, detail === 'near' ? 12 : 6, zinc);
}

// ---------------------------------------------------------------- Auf dem Dach

/** Lage auf einer Dachfläche: o liegt auf der Oberkante. */
function onPlane({ thickness }: Job, plane: RoofPlane, x: number, z: number, lift = 0): Frame {
  const o: Vec3 = [x, plane.height(x, z) + thickness, z];
  return { o: add(o, plane.n, lift), r: plane.e, up: plane.s, n: plane.n };
}

function contains(plane: RoofPlane, x: number, z: number, margin: number): boolean {
  let hit = false;
  let near = Number.POSITIVE_INFINITY;
  for (const { a, b } of plane.edges) {
    if (a[2] > z !== b[2] > z && x < ((b[0] - a[0]) * (z - a[2])) / (b[2] - a[2]) + a[0]) hit = !hit;
    const l2 = (b[0] - a[0]) ** 2 + (b[2] - a[2]) ** 2 || 1;
    const t = Math.min(Math.max(((x - a[0]) * (b[0] - a[0]) + (z - a[2]) * (b[2] - a[2])) / l2, 0), 1);
    near = Math.min(near, Math.hypot(x - a[0] - t * (b[0] - a[0]), z - a[2] - t * (b[2] - a[2])));
  }
  return hit && near >= margin;
}

function ringGap(ring: readonly Vec3[], x: number, z: number): number {
  return Math.min(...ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const l2 = (b[0] - a[0]) ** 2 + (b[2] - a[2]) ** 2 || 1;
    const t = Math.min(Math.max(((x - a[0]) * (b[0] - a[0]) + (z - a[2]) * (b[2] - a[2])) / l2, 0), 1);
    return Math.hypot(x - a[0] - t * (b[0] - a[0]), z - a[2] - t * (b[2] - a[2]));
  }));
}

const edgeGap = (plane: RoofPlane, x: number, z: number): number => ringGap(plane.edges.map(({ a }) => a), x, z);

/** Leichtes Vordach mit Rippen auf Pfosten, etwa über einer Terrasse. */
function cover({ mesh, plan, detail, colors }: Job, { ring, high, low, color, frame, timber = false, ribs = 0.6, foot = -GROUND, open = false }: Cover): void {
  const [y0, y1] = [plan.base + high, plan.base + low];
  const [a, b, d]: [Vec3, Vec3, Vec3] = [[ring[0][0], y0, ring[0][1]], [ring[1][0], y0, ring[1][1]], [ring[3][0], y1, ring[3][1]]];
  const sheet = surface('plain', color, { kind: KIND.multiwall });
  const alloy = surface('plain', '#e2e3e1', { rough: -0.12 });
  const cap = surface('plain', color, { rough: -0.1 });
  const steel = surface(timber ? 'timber' : 'plain', frame, { rough: 0.05 });
  const along = sub(b, a);
  const long = length(along);
  const r = normalize(along);
  const fall = sub(d, a);
  const deep = length(fall);
  const f = normalize(fall);
  const up = normalize(cross(f, r))[1] > 0 ? normalize(cross(f, r)) : normalize(cross(r, f));
  const at = (u: number, v: number, h = 0): Vec3 => add(add(add(a, r, u), f, v), up, h);
  if (open) {
    pergola(mesh, { at, r, f, long, deep, ribs, bottom: plan.base + foot, wood: steel, far: detail === 'far' });
    return;
  }
  mesh.box(at(long / 2, deep / 2, 0), r, up, f, long, 0.025, deep, sheet, { alongV: true });
  // Von oben zählt die Farbe aus dem Luftbild, durchscheinend sind die Platten nur von unten.
  const [p, q, s, t] = [at(0, 0, 0.027), at(long, 0, 0.027), at(long, deep, 0.027), at(0, deep, 0.027)];
  if (dot(cross(sub(q, p), sub(t, p)), up) > 0) mesh.quad(p, q, s, t, cap);
  else mesh.quad(p, t, s, q, cap);
  if (detail === 'far') return;
  const count = Math.max(1, Math.round(long / ribs));
  for (let i = 0; i <= count; i++) mesh.box(at((long * i) / count, deep / 2, 0.02), r, up, f, 0.055, 0.018, deep + 0.03, cap);
  // Abschlussprofile an Wand und Tropfkante
  for (const v of [0.02, deep]) mesh.box(at(long / 2, v, -0.012), r, up, f, long + 0.02, 0.05, 0.022, alloy);
  const sparren = Math.max(1, Math.round(long / 1.2));
  for (let i = 0; i <= sparren; i++) mesh.box(at(0.04 + ((long - 0.08) * i) / sparren, deep / 2, -0.1), r, up, f, 0.06, 0.1, deep, steel, { alongV: true });
  const level: Vec3 = normalize([f[0], 0, f[2]]);
  // Balken an Wand und Außenkante, Pfosten bis in den Boden
  for (const [v, thick] of [[0.04, 0.08], [deep - 0.14, 0.1]] as const) mesh.box(at(long / 2, v, -0.22), r, UP, level, long, 0.13, thick, steel, { alongV: true });
  const posts = Math.max(1, Math.round(long / 3));
  for (let i = 0; i <= posts; i++) {
    const p = at(0.06 + ((long - 0.12) * i) / posts, deep - 0.14, -0.2);
    mesh.box([p[0], plan.base + foot, p[2]], r, UP, level, 0.1, p[1] - plan.base - foot, 0.1, steel, { bottom: false });
  }
  // Seitliche Abschlüsse über Platte und Sparrenkopf
  for (const u of [-0.012, long + 0.012]) mesh.box(at(u, deep / 2, -0.07), r, up, f, 0.024, 0.125, deep + 0.02, timber ? steel : alloy, { alongV: true });
  // Offene Rinne an Haltern, Fallrohr am ersten Pfosten
  const channel = timber ? colors.zinc! : alloy;
  const [lip, size, wallness] = [at(long / 2, deep + 0.075, -0.1), 0.1, 0.006];
  mesh.box(lip, r, UP, level, long + 0.03, wallness, size, channel);
  for (const side of [-1, 1]) mesh.box(add(lip, level, (side * size) / 2), r, UP, level, long + 0.03, side < 0 ? 0.085 : 0.07, wallness, channel);
  for (const side of [-1, 1]) mesh.box(add(lip, r, (side * (long + 0.03)) / 2), r, UP, level, wallness, 0.07, size, channel);
  for (let i = 0; i <= sparren; i++) mesh.box(add(add(lip, r, -long / 2 + 0.04 + ((long - 0.08) * i) / sparren), UP, -0.012), r, UP, level, 0.03, 0.01, size + 0.02, channel);
  const drain = add(lip, r, -long / 2 + 0.06);
  const post = at(0.06, deep - 0.055, 0);
  mesh.tube([drain, add(drain, UP, -0.07), [post[0], drain[1] - 0.24, post[2]], [post[0], plan.base + Math.max(foot, 0) + 0.08, post[2]]], 0.03, 8, channel);
}

/** Freistehendes Gerüst ohne Dachhaut: Pfosten, zwei Lagen Balken und Latten quer darüber. */
function pergola(mesh: Job['mesh'], { at, r, f, long, deep, ribs, bottom, wood, far }: { at: (u: number, v: number, h?: number) => Vec3; r: Vec3; f: Vec3; long: number; deep: number; ribs: number; bottom: number; wood: Surface; far: boolean }): void {
  const rows = Math.max(1, Math.round(deep / 3.5));
  const posts = Math.max(1, Math.round(long / 3.5));
  for (let i = 0; i <= rows; i++) {
    const v = 0.1 + ((deep - 0.2) * i) / rows;
    mesh.box(at(long / 2, v, -0.2), r, UP, f, long, 0.2, 0.12, wood, { alongV: true });
    for (let k = 0; k <= posts; k++) {
      const p = at(0.1 + ((long - 0.2) * k) / posts, v, -0.2);
      mesh.box([p[0], bottom, p[2]], r, UP, f, 0.14, p[1] - bottom, 0.14, wood, { bottom: false });
    }
  }
  const lay = (gap: number, size: number, run: (t: number) => void) => {
    const n = Math.max(1, Math.round(size / gap));
    for (let i = 0; i <= n; i++) run(0.05 + ((size - 0.1) * i) / n);
  };
  lay(far ? 2 * ribs : ribs, long, (u) => mesh.box(at(u, deep / 2, 0), r, UP, f, 0.08, 0.14, deep + 0.3, wood, { alongV: true }));
  if (!far) lay(ribs, deep, (v) => mesh.box(at(long / 2, v, 0.14), r, UP, f, long + 0.2, 0.05, 0.06, wood, { alongV: true }));
}

/** Was laut Luftbild flach auf dem Dach liegt oder steht */
function surveyRoof(job: Job): void {
  const { terraces = [], parapet, boxes = [], glazing = [] } = job.plan.survey;
  for (const spec of terraces) terrace(job, spec);
  if (parapet) attic(job, parapet);
  for (const spec of boxes) roofBox(job, spec);
  for (const spec of glazing) glazed(job, spec);
}

function roofTop(job: Job, x: number, z: number): number {
  const plane = job.roof.find((p) => contains(p, x, z, 0));
  return plane ? plane.height(x, z) + job.thickness : job.plan.building.eaveY;
}

function attic({ mesh, plan, thickness }: Job, { height, width, color }: Parapet): void {
  const { footprint, eaveY } = plan.building;
  const area = footprint.reduce((sum, [x, z], i) => sum + x * footprint[(i + 1) % footprint.length]![1] - footprint[(i + 1) % footprint.length]![0] * z, 0);
  const turn = Math.sign(area);
  const metal = surface('plain', color, { metal: 0.4 });
  footprint.forEach(([ax, az], i) => {
    const [bx, bz] = footprint[(i + 1) % footprint.length]!;
    const [px, pz] = footprint[(i + footprint.length - 1) % footprint.length]!;
    const [cx, cz] = footprint[(i + 2) % footprint.length]!;
    const long = Math.hypot(bx - ax, bz - az);
    if (long < 0.05) return;
    const r: Vec3 = [(bx - ax) / long, 0, (bz - az) / long];
    const out: Vec3 = [r[2] * turn, 0, -r[0] * turn];
    // An Innenecken reicht der Rand bis in die Ecke des Nachbarstücks, an Außenecken endet er davor.
    const inner = (ux: number, uz: number, vx: number, vz: number) => (ux * vz - uz * vx) * turn < 0;
    const start = inner(ax - px, az - pz, r[0], r[2]) ? -width : 0;
    const end = inner(r[0], r[2], cx - bx, cz - bz) ? long + width : long;
    const u = (start + end) / 2;
    mesh.box(add([ax + r[0] * u, eaveY - 0.2, az + r[2] * u], out, 0.04 - width / 2), r, UP, out, end - start + 0.08, height + thickness + 0.2, width, metal);
  });
}

function roofBox(job: Job, { path, width, height, color }: RoofBox): void {
  const { mesh, detail } = job;
  const sheet = surface('plain', color, { metal: 0.5, rough: -0.1 });
  const seam = surface('plain', color, { metal: 0.5, rough: 0.1 });
  for (let i = 0; i + 1 < path.length; i++) {
    const [[ax, az], [bx, bz]] = [path[i]!, path[i + 1]!];
    const long = Math.hypot(bx - ax, bz - az);
    const r: Vec3 = [(bx - ax) / long, 0, (bz - az) / long];
    const n: Vec3 = [-r[2], 0, r[0]];
    const y = roofTop(job, (ax + bx) / 2, (az + bz) / 2);
    const at = (u: number, h: number): Vec3 => [ax + r[0] * u, y + h, az + r[2] * u];
    // Folgestücke überlappen in der Ecke
    const [u0, u1] = [i > 0 ? -width / 2 : 0, i + 2 < path.length ? long + width / 2 : long];
    mesh.box(at((u0 + u1) / 2, 0.25 + i * 0.004), r, UP, n, u1 - u0, height, width - i * 0.008, sheet, { alongV: true });
    if (detail === 'far') continue;
    const flanges = Math.max(1, Math.round((u1 - u0) / 1.25));
    for (let k = 0; k <= flanges; k++) mesh.box(at(u0 + 0.03 + ((u1 - u0 - 0.06) * k) / flanges, 0.22), r, UP, n, 0.05, height + 0.06, width + 0.06, seam);
    const feet = Math.max(1, Math.round(long / 2.5));
    for (let k = 0; k <= feet; k++) mesh.box(at(0.2 + ((long - 0.4) * k) / feet, -0.02), r, UP, n, 0.12, 0.27, width * 0.9, seam);
  }
}

function glazed(job: Job, { ring, bars, color }: Glazing): void {
  const { mesh, plan, detail } = job;
  const [mx, mz] = [ring.reduce((sum, [x]) => sum + x, 0) / ring.length, ring.reduce((sum, [, z]) => sum + z, 0) / ring.length];
  const plane = job.roof.find((p) => contains(p, mx, mz, 0));
  if (!plane) return;
  const center = onPlane(job, plane, mx, mz, 0.05).o;
  const corners = ring.map(([x, z]) => {
    const d = sub(onPlane(job, plane, x, z, 0.05).o, center);
    return [dot(d, plane.e), dot(d, plane.s)] as const;
  });
  const at = (u: number, v: number, lift = 0): Vec3 => add(add(add(center, plane.e, u), plane.s, v), plane.n, lift);
  const pane = glass('sky', randomOf(`${plan.building.id}/glasdach`)(), 0);
  corners.forEach(([u, v], i) => {
    const [bu, bv] = corners[(i + 1) % corners.length]!;
    const [a, b] = [at(u, v), at(bu, bv)];
    if (dot(cross(sub(b, a), sub(center, a)), plane.n) > 0) mesh.quad(a, b, center, center, pane);
    else mesh.quad(b, a, center, center, pane);
  });
  if (detail === 'far') return;
  const frame = surface('plain', color, { rough: -0.1 });
  const bar = (a: Vec3, b: Vec3, wide: number, tall: number) => {
    const long = length(sub(b, a));
    if (long < 0.1) return;
    const r = normalize(sub(b, a));
    mesh.box(add(a, r, long / 2), r, plane.n, normalize(cross(r, plane.n)), long, tall, wide, frame, { alongV: true });
  };
  corners.forEach(([u, v], i) => bar(at(u, v, -0.03), at(...corners[(i + 1) % corners.length]!, -0.03), 0.12, 0.13));
  const us = corners.map(([u]) => u);
  const [u0, u1] = [Math.min(...us), Math.max(...us)];
  const count = Math.max(1, Math.round((u1 - u0) / bars));
  for (let k = 1; k < count; k++) {
    const u = u0 + ((u1 - u0) * k) / count;
    const hits = corners.flatMap(([a, av], i) => {
      const [b, bv] = corners[(i + 1) % corners.length]!;
      return a > u === b > u ? [] : [av + ((bv - av) * (u - a)) / (b - a)];
    });
    if (hits.length === 2) bar(at(u, Math.min(...hits), -0.01), at(u, Math.max(...hits), -0.01), 0.06, 0.08);
  }
}

/** Runde Lichtkuppel auf Aufsatzkranz */
function dome(job: Job, plane: RoofPlane, x: number, z: number, size: number): void {
  const { mesh, detail } = job;
  const { o } = onPlane(job, plane, x, z);
  const shell = surface('plain', '#dfe5e6', { rough: -0.3 });
  const kerb = surface('plain', '#b9bfc0', { rough: 0.1 });
  const sides = detail === 'near' || detail === 'shade' ? 20 : 10;
  const rings: [number, number][] = [[1.12, 0], [1.12, 0.3], [1, 0.34], [0.92, 0.46], [0.7, 0.62], [0.38, 0.72], [0, 0.76]];
  const point = (k: number, i: number): Vec3 => {
    const [r, h] = rings[k]!;
    const a = (i / sides) * Math.PI * 2;
    return [o[0] + (Math.cos(a) * r * size) / 2, o[1] + (h < 0.35 ? h : 0.34 + (h - 0.34) * size * 0.6), o[2] + (Math.sin(a) * r * size) / 2];
  };
  for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < sides; i++) mesh.quad(point(k, i + 1), point(k, i), point(k + 1, i), point(k + 1, i + 1), k < 2 ? kerb : shell);
}

function terrace(job: Job, { ring, height, color, layer = 'concrete', rails = [] }: RoofTerrace): void {
  const { mesh, plan, detail, colors } = job;
  const [mx, mz] = [0, 1].map((k) => ring.reduce((sum, p) => sum + p[k]!, 0) / ring.length) as [number, number];
  // Ohne eigene Höhe folgt der Belag der Dachfläche unter seiner Mitte.
  const under = job.roof.find((p) => contains(p, mx, mz, 0));
  const y = height === undefined ? roofTop(job, mx, mz) + 0.04 : plan.base + height;
  const top = (x: number, z: number): number => (height === undefined && under ? under.height(x, z) + job.thickness + 0.04 : y);
  const floor = surface(layer, color, height === undefined ? { kind: KIND.roof } : {});
  const whole = ring.length === 4;
  const middle: Vec3 = [mx, top(mx, mz), mz];
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    const [a, b]: [Vec3, Vec3] = [[ax, top(ax, az), az], [bx, top(bx, bz), bz]];
    const upward = cross(sub(b, a), sub(middle, a))[1] > 0;
    if (whole && i === 0) {
      const [c, d] = [ring[2]!, ring[3]!].map(([x, z]): Vec3 => [x, top(x, z), z]) as [Vec3, Vec3];
      if (upward) mesh.quad(a, b, c, d, floor);
      else mesh.quad(b, a, d, c, floor);
    } else if (!whole && upward) mesh.quad(a, b, middle, middle, floor);
    else if (!whole) mesh.quad(b, a, middle, middle, floor);
    const long = Math.hypot(bx - ax, bz - az);
    const r: Vec3 = [(bx - ax) / long, 0, (bz - az) / long];
    const out: Vec3 = upward ? [-r[2], 0, r[0]] : [r[2], 0, -r[0]];
    const at = (u: number, h: number, inward = 0.06): Vec3 => add([ax + r[0] * u, y + h, az + r[2] * u], out, -inward);
    if (height !== undefined) mesh.box(at(long / 2, -0.24, 0.02), r, UP, out, long, 0.24, 0.04, colors.trim!);
    if (!rails.includes(i) || detail === 'far') return;
    const rail = colors.railing!;
    mesh.box(at(long / 2, 0.98), r, UP, out, long, 0.04, 0.05, rail, { alongV: true });
    mesh.box(at(long / 2, 0.08), r, UP, out, long, 0.03, 0.03, rail, { alongV: true });
    const posts = Math.max(1, Math.round(long / 1.4));
    for (let k = 0; k <= posts; k++) mesh.box(at(0.03 + ((long - 0.06) * k) / posts, 0), r, UP, out, 0.05, 1, 0.05, rail);
    const bars = Math.round(long / 0.12);
    for (let k = 1; k < bars; k++) mesh.box(at((long * k) / bars, 0.1), r, UP, out, 0.014, 0.88, 0.014, rail);
  });
}

/** Belegtes Modulfeld: Anzahl und Größe stehen fest. */
function solarField(job: Job, { at: [x, z], cols, rows, w = 1.06, h = 1.78, gap: [gapE, gapS] = [0, 0], along }: SolarField): void {
  const under = job.roof.find((p) => contains(p, x, z, 0));
  if (!under) return;
  const e: Vec3 = along ? normalize([along[0], -(under.n[0] * along[0] + under.n[2] * along[1]) / under.n[1], along[1]]) : under.e;
  const plane = along ? { ...under, e, s: normalize(cross(under.n, e)) } : under;
  const center = onPlane(job, plane, x, z, 0.11);
  for (let i = 0; i < cols; i++) {
    for (let k = 0; k < rows; k++) {
      const o = add(add(center.o, plane.e, (i - (cols - 1) / 2) * (w + gapE)), plane.s, (k - (rows - 1) / 2) * (h + gapS));
      if (job.detail === 'far') {
        const q = (a: number, b: number) => add(add(o, plane.e, a * (w / 2 - 0.01)), plane.s, b * (h / 2 - 0.01));
        job.mesh.quad(q(-1, -1), q(1, -1), q(1, 1), q(-1, 1), job.colors.solar!);
      } else part(job, 'solarModule', { o, r: plane.e, up: plane.s, n: plane.n }, { w: w - 0.02, h: h - 0.02 });
    }
  }
}

function solar(job: Job): void {
  const { mesh } = job;
  if (job.plan.survey.solar) {
    for (const field of job.plan.survey.solar) solarField(job, field);
    return;
  }
  const [mw, mh] = [1.06, 1.78];
  for (const ring of job.plan.building.solar) {
    const c = ring.reduce<Vec3>((sum, p) => [sum[0] + p[0] / ring.length, 0, sum[2] + p[2] / ring.length], [0, 0, 0]);
    const plane = job.roof.find((p) => contains(p, c[0], c[2], 0));
    if (!plane) continue;
    const us = ring.map((p) => dot(p, plane.e));
    const vs = ring.map((p) => dot(p, plane.s));
    const [u0, v0] = [Math.min(...us), Math.min(...vs)];
    const [w, h] = [Math.max(...us) - u0, Math.max(...vs) - v0];
    // Hochkant oder quer, je nachdem, was die Fläche besser füllt
    const upright = Math.floor(w / mw + 0.3) * Math.max(1, Math.floor(h / mh + 0.35));
    const across = Math.floor(w / mh + 0.3) * Math.max(1, Math.floor(h / mw + 0.35));
    const turn = h < mh * 0.65 || across > upright;
    const [a, b] = turn ? [mh, mw] : [mw, mh];
    const nu = Math.max(1, Math.floor(w / a + 0.3));
    const nv = Math.max(1, Math.floor(h / b + 0.35));
    const center = onPlane(job, plane, c[0], c[2], 0.11);
    for (let i = 0; i < nu; i++) {
      for (let k = 0; k < nv; k++) {
        const o = add(add(center.o, plane.e, (i - (nu - 1) / 2) * a), plane.s, (k - (nv - 1) / 2) * b);
        if (![[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].every(([p, q]) => {
          const corner = add(add(o, plane.e, p! * a), plane.s, q! * b);
          return contains(plane, corner[0], corner[2], 0.02);
        })) continue;
        if (job.detail === 'far') {
          const [ea, sb] = [a / 2 - 0.01, b / 2 - 0.01];
          const q = (i1: number, k1: number) => add(add(o, plane.e, i1 * ea), plane.s, k1 * sb);
          mesh.quad(q(-1, -1), q(1, -1), q(1, 1), q(-1, 1), job.colors.solar!);
          continue;
        }
        const back: Vec3 = [-plane.e[0], -plane.e[1], -plane.e[2]];
        part(job, 'solarModule', turn ? { o, r: plane.s, up: back, n: plane.n } : { o, r: plane.e, up: plane.s, n: plane.n });
      }
    }
  }
}

function onRoof(job: Job): void {
  const { mesh, plan, roof, colors, thickness, detail } = job;
  const { style } = plan;
  const random = randomOf(`${plan.building.id}/dach`);
  if (plan.survey.onRoof) {
    let count = 0;
    for (const { kind, at: [x, z], size } of plan.survey.onRoof) {
      const plane = roof.find((p) => contains(p, x, z, 0));
      if (!plane) continue;
      if (kind === 'skylight' && detail !== 'far') part(job, 'skylight', onPlane(job, plane, x, z), { colors: { sky: glass('sky', random(), 0) } });
      else if (kind === 'chimney') {
        const ridge = Math.max(...plane.edges.map((e) => e.a[1]));
        chimney(job, plane, [x, 0, z], ridge + thickness + 0.65, count++, size);
      } else if (kind === 'dome') dome(job, plane, x, z, size ?? 1.2);
      else if (kind === 'vent' && (detail === 'near' || detail === 'shade')) part(job, 'ventPipe', { o: onPlane(job, plane, x, z).o, r: [1, 0, 0], up: UP, n: [0, 0, 1] });
    }
    return;
  }
  const sorted = roof.filter((p) => p.slope > 0.15).toSorted((a, b) => extent(b) - extent(a));
  const main = sorted[0];
  if (!main) return;
  const ridgeEdge = main.edges
    .filter((e) => e.kind === 'shared' && Math.abs(e.a[1] - e.b[1]) < 0.3)
    .toSorted((a, b) => length(sub(b.b, b.a)) - length(sub(a.b, a.a)))[0];
  const taken: Vec3[] = [];
  const blocked = (p: Vec3, r: number) =>
    taken.some((t) => Math.hypot(t[0] - p[0], t[2] - p[2]) < r) ||
    plan.building.solar.some((ring) => ring.some((q) => Math.hypot(q[0] - p[0], q[2] - p[2]) < r * 0.6) || insideRing(ring, p[0], p[2]));

  // Kamin knapp unter dem First
  if (ridgeEdge) {
    const dir = sub(ridgeEdge.b, ridgeEdge.a);
    const count = length(dir) > 9 && random() < 0.45 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const t = count === 2 ? 0.25 + i * 0.45 + random() * 0.08 : 0.25 + random() * 0.5;
      const p = add(ridgeEdge.a, dir, t);
      const c: Vec3 = [p[0] - ridgeEdge.out[0] * 0.55, 0, p[2] - ridgeEdge.out[1] * 0.55];
      if (!contains(main, c[0], c[2], 0.2)) continue;
      taken.push(c);
      chimney(job, main, c, ridgeEdge.a[1] + thickness + 0.55 + random() * 0.35, i);
    }
  }

  if (detail === 'far') return;

  // Dachfenster
  for (let i = 0, set = 0; i < 14 && set < style.skylights; i++) {
    const plane = sorted[Math.floor(random() * Math.min(sorted.length, 2))]!;
    const p = randomPoint(plane, random);
    const v = (dot([p[0], plane.height(p[0], p[1]), p[1]], plane.s) - plane.v0) / Math.max(extentV(plane), 0.1);
    const c: Vec3 = [p[0], 0, p[1]];
    if (v < 0.35 || v > 0.72 || !contains(plane, p[0], p[1], 1.1) || blocked(c, 1.8)) continue;
    taken.push(c);
    set++;
    part(job, 'skylight', onPlane(job, plane, p[0], p[1]), { colors: { sky: glass('sky', random(), 0) } });
  }

  if (detail !== 'near' && detail !== 'shade') return;

  // Entlüftung
  for (let i = 0; i < 8; i++) {
    const p = randomPoint(main, random);
    const c: Vec3 = [p[0], 0, p[1]];
    if (!contains(main, p[0], p[1], 0.9) || blocked(c, 1.2)) continue;
    const f = onPlane(job, main, p[0], p[1]);
    part(job, 'ventPipe', { o: f.o, r: [1, 0, 0], up: UP, n: [0, 0, 1] });
    break;
  }

  // Laufrost unter dem Kamin
  const stack = taken[0];
  if (style.roofStep && ridgeEdge && stack) {
    const f = onPlane(job, main, stack[0], stack[2]);
    const spot = add(f.o, main.s, -0.75);
    if (contains(main, spot[0], spot[2], 0.5)) {
      part(job, 'roofStep', { ...f, o: spot });
      taken.push(spot);
    }
  }

  if (style.antenna && ridgeEdge) {
    const p = add(ridgeEdge.a, sub(ridgeEdge.b, ridgeEdge.a), 0.12 + random() * 0.76);
    const c: Vec3 = [p[0] - ridgeEdge.out[0] * 0.3, 0, p[2] - ridgeEdge.out[1] * 0.3];
    if (contains(main, c[0], c[2], 0.15) && !blocked(c, 1.2)) {
      const f = onPlane(job, main, c[0], c[2]);
      const turn = random() * 0.5 + 0.4;
      part(job, 'antenna', { o: f.o, r: [Math.cos(turn), 0, -Math.sin(turn)], up: UP, n: [Math.sin(turn), 0, Math.cos(turn)] });
      taken.push(c);
    }
  }

  if (style.dish && ridgeEdge) {
    // Schüssel nach Süden, am Mast neben dem First
    const south = sorted.toSorted((a, b) => b.n[2] - a.n[2])[0]!;
    for (let i = 0; i < 10; i++) {
      const p = randomPoint(south, random);
      if (!contains(south, p[0], p[1], 1) || blocked([p[0], 0, p[1]], 1.6)) continue;
      const f = onPlane(job, south, p[0], p[1], -0.05);
      const n = normalize([0.18, 0, 1]);
      part(job, 'dish', { o: f.o, r: [n[2], 0, -n[0]], up: UP, n });
      taken.push(f.o);
      break;
    }
  }

  if (style.snowGuard) {
    for (const plane of sorted) {
      for (const edge of plane.edges) {
        const long = length(sub(edge.b, edge.a));
        if (edge.kind !== 'eave' || long < 3) continue;
        const dir = normalize(sub(edge.b, edge.a));
        if (style.snowLog) {
          const logs = Math.max(1, Math.round((long - 0.5) / 2));
          const each = (long - 0.5) / logs;
          for (let i = 0; i < logs; i++) {
            const p = add(add(edge.a, dir, 0.25 + each * (i + 0.5)), plane.s, 0.5);
            part(job, 'snowLog', { o: add([p[0], p[1] + thickness, p[2]], plane.n, 0.02), r: dir, up: plane.s, n: plane.n }, { w: each });
          }
          continue;
        }
        const count = Math.floor((long - 0.4) / 1);
        for (let i = 0; i < count; i++) {
          const p = add(add(edge.a, dir, (long - count) / 2 + i + 0.5), plane.s, 0.5);
          part(job, 'snowGuard', { o: add([p[0], p[1] + thickness, p[2]], plane.n, 0.02), r: dir, up: plane.s, n: plane.n });
        }
      }
    }
  }
  void mesh;
  void colors;
}

function chimney(job: Job, plane: RoofPlane, c: Vec3, top: number, index: number, side = index === 0 ? 0.52 : 0.42): void {
  const { mesh, thickness, plan, colors } = job;
  const kind = plan.style.chimney;
  const s =
    kind === 'brick' ? surface('brick', '#7d5a4c') : kind === 'clad' ? colors.cladding! : render('renderCoarse', plan.style.wall);
  const r: Vec3 = plane.e;
  const n: Vec3 = normalize([-plane.s[0], 0, -plane.s[2]]);
  const size = side;
  const y = plane.height(c[0], c[2]) - 0.5;
  mesh.box([c[0], y, c[2]], r, UP, n, size, top - y, size, s, { bottom: false });
  if (job.detail === 'far') return;
  // Blechkragen
  const f = onPlane(job, plane, c[0], c[2], 0.012);
  mesh.box(add(f.o, plane.n, -0.02), plane.e, plane.n, [-plane.s[0], -plane.s[1], -plane.s[2]], size + 0.24, 0.045, (size + 0.12) / Math.cos(plane.slope) + 0.2, colors.cladding!);
  const frame: Frame = { o: [c[0], top, c[2]], r, up: UP, n };
  part(job, index > 0 ? 'chimneyCap' : (plan.style.chimneyTop ?? (kind === 'clad' ? 'chimneyCap' : 'chimneyHood')), frame);
  void thickness;
}

function insideRing(ring: readonly Vec3[], x: number, z: number): boolean {
  let hit = false;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    if (a[2] > z !== b[2] > z && x < ((b[0] - a[0]) * (z - a[2])) / (b[2] - a[2]) + a[0]) hit = !hit;
  });
  return hit;
}

function extent(plane: RoofPlane): number {
  let area = 0;
  for (const { a, b } of plane.edges) area += a[0] * b[2] - b[0] * a[2];
  return Math.abs(area) / 2;
}

function extentV(plane: RoofPlane): number {
  return Math.max(...plane.edges.map(({ a }) => dot(a, plane.s))) - plane.v0;
}

function randomPoint(plane: RoofPlane, random: () => number): [number, number] {
  const xs = plane.edges.map((e) => e.a[0]);
  const zs = plane.edges.map((e) => e.a[2]);
  const [x0, z0] = [Math.min(...xs), Math.min(...zs)];
  return [x0 + random() * (Math.max(...xs) - x0), z0 + random() * (Math.max(...zs) - z0)];
}

// ---------------------------------------------------------------- Erker und Balkontürme

function bay(job: Job, bottom: number): void {
  const { mesh, plan, detail } = job;
  walls(job);
  roofs(job);
  // Unterseite, als Fächer um die erste Ecke
  const { footprint } = plan.building;
  const under = render(plan.style.wallLayer, plan.style.wall);
  const corners = footprint.map(([x, z]) => mesh.vertex(x, bottom, z, 0, -1, 0, x, z, under, 0.6));
  const turn = footprint.reduce((sum, [ax, az], i) => {
    const [bx, bz] = footprint[(i + 1) % footprint.length]!;
    return sum + ax * bz - bx * az;
  }, 0) > 0;
  for (let i = 2; i < corners.length; i++) mesh.triangle(corners[0]!, corners[turn ? i - 1 : i]!, corners[turn ? i : i - 1]!);
  if (detail === 'far') for (const item of plan.items) panel(job, item);
  else for (const item of plan.items) opening(job, item);
}

/** Übereinanderliegende Balkone auf Stützen. */
function balconyTower(job: Job, { out, decks = [], open }: Attached): void {
  const { mesh, plan, colors, detail } = job;
  const { footprint, baseY } = plan.building;
  const n: Vec3 = [out[0], 0, out[1]];
  const r: Vec3 = [n[2], 0, -n[0]];
  const across = footprint.map(([x, z]) => x * r[0] + z * r[2]);
  const deep = footprint.map(([x, z]) => x * n[0] + z * n[2]);
  const [u0, u1, d0, d1] = [Math.min(...across), Math.max(...across), Math.min(...deep), Math.max(...deep)];
  const at = (u: number, y: number, d: number): Vec3 => [r[0] * u + n[0] * d, baseY + y, r[2] * u + n[2] * d];
  const [w, depth, middle] = [u1 - u0, d1 - d0, (u0 + u1) / 2];
  const slab = surface('concrete', '#c4c1b8');
  const post = 0.1;
  for (const u of [u0 + post, u1 - post]) mesh.box(at(u, -GROUND, d1 - post), r, UP, n, post, decks.at(-1)! + GROUND - 0.1, post, colors.railing!);
  decks.forEach((y, k) => {
    mesh.box(at(middle, y - 0.16, (d0 + d1) / 2), r, UP, n, w, 0.16, depth, slab, { ao: 0.8 });
    if (k === decks.length - 1 && !open) return;
    const sides: { mid: Vec3; along: Vec3; face: Vec3; long: number }[] = [
      { mid: at(middle, y, d1 - 0.04), along: r, face: n, long: w - 0.08 },
      { mid: at(u1 - 0.04, y, (d0 + d1) / 2), along: [-n[0], 0, -n[2]], face: r, long: depth - 0.08 },
      { mid: at(u0 + 0.04, y, (d0 + d1) / 2), along: n, face: [-r[0], 0, -r[2]], long: depth - 0.08 },
    ];
    for (const { mid, along, face, long } of sides) {
      mesh.box(add(mid, UP, 0.95), along, UP, face, long, 0.04, 0.06, colors.railing!, { alongV: true });
      mesh.box(add(mid, UP, 0.07), along, UP, face, long, 0.03, 0.04, colors.railing!, { alongV: true });
      if (detail === 'far' || detail === 'solid') {
        mesh.box(add(mid, UP, 0.1), along, UP, face, long, 0.85, 0.02, colors.railing!);
        continue;
      }
      const count = Math.max(1, Math.round(long / 0.12));
      for (let i = 0; i < count; i++) part(job, 'railBar', { o: add(mid, along, ((i + 0.5) / count - 0.5) * long), r: along, up: UP, n: face }, { h: 0.95 });
    }
  });
}

// ---------------------------------------------------------------- Carport

function carport(job: Job, site: Site): void {
  const { mesh, plan, roof, colors } = job;
  const { footprint, baseY } = plan.building;
  // Winklige Dächer haben mehrere Flächen: Neben ihnen zählt die nächste, nie über deren Rand hinaus verlängert.
  const height = (x: number, z: number) => {
    const plane = roof.find((p) => contains(p, x, z, -1)) ?? [...roof].sort((a, b) => edgeGap(a, x, z) - edgeGap(b, x, z))[0];
    if (!plane) return plan.building.eaveY;
    const tops = plane.edges.map(({ a }) => a[1]);
    return Math.min(Math.max(plane.height(x, z), Math.min(...tops)), Math.max(...tops));
  };
  const hosts = site.near.filter((b) => b.kind !== 'structure' && b.id !== plan.building.id).map((b) => b.footprint.map(([x, z]): Vec3 => [x, 0, z]));
  const atHouse = (x: number, z: number) => hosts.some((ring) => ringGap(ring, x, z) < 0.35);
  // Umlaufsinn statt Mittelpunkt, der liegt bei Winkeln außerhalb.
  const turn = Math.sign(footprint.reduce((sum, [ax, az], i) => {
    const [bx, bz] = footprint[(i + 1) % footprint.length]!;
    return sum + ax * bz - bx * az;
  }, 0));
  footprint.forEach(([ax, az], i) => {
    const [bx, bz] = footprint[(i + 1) % footprint.length]!;
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 0.6) return;
    const dir: Vec3 = [(bx - ax) / l, 0, (bz - az) / l];
    const n: Vec3 = [dir[2] * turn, 0, -dir[0] * turn];
    const r: Vec3 = [n[2], 0, -n[0]];
    const count = Math.max(1, Math.round(l / 3.2));
    for (let k = 0; k < count; k++) {
      const t = (l * k) / count;
      const p: Vec3 = [ax + dir[0] * (t + 0.12), 0, az + dir[2] * (t + 0.12)];
      if (atHouse(p[0], p[2])) continue;
      const inset = add(p, n, -0.12);
      const top = height(inset[0], inset[2]) - 0.2;
      if (top - baseY < 0.5) continue;
      mesh.box([inset[0], baseY - GROUND, inset[2]], r, UP, n, 0.12, top - baseY + GROUND, 0.12, colors.wood!, { alongV: false });
    }
    // Randbalken unter dem Dach
    if (atHouse((ax + bx) / 2, (az + bz) / 2)) return;
    const a: Vec3 = add([ax, height(ax, az), az], n, -0.12);
    const b: Vec3 = add([bx, height(bx, bz), bz], n, -0.12);
    const along = normalize(sub(b, a));
    const flip = dot(along, r) < 0;
    const rr: Vec3 = flip ? [-along[0], -along[1], -along[2]] : along;
    const up = normalize(cross(n, rr));
    const mid = add(add(a, sub(b, a), 0.5), up, -0.2);
    mesh.box(mid, rr, up, n, l - 0.05, 0.2, 0.1, colors.wood!, { alongV: true });
  });
}
