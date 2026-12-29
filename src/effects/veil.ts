import * as THREE from 'three/webgpu';
import { Fn, Loop, float, texture, uniform, uv, vec2, vec4 } from 'three/tsl';
import type { App, Hiding } from '../core/app.ts';

/** Felder des groben Bildes. 48 Felder sind 768 Bytes je Zeile, so liest WebGPU ohne Lücken zurück. */
const GRID = { width: 48, height: 30 };
/** Zwischenschritt: Zuerst wird das Bild auf dieses Vielfache des Rasters verkleinert. */
const STEP = 8;
/** Ein Ergebnis gilt höchstens so lange (ms). Bis es da ist, vergehen auf dem Mac schon 150 bis 200 ms. */
const OLD = 700;
/** Abstand (ms) zweier Aufnahmen, und wie viele zugleich unterwegs sein dürfen */
const EVERY = 50;
const UNDERWAY = 6;
/** Umkreis (m) um die Katze */
const CAT = 0.6;
/** So viel weiter weg als das Verdeckende muss etwas liegen: Meter und Anteil der Entfernung */
const CLEARANCE = { least: 0.3, share: 0.02 };

/** Das grobe Tiefenbild eines vergangenen Bildes mit der Kamera, die es sah. Entfernungen entlang der Blickrichtung in m. */
export class VeilView {
  /** Je Feld die fernste und die nächste sichtbare Stelle, zeilenweise von oben */
  readonly far = new Float32Array(GRID.width * GRID.height);
  readonly near = new Float32Array(GRID.width * GRID.height);
  readonly toView = new THREE.Matrix4();
  readonly projection = new THREE.Matrix4();
  readonly eye = new THREE.Vector3();
  time = -Infinity;
  /** Was sich bewegt, als Kugeln. Was es verdeckt, kann gleich wieder zu sehen sein. */
  readonly movers: [x: number, y: number, z: number, radius: number][] = [];
  /** Rohe Tiefen gehen wie bei WebGPU von 0 bis 1, nicht wie bei WebGL von -1 bis 1. */
  zeroToOne = true;

  look(camera: THREE.PerspectiveCamera): void {
    this.toView.copy(camera.matrixWorldInverse);
    this.projection.copy(camera.projectionMatrix);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.zeroToOne = camera.coordinateSystem === THREE.WebGPUCoordinateSystem || camera.reversedDepth;
  }

  /** Übernimmt je Feld vier Zahlen: fernste und nächste rohe Tiefe, Höhe im Bild von oben, unbenutzt. */
  read(data: Float32Array): void {
    const { width, height } = GRID;
    const { elements } = this.projection;
    const distance = (raw: number) => elements[14]! / ((this.zeroToOne ? raw : raw * 2 - 1) + elements[10]!);
    for (let r = 0; r < height; r++) {
      // WebGL liefert die unterste Zeile zuerst.
      const row = Math.min(height - 1, Math.floor(data[r * width * 4 + 2]! * height));
      for (let c = 0; c < width; c++) {
        this.far[row * width + c] = distance(data[(r * width + c) * 4]!);
        this.near[row * width + c] = distance(data[(r * width + c) * 4 + 1]!);
      }
    }
    for (const mover of this.movers) this.open(...mover);
  }

