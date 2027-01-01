import * as THREE from 'three/webgpu';
import { Fn, Loop, float, texture, uniform, uv, vec2, vec4 } from 'three/tsl';
import type { App, Hiding } from '../core/app.ts';

/** Felder des groben Bildes. 48 Felder sind 768 Bytes je Zeile, so liest WebGPU ohne Lücken zurück. */
const GRID = { width: 48, height: 30 };
/** Zwischenschritt: Zuerst wird das Bild auf dieses Vielfache des Rasters verkleinert. */
const STEP = 8;
/** Ein Ergebnis gilt höchstens so lange (ms). Bis es da ist, vergehen auf dem Mac schon 150 bis 200 ms. */
const OLD = 700;
/** So weit (m) darf die Kamera seither gekommen sein. Nach einem Sprung passen die Felder nicht mehr aneinander, dann gilt alles als frei. */
const LEAP = 10;
/** Abstand (ms) zweier Aufnahmen, und wie viele zugleich unterwegs sein dürfen */
const EVERY = 50;
const UNDERWAY = 6;
/** So viel weiter weg als das Verdeckende muss etwas liegen: Meter und Anteil der Entfernung */
const CLEARANCE = { least: 0.3, share: 0.02 };

/** Das grobe Tiefenbild eines vergangenen Bildes mit der Kamera, die es sah. Entfernungen entlang der Blickrichtung in m. */
export class VeilView {
  /** Je Feld die fernste und die nächste sichtbare Stelle, zeilenweise von oben */
  readonly far = new Float32Array(GRID.width * GRID.height);
  readonly near = new Float32Array(GRID.width * GRID.height);
  readonly toWorld = new THREE.Matrix4();
  readonly toView = new THREE.Matrix4();
  readonly projection = new THREE.Matrix4();
  time = -Infinity;
  /** Was sich bewegt, als Kugeln. Was es verdeckt, kann gleich wieder zu sehen sein. */
  readonly movers: [x: number, y: number, z: number, radius: number][] = [];
  /** Rohe Tiefen gehen wie bei WebGPU von 0 bis 1, nicht wie bei WebGL von -1 bis 1. */
  zeroToOne = true;
  /** Ferne Grenze der Kamera. Was dort liegt, ist Himmel: Er steht nirgends und verdeckt nichts, auch wenn die Sichtweite kurz ist. */
  private limit = Infinity;

  look(camera: THREE.PerspectiveCamera): void {
    this.toWorld.copy(camera.matrixWorld);
    this.toView.copy(camera.matrixWorldInverse);
    this.projection.copy(camera.projectionMatrix);
    this.limit = camera.far * 0.99;
    this.zeroToOne = camera.coordinateSystem === THREE.WebGPUCoordinateSystem || camera.reversedDepth;
  }

  /** Übernimmt je Feld vier Zahlen: fernste und nächste rohe Tiefe, Höhe im Bild von oben, unbenutzt. */
  read(data: Float32Array): void {
    const { width, height } = GRID;
    const { elements } = this.projection;
    const distance = (raw: number) => {
      const away = elements[14]! / ((this.zeroToOne ? raw : raw * 2 - 1) + elements[10]!);
      return away < this.limit ? away : Infinity;
    };
    for (let r = 0; r < height; r++) {
      // WebGL liefert die unterste Zeile zuerst.
      const row = Math.min(height - 1, Math.floor(data[r * width * 4 + 2]! * height));
      for (let c = 0; c < width; c++) {
        this.far[row * width + c] = distance(data[(r * width + c) * 4]!);
        this.near[row * width + c] = distance(data[(r * width + c) * 4 + 1]!);
      }
    }
    for (const [x, y, z, radius] of this.movers) {
      const area = outline(this.toView.elements, this.projection.elements, x, y, z, radius, 0.1);
      if (area) eachCell(area, 0, (i) => { this.far[i] = Infinity; });
    }
  }
}

/** Rechteck im Bild in Feldern, Zeilen von oben */
interface Area { left: number; right: number; top: number; bottom: number }

function eachCell({ left, right, top, bottom }: Area, margin: number, visit: (i: number) => void): void {
  const [c0, c1] = [Math.max(0, Math.floor(left - margin)), Math.min(GRID.width - 1, Math.floor(right + margin))];
  const last = Math.min(GRID.height - 1, Math.floor(bottom + margin));
  for (let r = Math.max(0, Math.floor(top - margin)); r <= last; r++) for (let i = r * GRID.width + c0; i <= r * GRID.width + c1; i++) visit(i);
}

