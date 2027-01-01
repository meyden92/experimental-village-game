import * as THREE from 'three/webgpu';
import { float, Fn, getViewPosition, texture, vec2, vec4 } from 'three/tsl';
import { shared } from '../core/shared.ts';
import type { App } from '../core/app.ts';
import { quality } from '../core/quality.ts';
import type { Effects } from '../effects/pipeline.ts';
import type { Lake, Waters } from './waters.ts';

/**
 * Echte Spiegelung: zeichnet die Welt ein zweites Mal, gesehen von unterhalb des Wassers. Das kostet fast ein
 * ganzes Bild, deshalb nur auf den Stufen `hoch` und `max`, nur für eine Wasserhöhe und nur, solange Wasser wirklich zu sehen
 * ist, nicht schon, wenn es hinter Häusern und Hecken im Blickfeld liegt.
 */
const MIRROR = {
  /** Kantenlänge im Verhältnis zum gerechneten Bild */
  scale: { mac: 0, hoch: 0.5, max: 0.7 }[quality.name],
  /** So weit (m) lohnt es sich für Seen und Teiche und für die schmalen Gräben. Dahinter spiegelt das Bild sich selbst. */
  lakes: { mac: 0, hoch: 180, max: 500 }[quality.name],
  ditches: { mac: 0, hoch: 20, max: 50 }[quality.name],
  /** Wellen zeigen auch, was knapp neben dem Spiegelbild liegt. */
  wider: 1.12,
  /** Bilder zwischen zwei Suchen nach dem nächsten Wasser, und um wie viel näher ein anderes sein muss */
  search: 10,
  closer: 0.75,
  /** Ein- und Ausblenden in s */
  fade: 0.3,
  /** Springt die Kamera so weit (m), gibt es nichts zu überblenden. */
  jump: 8,
};

type Vec2 = THREE.Node<'vec2'>;
type Vec3 = THREE.Node<'vec3'>;
type Vec4 = THREE.Node<'vec4'>;

export interface Reach {
  lakes: number;
  ditches: number;
}

const _box = new THREE.Box3();
const _ball = new THREE.Sphere(undefined, 1);

/** Abstand zum Ufer, 0 im Wasser */
function toShore({ rings }: Lake, x: number, z: number): number {
  let [inside, best] = [false, Infinity];
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const [ax, az, bx, bz] = [ring[j]!, ring[j + 1]!, ring[i]!, ring[i + 1]!];
      if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
      const [dx, dz] = [bx - ax, bz - az];
      const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
  }
  return inside ? 0 : best;
}