  /** Lässt offen, was in den Feldern einer Kugel zu sehen ist. */
  private open(x: number, y: number, z: number, radius: number): void {
    const { width, height } = GRID;
    const m = this.toView.elements;
    const p = this.projection.elements;
    const away = -(m[2]! * x + m[6]! * y + m[10]! * z + m[14]!);
    if (away < -radius) return;
    const nearest = Math.max(away - radius, 0.1);
    const u = (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / nearest, v = (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / nearest;
    const r = radius / nearest;
    const cell = (ndc: number, count: number) => Math.min(count, Math.max(0, Math.floor(((ndc + 1) / 2) * count)));
    // Seitlich reicht die Kugel auf ihrer fernen Seite näher zur Mitte.
    const least = nearest / Math.max(away, nearest);
    const span = (at: number, scale: number, count: number) => [cell(Math.min(at - r, at * least - r) * scale, count), cell(Math.max(at + r, at * least + r) * scale, count)] as const;
    const [c0, c1] = span(u, p[0]!, width);
    const [r0, r1] = span(-v, p[5]!, height);
    for (let row = r0; row <= Math.min(r1, height - 1); row++) this.far.fill(Infinity, row * width + c0, row * width + Math.min(c1, width - 1) + 1);
  }

  /** Liegt alles im Rechteck (NDC, y nach oben) ab der Entfernung `nearest` hinter dem, was zu sehen war? `moved`: Weg der Kamera seither */
  covers(left: number, right: number, bottom: number, top: number, nearest: number, moved: number): boolean {
    // Was damals nicht ganz im Bild lag, darüber ist nichts bekannt.
    if (left < -1 || right > 1 || bottom < -1 || top > 1) return false;
    const { width, height } = GRID;
    const [c0, c1] = [((left + 1) / 2) * width, ((right + 1) / 2) * width];
    const [r0, r1] = [((1 - top) / 2) * height, ((1 - bottom) / 2) * height];
    const limit = nearest * (1 - CLEARANCE.share) - CLEARANCE.least;
    const close = this.scan(c0 - 1, c1 + 1, r0 - 1, r1 + 1, limit);
    if (close === null) return false;
    // Bewegt sich die Kamera, wandern nahe Kanten am weitesten und geben am meisten frei.
    const shift = (moved / Math.max(close, 0.05)) * Math.max(this.projection.elements[0]! * width, this.projection.elements[5]! * height) * 0.5;
    if (shift < 0.25) return true;
    if (shift > 12) return false;
    return this.scan(c0 - 1 - shift, c1 + 1 + shift, r0 - 1 - shift, r1 + 1 + shift, limit) !== null;
  }

  /** Die nächste Stelle in den Feldern, oder null, wenn eines weiter als `limit` sehen lässt */
  private scan(c0: number, c1: number, r0: number, r1: number, limit: number): number | null {
    const { width, height } = GRID;
    let close = Infinity;
    const [firstColumn, lastColumn] = [Math.max(0, Math.floor(c0)), Math.min(width - 1, Math.floor(c1))];
    const lastRow = Math.min(height - 1, Math.floor(r1));
    for (let r = Math.max(0, Math.floor(r0)); r <= lastRow; r++) {
      for (let i = r * width + firstColumn; i <= r * width + lastColumn; i++) {
        if (!(this.far[i]! < limit)) return null;
        if (this.near[i]! < close) close = this.near[i]!;
      }
    }
    return close;
  }

  hidesSphere(x: number, y: number, z: number, radius: number, moved: number): boolean {
    const m = this.toView.elements;
    const away = -(m[2]! * x + m[6]! * y + m[10]! * z + m[14]!);
    const nearest = away - radius;
    if (nearest < 1) return false;
    const vx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
    const vy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
    const p = this.projection.elements;
    // Nach außen zählt die nahe Seite der Kugel, nach innen die ferne.
    const span = (at: number, side: 1 | -1) => (at + side * radius) / ((at + side * radius) * side > 0 ? nearest : away + radius);
    return this.covers(span(vx, -1) * p[0]!, span(vx, 1) * p[0]!, span(vy, -1) * p[5]!, span(vy, 1) * p[5]!, nearest, moved);
  }

  hidesBox({ min, max }: THREE.Box3, moved: number): boolean {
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
    return this.covers(left, right, bottom, top, nearest, moved);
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
  /** Weg der Kamera seit den beiden Ergebnissen; null, solange nichts Brauchbares da ist */
  private moved: [number, number] | null = null;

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
    const [last, before] = this.views;
    const usable = !this.app.mirrored && (params.manual ? before.time > 0 : now - before.time < OLD);
    this.moved = usable ? [camera.position.distanceTo(last.eye), camera.position.distanceTo(before.eye)] : null;
  }

  sphere(x: number, y: number, z: number, radius: number): boolean {
    const { moved, views: [last, before] } = this;
    return moved !== null && last.hidesSphere(x, y, z, radius, moved[0]) && before.hidesSphere(x, y, z, radius, moved[1]);
  }

  box(box: THREE.Box3): boolean {
    const { moved, views: [last, before] } = this;
    return moved !== null && last.hidesBox(box, moved[0]) && before.hidesBox(box, moved[1]);
  }

  /** Nach jedem Bild: verkleinert dessen Tiefe und holt sie, sobald die Grafikkarte so weit ist. */
  record(): void {
    const time = performance.now();
    const next = this.gone || time - this.recorded < EVERY ? undefined : this.spare.pop();
    if (!next) return;
    this.recorded = time;
    const { renderer, camera, mover, driving } = this.app;
    const { width, height } = this.depth.image as { width: number; height: number };
    this.size.value.set(width, height);
    // Aufgerundet, denn kein Bildpunkt darf fehlen.
    this.taps.value.set(Math.ceil(width / (GRID.width * STEP)) + 1, Math.ceil(height / (GRID.height * STEP)) + 1);
    next.look(camera);
    next.movers.length = 0;
    if (mover) next.movers.push([...mover.getWorldPosition(new THREE.Vector3()).toArray(), CAT]);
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