const column = (ndc: number): number => ((ndc + 1) / 2) * GRID.width;
const rowOf = (ndc: number): number => ((1 - ndc) / 2) * GRID.height;

/** Umriss einer Kugel im Bild, eher zu groß. null, wenn sie ganz hinter der Kamera liegt. */
function outline(m: readonly number[], p: readonly number[], x: number, y: number, z: number, radius: number, least: number): Area | null {
  const away = -(m[2]! * x + m[6]! * y + m[10]! * z + m[14]!);
  if (away < -radius) return null;
  const [near, far] = [Math.max(away - radius, least), Math.max(away + radius, least)];
  const vx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
  const vy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
  // Nach außen zählt die nahe Seite der Kugel, nach innen die ferne.
  const span = (at: number, side: 1 | -1) => (at + side * radius) / ((at + side * radius) * side > 0 ? near : far);
  return { left: column(span(vx, -1) * p[0]!), right: column(span(vx, 1) * p[0]!), top: rowOf(span(vy, 1) * p[5]!), bottom: rowOf(span(vy, -1) * p[5]!) };
}

/** Was vergangene Tiefenbilder über das jetzige Bild sagen. Wo sie nichts wissen, etwa hinter einer Ecke, die gerade aufgeht, gilt alles als frei. */
export class Shroud {
  private readonly far = new Float32Array(GRID.width * GRID.height);
  private readonly layer = new Float32Array(GRID.width * GRID.height);
  private readonly toView = new THREE.Matrix4();
  private readonly projection = new THREE.Matrix4();
  private readonly step = new THREE.Matrix4();
  private readonly edge = { left: 0, right: 0, top: 0, bottom: 0 };

  /** Legt die Tiefenbilder so, wie ihre Stellen von der jetzigen Kamera aus liegen. */
  lay(camera: THREE.PerspectiveCamera, views: readonly VeilView[]): void {
    this.toView.copy(camera.matrixWorldInverse);
    this.projection.copy(camera.projectionMatrix);
    this.far.fill(0);
    for (const view of views) {
      this.layer.fill(-1);
      if (Math.hypot(...[12, 13, 14].map((i) => view.toWorld.elements[i]! - camera.matrixWorld.elements[i]!)) < LEAP) this.move(view);
      for (let i = 0; i < this.far.length; i++) this.far[i] = Math.max(this.far[i]!, this.layer[i]! < 0 ? Infinity : this.layer[i]!);
    }
  }

  private move({ far, near, toWorld, projection }: VeilView): void {
    const { width, height } = GRID;
    const m = this.step.multiplyMatrices(this.toView, toWorld).elements;
    const p = projection.elements, q = this.projection.elements;
    const { edge, layer } = this;
    for (let i = 0; i < far.length; i++) {
      const [c, r] = [i % width, Math.floor(i / width)];
      const farthest = Math.min(far[i]!, 1e5);
      edge.left = edge.top = Infinity;
      edge.right = edge.bottom = -Infinity;
      let most = 0;
      let behind = false;
      // Die Ecken des Felds, an der nächsten und der fernsten Stelle darin
      for (let k = 0; k < 8; k++) {
        const d = k & 4 ? farthest : Math.min(near[i]!, 1e5);
        const x = (((c + (k & 1)) / width) * 2 - 1) / p[0]! * d, y = (1 - ((r + ((k >> 1) & 1)) / height) * 2) / p[5]! * d;
        const away = -(m[2]! * x + m[6]! * y - m[10]! * d + m[14]!);
        if (away < 0.05) { behind = true; break; }
        const u = column(((m[0]! * x + m[4]! * y - m[8]! * d + m[12]!) * q[0]!) / away);
        const v = rowOf(((m[1]! * x + m[5]! * y - m[9]! * d + m[13]!) * q[5]!) / away);
        if (u < edge.left) edge.left = u;
        if (u > edge.right) edge.right = u;
        if (v < edge.top) edge.top = v;
        if (v > edge.bottom) edge.bottom = v;
        if (away > most) most = away;
      }
      if (behind) continue;
      if (far[i]! > 1e5) most = Infinity;
      // Ein Feld gilt als bekannt, wenn es bis auf einen schmalen Rand bedeckt ist.
      const [c0, c1] = [Math.max(0, Math.floor(edge.left + 0.25)), Math.min(width, Math.ceil(edge.right - 0.25))];
      const r1 = Math.min(height, Math.ceil(edge.bottom - 0.25));
      for (let row = Math.max(0, Math.floor(edge.top + 0.25)); row < r1; row++) {
        for (let at = row * width + c0; at < row * width + c1; at++) if (most > layer[at]!) layer[at] = most;
      }
    }
  }