/** Höhe des nächsten Wassers im Blickfeld, null wenn keines nah genug ist. `hidden` sagt, was hinter anderem verschwindet. `current` bleibt, bis anderes deutlich näher liegt. */
export function mirrorLevel({ lakes, ditches }: Waters, eye: THREE.Vector3, view: THREE.Frustum, reach: Reach, current: number | null, hidden: (box: THREE.Box3) => boolean = () => false): number | null {
  let [best, level] = [Infinity, null as number | null];
  const offer = (distance: number, height: number) => {
    // Von unten gibt es keine Spiegelung.
    if (height > eye.y - 0.02) return;
    const score = distance * (current !== null && Math.abs(height - current) < 0.02 ? MIRROR.closer : 1);
    if (score < best) [best, level] = [score, height];
  };
  const near = ([x0, z0, x1, z1]: Lake['box'], most: number) =>
    Math.hypot(Math.max(x0 - eye.x, 0, eye.x - x1), Math.max(z0 - eye.z, 0, eye.z - z1)) < most;
  for (const lake of lakes) {
    if (!near(lake.box, reach.lakes)) continue;
    _box.min.set(lake.box[0], lake.level - 0.1, lake.box[1]);
    _box.max.set(lake.box[2], lake.level + 0.1, lake.box[3]);
    if (!view.intersectsBox(_box) || hidden(_box)) continue;
    const distance = toShore(lake, eye.x, eye.z);
    if (distance < reach.lakes) offer(distance, lake.level);
  }
  for (const { line, box } of ditches) {
    if (!near(box, reach.ditches)) continue;
    for (let i = 3; i < line.length; i += 3) {
      const [ax, az, ay, bx, bz, by] = line.slice(i - 3, i + 3) as [number, number, number, number, number, number];
      const [dx, dz] = [bx - ax, bz - az];
      const t = THREE.MathUtils.clamp(((eye.x - ax) * dx + (eye.z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      // Liegt die nächste Stelle hinter der Kamera, zählt eine weiter vorn.
      for (const at of [t, (t + 1) / 2, t / 2]) {
        _ball.center.set(ax + dx * at, ay + (by - ay) * at, az + dz * at);
        const distance = _ball.center.distanceTo(eye);
        if (distance < reach.ditches && view.intersectsSphere(_ball) && !hidden(_ball.getBoundingBox(_box))) offer(distance, _ball.center.y);
      }
    }
  }
  return level;
}

/** Spiegelt `camera` an der Höhe `level` nach `into` und legt deren nahe Grenze auf das Wasser. */
export function placeBelow(into: THREE.PerspectiveCamera, camera: THREE.PerspectiveCamera, level: number, wider = 1): void {
  const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const [x, y, z] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  camera.matrixWorld.extractBasis(x, y, z);
  // Das gespiegelte Bild steht auf dem Kopf, dafür bleibt die Drehrichtung der Dreiecke.
  x.y *= -1;
  y.set(-y.x, y.y, -y.z);
  z.y *= -1;
  into.position.set(eye.x, 2 * level - eye.y, eye.z);
  into.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  into.updateMatrixWorld(true);
  into.near = camera.near;
  into.far = camera.far;
  into.coordinateSystem = camera.coordinateSystem;
  const state = into as unknown as { _reversedDepth: boolean };
  state._reversedDepth = camera.reversedDepth;
  into.projectionMatrix.copy(camera.projectionMatrix);
  const e = into.projectionMatrix.elements;
  e[0] /= wider;
  e[5] /= wider;
  e[8] = e[9] = 0;

  // Schräge nahe Grenze nach Lengyel, hier auch für umgekehrte Tiefe: Was unter Wasser liegt, fällt weg.
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -level).applyMatrix4(into.matrixWorldInverse);
  const { normal: n, constant } = plane;
  // Die Ecke der fernen Grenze, die am höchsten über dem Wasser liegt, bleibt gerade noch im Bild.
  const { far } = into;
  const corner = (Math.abs(n.x) / e[0] + Math.abs(n.y) / e[5] - n.z) * far + constant;
  const s = far / Math.max(corner, 1e-3);
  const above = [n.x * s, n.y * s, n.z * s, constant * s] as const;
  const w = [0, 0, -1, 0] as const;
  const row = above.map((v, i) => (into.reversedDepth ? w[i]! - v : into.coordinateSystem === THREE.WebGPUCoordinateSystem ? v : 2 * v - w[i]!));
  [e[2], e[6], e[10], e[14]] = row as [number, number, number, number];
  into.projectionMatrixInverse.copy(into.projectionMatrix).invert();
}

/** Zittern je Bild in Bildpunkten, damit die zeitliche Glättung auch das Spiegelbild glättet */
const halton = (index: number, base: number): number => {
  let [result, share] = [0, 1];
  for (let i = index; i > 0; i = Math.floor(i / base)) result += (share /= base) * (i % base);
  return result;
};

export class WaterMirror {
  /** Wie stark das Spiegelbild gilt, und für welche Höhe */
  readonly amount = shared(0);
  readonly level = shared(0);
  private readonly app: App;
  private readonly effects: Effects;
  private readonly waters: Waters;
  private readonly hidden: () => readonly THREE.Object3D[];
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly planned = new THREE.PerspectiveCamera();
  private readonly target: THREE.RenderTarget;
  private readonly view = new THREE.Frustum();
  private readonly seen = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  /** Lage der Kamera, aus der das Spiegelbild stammt: Es ist ein Bild alt. */
  private readonly drawn = { view: shared(new THREE.Matrix4()), inverse: shared(new THREE.Matrix4()), eye: shared(new THREE.Vector3()) };
  private wanted: number | null = null;
  private frame = 0;
  private ready = false;
  private sudden = false;
  /** Im letzten bekannten Bild war kein Bildpunkt Wasser zu sehen. */
  private covered = false;
  private readonly from = new THREE.Vector3(Infinity, 0, 0);

  /** `hidden`: was im Spiegelbild fehlt, also das Wasser selbst */
  constructor(app: App, effects: Effects, waters: Waters, hidden: () => readonly THREE.Object3D[]) {
    this.app = app;
    this.effects = effects;
    this.waters = waters;
    this.hidden = hidden;
    this.target = effects.createTarget('Spiegelbild');
    this.camera.name = this.planned.name = 'Spiegel';
    app.background.add(this.camera);
    app.afterDraw.add(this.draw);
  }

  /** Die Grafikkarte zählt, ob von der Wasserfläche etwas zu sehen ist. Die Antwort ist ein paar Bilder alt. */
  watch(mesh: THREE.Mesh): void {
    mesh.occlusionTest = true;
    mesh.onBeforeRender = (renderer, _scene, camera) => {
      if (camera === this.app.camera) this.covered = (renderer as unknown as THREE.WebGPURenderer).isOccluded(mesh) === true;
    };
  }

  update(dt: number): void {
    const { camera } = this.app;
    camera.updateMatrixWorld();
    this.view.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
    const jumped = camera.position.distanceTo(this.from) > MIRROR.jump;
    this.from.copy(camera.position);
    if (jumped) {
      this.amount.value = 0;
      this.ready = false;
      this.sudden = true;
    }
    const on = this.amount.value > 0;
    if (this.frame++ % MIRROR.search === 0 || jumped) this.wanted = mirrorLevel(this.waters, camera.position, this.view, MIRROR, this.wanted, (box) => this.app.hiding?.covers(box) ?? false);
    if (this.covered) this.wanted = null;
    const { wanted } = this;
    if (wanted === null) this.sudden = false;
    const right = wanted !== null && Math.abs(wanted - this.level.value) < 1e-3;
    if (on && !right) this.amount.value = Math.max(0, this.amount.value - dt / MIRROR.fade);
    else if (right && this.ready) {
      this.amount.value = this.sudden ? 1 : Math.min(1, this.amount.value + dt / MIRROR.fade);
      this.sudden = false;
    }
    if (wanted !== null && !right && this.amount.value === 0) {
      this.level.value = wanted;
      this.ready = false;
    }
    if (!this.active) {
      this.app.mirrored = null;
      this.ready = false;
      return;
    }
    // Damit die Schichten auch zeigen, was nur im Wasser zu sehen ist
    placeBelow(this.planned, camera, this.level.value, MIRROR.wider);
    this.app.mirrored = this.seen.setFromProjectionMatrix(this.matrix.multiplyMatrices(this.planned.projectionMatrix, this.planned.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
  }

  private get active(): boolean {
    return this.amount.value > 0 || (this.wanted !== null && Math.abs(this.wanted - this.level.value) < 1e-3);
  }

  /** Nach dem Bild: Dann sind alle Schattenkarten neu. Das Wasser zeigt es im nächsten Bild. */
  private readonly draw = (): void => {
    const { app, camera } = this;
    if (!this.active || app.camera.position.y < this.level.value + 0.01) return;
    const { width, height } = this.effects.drawnSize;
    const [w, h] = [Math.max(1, Math.round(width * MIRROR.scale)), Math.max(1, Math.round(height * MIRROR.scale))];
    this.target.setSize(w, h);
    placeBelow(camera, app.camera, this.level.value, MIRROR.wider);
    const step = (this.frame % 16) + 1;
    camera.projectionMatrix.premultiply(this.matrix.makeTranslation((2 * halton(step, 2) - 1) / w, (2 * halton(step, 3) - 1) / h, 0));
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    const away = [...this.hidden(), ...app.unmirrored].filter((o) => o.visible);
    for (const o of away) o.visible = false;
    try {
      this.effects.drawScene(camera, this.target);
    } finally {
      for (const o of away) o.visible = true;
    }
    this.drawn.view.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.drawn.inverse.value.copy(camera.projectionMatrixInverse);
    this.drawn.eye.value.copy(camera.position);
    this.ready = true;
  };

  /** Was sich von `place` aus in Richtung `up` spiegelt: Farbe und im Alphakanal, wie weit weg es ist. */
  lookUp(place: Vec3, up: Vec3): Vec4 {
    const { view, inverse, eye } = this.drawn;
    const picture = texture(this.target.texture);
    const depth = texture(this.target.depthTexture!);
    const project = (point: Vec3): Vec2 => {
      const clip = (view.mul(vec4(point, 1)) as unknown as Vec4).toVar();
      return clip.xy.div(clip.w.max(1e-4)).mul(vec2(0.5, -0.5)).add(0.5).clamp(0.002, 0.998) as unknown as Vec2;
    };
    return Fn(() => {
      // Erst ohne Wellen: Wie weit ist das Gespiegelte weg? Nahes verschieben sie wenig, Fernes stark.
      const at = project(place).toVar();
      const found = getViewPosition(at, (depth.sample(at).level(float(0)) as unknown as Vec4).r, inverse) as unknown as Vec3;
      const away = found.length().sub(place.sub(eye).length()).clamp(0, FARTHEST).toVar();
      const bent = project(place.add(up.mul(away))).toVar();
      return vec4((picture.sample(bent).level(float(0)) as unknown as Vec4).rgb.clamp(0, BRIGHTEST), away);
    })() as unknown as Vec4;
  }

  dispose(): void {
    this.app.background.delete(this.camera);
    this.app.afterDraw.delete(this.draw);
    this.app.mirrored = null;
    this.target.dispose();
  }
}

/** Dahinter (m) ist im Spiegelbild Himmel. */
const FARTHEST = 3000;
/** Heller wird das Spiegelbild nicht: Den Glanz der Sonnenscheibe rechnet schon das Sonnenlicht. */
const BRIGHTEST = 12;
