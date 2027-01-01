import { blockAt, BLOCKS, STATUS, type Block } from './blocks.ts';
import { MARKS, type Mark, type Marks } from '../territory/marks.ts';
import type { Place as Nest } from '../rest/places.ts';
import { waters } from '../water/waters.ts';
import type { LandUse, Line, MapRoad, RoadKind, VillageMap } from './map-data.ts';

export interface Place {
  name: string;
  x: number;
  z: number;
  home?: boolean;
}

export interface CatMarker {
  x: number;
  z: number;
  /** Blickrichtung (sin yaw, cos yaw) */
  yaw: number;
}

/** Farben wie auf einem gedruckten Ortsplan */
const COLOR = {
  field: '#dcdfc3',
  land: { built: '#ece9e1', public: '#e6dfe6', meadow: '#cbd9ab', forest: '#a7c08c' } satisfies Record<LandUse, string>,
  water: '#86b3cf',
  tree: '#8fb076',
  building: '#b0644c',
  casing: '#a09c8e',
  road: { main: '#ffd766', street: '#ffffff', drive: '#f7f4ec', path: '#c9b48f' } satisfies Record<RoadKind, string>,
  boundary: '#7b5b86',
  outside: 'rgb(255 255 255 / 45%)',
  text: '#23282b',
  halo: 'rgb(255 255 255 / 85%)',
  cat: '#d9782b',
  goal: '#005b8c',
  task: '#f7b500',
  territory: '#b3245f',
  nest: '#c46a00',
};
const FONT = "'DINish Variable', sans-serif";
/** Pixel je Meter */
const SCALE = { min: 0.06, max: 6, start: 1.1 };
/** Ab diesem Maßstab lohnen sich kleine Dinge. */
const DETAIL = { trees: 0.8, paths: 0.22, drives: 0.35, buildings: 0.12 };
/** Mindestbreite der Straßen in Pixeln, damit das Netz auch von weit oben lesbar bleibt */
const MIN_WIDTH: Record<RoadKind, number> = { main: 2.4, street: 1.4, drive: 1, path: 1 };
/** Ab diesem Maßstab steht der Name des Blocks neben der Nummer. */
const BLOCK_NAMES = 0.5;
/** Zahlen zu Revier und Lieblingsplätzen stehen so weit über dem unteren Rand, über der Zeile mit den Tasten (px). */
const NOTES = 70;
const LABEL = { size: 13, spacing: 520, bend: 0.35 };

function trace(path: Path2D, line: ArrayLike<number>, close: boolean): void {
  path.moveTo(line[0]!, line[1]!);
  for (let i = 2; i < line.length; i += 2) path.lineTo(line[i]!, line[i + 1]!);
  if (close) path.closePath();
}

const area = (lines: readonly ArrayLike<number>[]): Path2D => {
  const path = new Path2D();
  for (const line of lines) trace(path, line, true);
  return path;
};

/** Zeichnet den Ortsplan. Norden ist oben. */
export class MapView {
  readonly canvas: HTMLCanvasElement;
  cat: CatMarker = { x: 0, z: 0, yaw: 0 };
  goal: { x: number; z: number } | null = null;
  /** Offene Ziele der Geschichte */
  tasks: readonly { x: number; z: number; label: string }[] = [];
  /** Fadenkreuz für das Gamepad */
  crosshair = false;
  blocksShown = true;
  /** Stelle, deren Block hervorgehoben ist. Ohne Zeiger ist es die Bildmitte. */
  pointer: { x: number; y: number } | null = null;
  private readonly blocks = BLOCKS.map((block) => ({ block, path: area([new Float32Array(block.ring.flat())]) }));
  private x = 0;
  private z = 0;
  private scale = SCALE.start;
  private readonly context: CanvasRenderingContext2D;
  private readonly places: readonly Place[];
  private readonly map: VillageMap;
  private readonly land: [string, Path2D][];
  private readonly water: Path2D;
  private readonly ditches: Path2D;
  private readonly buildings: Path2D;
  private readonly trees = new Path2D();
  private readonly boundary: Path2D;
  private readonly outside: Path2D;
  private readonly roads: { kind: RoadKind; width: number; path: Path2D }[] = [];
  private readonly named: MapRoad[];
  private readonly limits: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  private nests: readonly Nest[] = [];
  private marks: readonly Mark[] = [];
  private readonly smell = { path: new Path2D(), text: '' };
  private width = 0;
  private height = 0;