  /** Liegt alles im Rechteck ab der Entfernung `nearest` hinter dem, was zu sehen ist? */
  private covers(area: Area, nearest: number): boolean {
    const { left, right, top, bottom } = area;
    const { width, height } = GRID;
    if (right < 0 || left > width || bottom < 0 || top > height) return false;
    const limit = nearest * (1 - CLEARANCE.share) - CLEARANCE.least;
    const [c0, c1] = [Math.max(0, Math.floor(left - 1)), Math.min(width - 1, Math.floor(right + 1))];
    const last = Math.min(height - 1, Math.floor(bottom + 1));
    for (let r = Math.max(0, Math.floor(top - 1)); r <= last; r++) {
      for (let i = r * width + c0; i <= r * width + c1; i++) if (!(this.far[i]! < limit)) return false;
    }
    return true;
  }

  hidesSphere(x: number, y: number, z: number, radius: number): boolean {
    const m = this.toView.elements;
    const nearest = -(m[2]! * x + m[6]! * y + m[10]! * z + m[14]!) - radius;
    if (nearest < 1) return false;
    return this.covers(outline(m, this.projection.elements, x, y, z, radius, 1)!, nearest);
  }

  hidesBox({ min, max }: THREE.Box3): boolean {
    const m = this.toView.elements;
    const p = this.projection.elements;
    let [left, right, bottom, top, nearest] = [Infinity, -Infinity, Infinity, -Infinity, Infinity];
    for (let i = 0; i < 8; i++) {
      const x = i & 1 ? max.x : min.x, y = i & 2 ? max.y : min.y, z = i & 4 ? max.z : min.z;
      const away = -(m[2]! * x + m[6]! * y + m[10]! * z + m[14]!);
      if (away < 1) return false;
      const u = ((m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) * p[0]!) / away;
      const v = ((m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) * p[5]!) / away;
      if (u < left) left = u;
      if (u > right) right = u;
      if (v < bottom) bottom = v;
      if (v > top) top = v;
      if (away < nearest) nearest = away;
    }
    return this.covers({ left: column(left), right: column(right), top: rowOf(top), bottom: rowOf(bottom) }, nearest);
  }
}

/**
 * Findet, was hinter Häusern, Hecken und Mauern verschwindet, damit es gar nicht erst gezeichnet wird. Dazu verkleinert die
 * Grafikkarte die Tiefe jedes Bildes auf wenige Felder, und die Schichten fragen beim Auswählen die letzten beiden Ergebnisse.
 * Verdeckt ist nur, was in beiden ganz dahinter lag; im Zweifel wird gezeichnet.
 */
export class Veil implements Hiding {
  private readonly app: App;
  private readonly small = new THREE.RenderTarget(GRID.width * STEP, GRID.height * STEP, { type: THREE.FloatType, depthBuffer: false });
  private readonly grid = new THREE.RenderTarget(GRID.width, GRID.height, { type: THREE.FloatType, depthBuffer: false });
  private readonly quads: THREE.QuadMesh[];
  private readonly size = uniform(new THREE.Vector2(1, 1));
  private readonly taps = uniform(new THREE.Vector2(1, 1), 'ivec2');
  private readonly depth: THREE.DepthTexture;
  /** Das jüngste Ergebnis und das davor */
  private views: [VeilView, VeilView] = [new VeilView(), new VeilView()];
  private readonly spare: VeilView[] = Array.from({ length: UNDERWAY }, () => new VeilView());
  private recorded = -Infinity;
  private gone = false;
  private readonly shroud = new Shroud();
  /** Es gibt brauchbare Ergebnisse. */
  private known = false;
  private usable = false;