  constructor(canvas: HTMLCanvasElement, map: VillageMap, places: readonly Place[]) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d')!;
    this.map = map;
    this.places = places;
    const order: LandUse[] = ['meadow', 'forest', 'built', 'public'];
    this.land = order.map((use) => [COLOR.land[use], area(map.land[use] ?? [])]);
    // Dasselbe Wasser wie im Spiel. Die Kacheln nennen auch trockene Mulden und zugewachsene Gräben.
    this.water = area(waters.lakes.flatMap(({ rings }) => rings));
    this.ditches = new Path2D();
    for (const { line } of waters.ditches) trace(this.ditches, line.filter((_, i) => i % 3 !== 2), false);
    this.buildings = area(map.buildings);
    for (let i = 0; i < map.trees.length; i += 3) {
      const [x, z, r] = [map.trees[i]!, map.trees[i + 1]!, map.trees[i + 2]!];
      this.trees.moveTo(x + r, z);
      this.trees.arc(x, z, r, 0, Math.PI * 2);
    }
    this.boundary = area(map.boundary);
    const far = 1e5;
    this.outside = area([new Float32Array([-far, -far, far, -far, far, far, -far, far]), ...map.boundary]);

    for (const kind of ['path', 'drive', 'street', 'main'] as const) {
      const widths = Map.groupBy(map.roads.filter((r) => r.kind === kind), (r) => Math.max(1, Math.round(r.width)));
      for (const [width, roads] of widths) {
        const path = new Path2D();
        for (const { line } of roads) trace(path, line, false);
        this.roads.push({ kind, width, path });
      }
    }
    this.named = map.roads.filter((r) => r.name !== null);
    const outline = map.boundary.length > 0 ? map.boundary : map.roads.map((r) => r.line);
    for (const line of outline) {
      for (let i = 0; i < line.length; i += 2) {
        this.limits[0] = Math.min(this.limits[0], line[i]!);
        this.limits[1] = Math.min(this.limits[1], line[i + 1]!);
        this.limits[2] = Math.max(this.limits[2], line[i]!);
        this.limits[3] = Math.max(this.limits[3], line[i + 1]!);
      }
    }
  }

  useTerritory(marks: Marks): void {
    this.marks = marks.list;
    const path = new Path2D();
    for (const { x, z } of this.marks) {
      path.moveTo(x + MARKS.reach, z);
      path.arc(x, z, MARKS.reach, 0, Math.PI * 2);
    }
    this.smell.path = path;
    const count = this.marks.length;
    const area = (marks.area() / 1e4).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    this.smell.text = count === 0 ? '' : `Dein Revier: ${area} ha, ${count} ${count === 1 ? 'Marke' : 'Marken'}`;
  }

  usePlaces(nests: readonly Nest[]): void {
    this.nests = nests;
  }

  centerOn(x: number, z: number, scale = this.scale): void {
    this.scale = Math.min(SCALE.max, Math.max(SCALE.min, scale));
    this.x = Math.min(this.limits[2], Math.max(this.limits[0], x));
    this.z = Math.min(this.limits[3], Math.max(this.limits[1], z));
  }

  centerOnCat(): void {
    this.centerOn(this.cat.x, this.cat.z, Math.max(this.scale, SCALE.start));
  }

  /** Verschiebt den Ausschnitt um Bildschirmpixel. */
  pan(dx: number, dy: number): void {
    this.centerOn(this.x + dx / this.scale, this.z + dy / this.scale);
  }

  /** Vergrößert um einen Faktor. Der Punkt unter dem Zeiger bleibt stehen. */
  zoom(factor: number, px = this.width / 2, py = this.height / 2): void {
    const at = this.toWorld(px, py);
    const scale = Math.min(SCALE.max, Math.max(SCALE.min, this.scale * factor));
    this.centerOn(at.x - (px - this.width / 2) / scale, at.z - (py - this.height / 2) / scale, scale);
  }

  toWorld(px: number, py: number): { x: number; z: number } {
    return { x: this.x + (px - this.width / 2) / this.scale, z: this.z + (py - this.height / 2) / this.scale };
  }

  get center(): { x: number; z: number } {
    return { x: this.x, z: this.z };
  }

  /** Zeigt die ganze Gemeinde. */
  showAll(): void {
    const [minX, minZ, maxX, maxZ] = this.limits;
    const scale = 0.94 * Math.min(this.canvas.clientWidth / (maxX - minX), this.canvas.clientHeight / (maxZ - minZ));
    this.centerOn((minX + maxX) / 2, (minZ + maxZ) / 2, scale);
  }

  get block(): Block | null {
    const { x, z } = this.pointer ? this.toWorld(this.pointer.x, this.pointer.y) : this.center;
    return blockAt(x, z);
  }

  draw(): void {
    const { canvas, context: c, scale } = this;
    const ratio = Math.min(devicePixelRatio, 2);
    this.width = canvas.clientWidth;
    this.height = canvas.clientHeight;
    const [w, h] = [Math.round(this.width * ratio), Math.round(this.height * ratio)];
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];

    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = COLOR.field;
    c.fillRect(0, 0, w, h);
    const s = scale * ratio;
    c.setTransform(s, 0, 0, s, w / 2 - this.x * s, h / 2 - this.z * s);
    c.lineJoin = c.lineCap = 'round';

    for (const [color, path] of this.land) {
      c.fillStyle = color;
      c.fill(path);
    }
    c.fillStyle = c.strokeStyle = COLOR.water;
    c.fill(this.water);
    c.lineWidth = Math.max(1.5, 1 / scale);
    c.stroke(this.ditches);

    const shown = this.roads.filter(
      ({ kind }) => (kind !== 'path' || scale > DETAIL.paths) && (kind !== 'drive' || scale > DETAIL.drives),
    );
    const widthOf = ({ kind, width }: { kind: RoadKind; width: number }) => Math.max(width, MIN_WIDTH[kind] / scale);
    c.strokeStyle = COLOR.casing;
    for (const road of shown) {
      if (road.kind === 'path') continue;
      c.lineWidth = widthOf(road) + 1.6 / scale;
      c.stroke(road.path);
    }
    for (const road of shown) {
      c.strokeStyle = COLOR.road[road.kind];
      c.lineWidth = widthOf(road);
      c.setLineDash(road.kind === 'path' ? [4 / scale, 3 / scale] : []);
      c.lineCap = road.kind === 'path' ? 'butt' : 'round';
      c.stroke(road.path);
    }
    c.setLineDash([]);
    if (scale > DETAIL.trees) {
      c.fillStyle = COLOR.tree;
      c.globalAlpha = 0.7;
      c.fill(this.trees);
      c.globalAlpha = 1;
    }
    if (scale > DETAIL.buildings) {
      c.fillStyle = COLOR.building;
      c.fill(this.buildings);
    }
    if (this.map.boundary.length > 0) {
      c.fillStyle = COLOR.outside;
      c.fill(this.outside, 'evenodd');
      c.strokeStyle = COLOR.boundary;
      c.lineWidth = 2.5 / scale;
      c.setLineDash([10 / scale, 5 / scale, 2 / scale, 5 / scale]);
      c.stroke(this.boundary);
      c.setLineDash([]);
    }

    if (this.blocksShown) this.drawBlocks();
    this.drawTerritory();

    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    // Rund um die Katze bleibt frei, damit kein Name unter ihr verschwindet.
    const [catX, catY] = this.toScreen(this.cat.x, this.cat.z);
    const taken = [new DOMRect(catX - 15, catY - 15, 30, 30)];
    if (this.blocksShown) this.drawBlockLabels(taken);
    this.drawMarks();
    this.drawNests();
    this.drawPlaces(taken);
    this.drawStreetNames(taken);
    this.drawTasks();
    if (this.goal) this.drawGoal(this.goal);
    this.drawCat();
    if (this.crosshair) this.drawCrosshair();
    this.drawScale();
  }

  private drawBlocks(): void {
    const { context: c, scale } = this;
    const active = this.block;
    // Von unwichtig nach wichtig, damit gemeinsame Grenzen die auffälligere Farbe behalten.
    const rank = (block: Block) => Number(block.status !== 'basic') + 2 * Number(block === active);
    for (const { block, path } of this.blocks.toSorted((a, b) => rank(a.block) - rank(b.block))) {
      const { color } = STATUS[block.status];
      c.globalAlpha = (block.status === 'basic' ? 0.06 : 0.28) + (block === active ? 0.1 : 0);
      c.fillStyle = color;
      c.fill(path);
      c.globalAlpha = 1;
      c.strokeStyle = COLOR.halo;
      c.lineWidth = (block === active ? 7 : 4.5) / scale;
      c.stroke(path);
      c.strokeStyle = color;
      c.lineWidth = (block === active ? 4 : 2) / scale;
      c.stroke(path);
    }
  }

  /** Alle Kreise in einem Pfad: Wo sie sich überlappen, wird die Farbe nicht dunkler. */
  private drawTerritory(): void {
    const { context: c, scale } = this;
    if (this.marks.length === 0) return;
    c.fillStyle = c.strokeStyle = COLOR.territory;
    c.globalAlpha = 0.3;
    c.fill(this.smell.path);
    // Aus der Ferne wäre die Fläche nur ein Punkt.
    c.globalAlpha = 0.45;
    c.lineWidth = 3 / scale;
    if (scale < 0.5) c.stroke(this.smell.path);
    c.globalAlpha = 1;
  }

  /** Ein kleiner Pfotenabdruck je Marke */
  private drawMarks(): void {
    const { context: c, scale } = this;
    const size = Math.min(1, scale / 1.4);
    if (this.smell.text) {
      c.font = `650 14px ${FONT}`;
      c.textAlign = 'left';
      c.textBaseline = 'middle';
      this.text(this.smell.text, 24, this.height - NOTES);
    }
    if (size < 0.4) return;
    c.fillStyle = COLOR.territory;
    c.strokeStyle = '#fff';
    c.lineWidth = 2.5;
    for (const { x, z } of this.marks) {
      const [px, py] = this.toScreen(x, z);
      if (px < -10 || py < -10 || px > this.width + 10 || py > this.height + 10) continue;
      c.beginPath();
      c.ellipse(px, py + 2.5 * size, 4 * size, 3.2 * size, 0, 0, Math.PI * 2);
      for (const [dx, dy] of [[-4.6, -1.6], [-1.7, -4.4], [1.7, -4.4], [4.6, -1.6]] as const) {
        c.moveTo(px + (dx + 1.6) * size, py + dy * size);
        c.arc(px + dx * size, py + dy * size, 1.6 * size, 0, Math.PI * 2);
      }
      c.stroke();
      c.fill();
    }
  }

  /** Lieblingsplätze: ein Kissen mit „z“ */
  private drawNests(): void {
    const { context: c } = this;
    const count = this.nests.length;
    if (count === 0) return;
    c.textBaseline = 'middle';
    c.font = `650 14px ${FONT}`;
    c.textAlign = 'left';
    this.text(`${count} ${count === 1 ? 'Lieblingsplatz' : 'Lieblingsplätze'}`, 24, this.height - NOTES - (this.smell.text ? 22 : 0));
    if (this.scale < 0.4) return;
    c.font = `750 12px ${FONT}`;
    c.textAlign = 'center';
    c.lineWidth = 2.5;
    for (const { x, z } of this.nests) {
      const [px, py] = this.toScreen(x, z);
      c.beginPath();
      c.roundRect(px - 9, py - 7, 18, 14, 6);
      c.fillStyle = COLOR.nest;
      c.strokeStyle = '#fff';
      c.stroke();
      c.fill();
      c.fillStyle = '#fff';
      c.fillText('z', px, py - 0.5);
    }
  }

  private drawBlockLabels(taken: DOMRect[]): void {
    const { context: c } = this;
    c.textBaseline = 'middle';
    for (const { nr, name, status, label } of BLOCKS) {
      const [x, y] = this.toScreen(label[0]!, label[1]!);
      const badge = new DOMRect(x - 13, y - 13, 26, 26);
      if (overlaps(taken, badge)) continue;
      taken.push(badge);
      c.beginPath();
      c.arc(x, y, 12, 0, Math.PI * 2);
      c.fillStyle = STATUS[status].color;
      c.strokeStyle = '#fff';
      c.lineWidth = 3;
      c.stroke();
      c.fill();
      c.font = `700 14px ${FONT}`;
      c.textAlign = 'center';
      c.fillStyle = '#fff';
      c.fillText(String(nr), x, y + 0.5);
      if (this.scale < BLOCK_NAMES) continue;
      c.font = `700 14px ${FONT}`;
      c.textAlign = 'left';
      const rect = new DOMRect(x + 16, y - 9, c.measureText(name).width, 18);
      if (overlaps(taken, rect)) continue;
      taken.push(rect);
      this.text(name, x + 17, y + 0.5);
    }
  }

  private toScreen(x: number, z: number): [number, number] {
    return [(x - this.x) * this.scale + this.width / 2, (z - this.z) * this.scale + this.height / 2];
  }

  private text(text: string, x: number, y: number): void {
    const { context: c } = this;
    c.lineWidth = 3.5;
    c.lineJoin = 'round';
    c.strokeStyle = COLOR.halo;
    c.strokeText(text, x, y);
    c.fillStyle = COLOR.text;
    c.fillText(text, x, y);
  }

  private drawPlaces(taken: DOMRect[]): void {
    const { context: c } = this;
    c.font = `700 15px ${FONT}`;
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    for (const { name, x, z, home } of this.places) {
      const [px, py] = this.toScreen(x, z);
      const width = c.measureText(name).width;
      const free = ([[11, 0], [-11 - width, 0], [-width / 2, 17], [-width / 2, -17], [11, 20], [11, -20]] as const).find(
        ([dx, dy]) => !overlaps(taken, new DOMRect(px + dx, py + dy - 9, width, 18)),
      );
      if (!free) continue;
      taken.push(new DOMRect(px + free[0], py + free[1] - 9, width, 18), new DOMRect(px - 7, py - 7, 14, 14));
      c.beginPath();
      if (home) {
        c.moveTo(px - 7, py);
        c.lineTo(px, py - 7);
        c.lineTo(px + 7, py);
        c.lineTo(px + 5, py);
        c.lineTo(px + 5, py + 6);
        c.lineTo(px - 5, py + 6);
        c.lineTo(px - 5, py);
        c.closePath();
      } else c.arc(px, py, 4.5, 0, Math.PI * 2);
      c.fillStyle = COLOR.text;
      c.strokeStyle = '#fff';
      c.lineWidth = 2;
      c.stroke();
      c.fill();
      this.text(name, px + free[0], py + free[1] + 0.5);
    }
  }

  /** Straßennamen folgen der Straße und stehen nur, wo sie auf ein gerades Stück passen. */
  private drawStreetNames(taken: DOMRect[]): void {
    const { context: c, scale } = this;
    if (scale < 0.3) return;
    c.font = `550 ${LABEL.size}px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const { name, line, bounds } of this.named) {
      const [left, top] = this.toScreen(bounds[0], bounds[1]);
      const [right, bottom] = this.toScreen(bounds[2], bounds[3]);
      if (right < 0 || bottom < 0 || left > this.width || top > this.height) continue;
      const half = c.measureText(name!).width / 2 + 4;
      const lengths = [0];
      for (let i = 2; i < line.length; i += 2) {
        lengths.push(lengths.at(-1)! + Math.hypot(line[i]! - line[i - 2]!, line[i + 1]! - line[i - 1]!) * scale);
      }
      const total = lengths.at(-1)!;
      if (total < half * 2) continue;
      const count = Math.max(1, Math.round(total / LABEL.spacing));
      for (let n = 0; n < count; n++) {
        const at = ((n + 0.5) / count) * total;
        const [mx, my] = this.along(line, lengths, at);
        if (mx < 0 || my < 0 || mx > this.width || my > this.height) continue;
        const [ax, ay] = this.along(line, lengths, at - half);
        const [bx, by] = this.along(line, lengths, at + half);
        const chord = Math.hypot(bx - ax, by - ay);
        const sag = Math.abs((bx - ax) * (my - ay) - (by - ay) * (mx - ax)) / (chord || 1);
        if (chord < half * 1.8 || sag > LABEL.size * LABEL.bend) continue;
        const [w, h] = [Math.abs(bx - ax) + 14, Math.abs(by - ay) + 14];
        const rect = new DOMRect(mx - w / 2, my - h / 2, w, h);
        if (overlaps(taken, rect)) continue;
        taken.push(rect);
        let angle = Math.atan2(by - ay, bx - ax);
        if (Math.abs(angle) > Math.PI / 2) angle += Math.PI;
        c.save();
        c.translate(mx, my);
        c.rotate(angle);
        this.text(name!, 0, 0.5);
        c.restore();
      }
    }
  }

  private along(line: Line, lengths: readonly number[], at: number): [number, number] {
    let i = 1;
    while (i < lengths.length - 1 && lengths[i]! < at) i++;
    const from = lengths[i - 1]!;
    const t = (at - from) / (lengths[i]! - from || 1);
    const p = (i - 1) * 2;
    return this.toScreen(line[p]! + (line[p + 2]! - line[p]!) * t, line[p + 1]! + (line[p + 3]! - line[p + 1]!) * t);
  }

  /** Katzenkopf von oben, die Ohren zeigen in Blickrichtung. */
  private drawCat(): void {
    const { context: c } = this;
    const [x, y] = this.toScreen(this.cat.x, this.cat.z);
    c.save();
    c.translate(x, y);
    c.rotate(Math.PI - this.cat.yaw);
    c.beginPath();
    c.moveTo(-9, -3);
    c.lineTo(-9.5, -14);
    c.lineTo(-2.5, -9);
    c.lineTo(2.5, -9);
    c.lineTo(9.5, -14);
    c.lineTo(9, -3);
    c.arc(0, 0, 9.5, -0.32, Math.PI + 0.32);
    c.closePath();
    c.lineJoin = 'round';
    c.lineWidth = 5;
    c.strokeStyle = '#fff';
    c.stroke();
    c.lineWidth = 1.5;
    c.strokeStyle = COLOR.text;
    c.fillStyle = COLOR.cat;
    c.fill();
    c.stroke();
    c.restore();
  }

  /** Ziele der Geschichte: gelbe Raute mit Namen, wie im Spielbild */
  private drawTasks(): void {
    const { context: c } = this;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `650 14px ${FONT}`;
    for (const { x, z, label } of this.tasks) {
      const [px, py] = this.toScreen(x, z);
      c.beginPath();
      c.moveTo(px, py - 9);
      c.lineTo(px + 9, py);
      c.lineTo(px, py + 9);
      c.lineTo(px - 9, py);
      c.closePath();
      c.fillStyle = COLOR.task;
      c.strokeStyle = '#16191a';
      c.lineWidth = 2.5;
      c.stroke();
      c.fill();
      this.text(label, px, py + 21);
    }
  }

  private drawGoal(goal: { x: number; z: number }): void {
    const { context: c } = this;
    const [x, y] = this.toScreen(goal.x, goal.z);
    c.beginPath();
    c.arc(x, y - 18, 8, Math.PI * 0.85, Math.PI * 0.15);
    c.lineTo(x, y);
    c.closePath();
    c.fillStyle = COLOR.goal;
    c.strokeStyle = '#fff';
    c.lineWidth = 3;
    c.stroke();
    c.fill();
    c.beginPath();
    c.arc(x, y - 18, 3, 0, Math.PI * 2);
    c.fillStyle = '#fff';
    c.fill();
  }

  private drawCrosshair(): void {
    const { context: c } = this;
    const [x, y] = [this.width / 2, this.height / 2];
    c.beginPath();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      c.moveTo(x + dx * 6, y + dy * 6);
      c.lineTo(x + dx * 16, y + dy * 16);
    }
    c.lineCap = 'round';
    c.strokeStyle = '#fff';
    c.lineWidth = 5;
    c.stroke();
    c.strokeStyle = COLOR.text;
    c.lineWidth = 2;
    c.stroke();
  }

  private drawScale(): void {
    const { context: c } = this;
    const meters = [10, 20, 50, 100, 200, 500, 1000, 2000].findLast((m) => m * this.scale <= 150) ?? 10;
    const length = meters * this.scale;
    const [x, y] = [this.width - 24 - length, this.height - 22];
    c.beginPath();
    c.moveTo(x, y - 6);
    c.lineTo(x, y);
    c.lineTo(x + length, y);
    c.lineTo(x + length, y - 6);
    c.lineCap = 'butt';
    c.strokeStyle = COLOR.halo;
    c.lineWidth = 5;
    c.stroke();
    c.strokeStyle = COLOR.text;
    c.lineWidth = 2;
    c.stroke();
    c.font = `550 12px ${FONT}`;
    c.textAlign = 'center';
    this.text(meters < 1000 ? `${meters} m` : `${meters / 1000} km`, x + length / 2, y - 12);
  }
}

const overlaps = (taken: readonly DOMRect[], r: DOMRect): boolean =>
  taken.some((t) => t.left < r.right && t.right > r.left && t.top < r.bottom && t.bottom > r.top);