  constructor(app: App, depth: THREE.DepthTexture) {
    this.app = app;
    this.depth = depth;
    for (const { texture: map } of [this.small, this.grid]) map.minFilter = map.magFilter = THREE.NearestFilter;
    const reversed = app.camera.reversedDepth || app.renderer.reversedDepthBuffer;
    type Node = THREE.Node<'float'>;
    const further = (a: Node, b: Node) => (reversed ? a.min(b) : a.max(b)) as Node;
    const closer = (a: Node, b: Node) => (reversed ? a.max(b) : a.min(b)) as Node;
    /** Fernste und nächste Tiefe aller Bildpunkte in einem Feld */
    const reduce = (source: THREE.Texture, size: THREE.Node<'vec2'>, taps: THREE.Node<'ivec2'>, cells: THREE.Vector2, last: boolean) => {
      const material = new THREE.NodeMaterial();
      material.fragmentNode = Fn(() => {
        const corner = uv().sub(vec2(0.5 / cells.x, 0.5 / cells.y)).mul(size).toVar();
        const result = vec2(reversed ? 1 : 0, reversed ? 0 : 1).toVar();
        Loop(taps.x.mul(taps.y), ({ i }: { i: THREE.Node<'int'> }) => {
          const at = corner.add(vec2(float(i.mod(taps.x)), float(i.div(taps.x)))).add(0.01).floor().add(0.5).div(size).min(0.99999);
          const seen = (texture(source).sample(at) as unknown as THREE.Node<'vec4'>).toVar();
          result.x.assign(further(result.x as unknown as Node, seen.x));
          result.y.assign(closer(result.y as unknown as Node, last ? seen.y : seen.x));
        });
        return vec4(result, uv().y, 1);
      })();
      return new THREE.QuadMesh(material);
    };
    const { width, height } = GRID;
    const middle = new THREE.Vector2(width * STEP, height * STEP);
    this.quads = [
      reduce(depth, this.size, this.taps as unknown as THREE.Node<'ivec2'>, middle, false),
      reduce(this.small.texture, uniform(middle), uniform(new THREE.Vector2(STEP, STEP), 'ivec2') as unknown as THREE.Node<'ivec2'>, new THREE.Vector2(width, height), true),
    ];
    app.hiding = this;
  }

  /** Vor der Auswahl eines Bildes, wenn die Kamera steht */
  aim(): void {
    const { camera, params } = this.app;
    const now = performance.now();
    const before = this.views[1];
    this.known = (params.manual ? before.time > 0 : now - before.time < OLD);
    // Im Wasser kann zu sehen sein, was die Kamera selbst nicht sieht.
    this.usable = this.known && !this.app.mirrored;
    if (this.known) this.shroud.lay(camera, this.views);
  }

  sphere(x: number, y: number, z: number, radius: number): boolean {
    return this.usable && this.shroud.hidesSphere(x, y, z, radius);
  }

  box(box: THREE.Box3): boolean {
    return this.usable && this.shroud.hidesBox(box);
  }

  covers(box: THREE.Box3): boolean {
    return this.known && this.shroud.hidesBox(box);
  }

  /** Nach jedem Bild: verkleinert dessen Tiefe und holt sie, sobald die Grafikkarte so weit ist. */
  record(): void {
    const time = performance.now();
    const next = this.gone || time - this.recorded < EVERY ? undefined : this.spare.pop();
    if (!next) return;
    this.recorded = time;
    const { renderer, camera, driving } = this.app;
    const { width, height } = this.depth.image as { width: number; height: number };
    this.size.value.set(width, height);
    // Aufgerundet, denn kein Bildpunkt darf fehlen.
    this.taps.value.set(Math.ceil(width / (GRID.width * STEP)) + 1, Math.ceil(height / (GRID.height * STEP)) + 1);
    next.look(camera);
    next.movers.length = 0;
    for (const { center, half } of driving) next.movers.push([...center.toArray(), Math.hypot(...half)]);
    const target = renderer.getRenderTarget();
    renderer.setRenderTarget(this.small);
    this.quads[0]!.render(renderer);
    renderer.setRenderTarget(this.grid);
    this.quads[1]!.render(renderer);
    renderer.setRenderTarget(target);
    renderer.readRenderTargetPixelsAsync(this.grid, 0, 0, GRID.width, GRID.height).then((data) => {
      next.read(data as Float32Array);
      next.time = time;
      this.spare.push(this.views[1]);
      this.views = [next, this.views[0]];
    }, () => {
      // Ohne Tiefe wird eben alles gezeichnet.
      this.gone = true;
    });
  }

  dispose(): void {
    this.gone = true;
    this.small.dispose();
    this.grid.dispose();
    for (const { material } of this.quads) (material as THREE.Material).dispose();
  }
}
