import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, float, fract, int, interleavedGradientNoise, ivec2, lightShadowMatrix, max, normalWorld, normalWorldGeometry,
  positionWorld, screenCoordinate, texture, vec2, vec3, vec4, vogelDiskSample,
} from 'three/tsl';
import { quietList, shared, sharedList } from '../core/shared.ts';
import { MOVING, type Driving, type ShadowView } from '../core/app.ts';
import type { Ground } from '../world/terrain.ts';
import { quality } from '../core/quality.ts';
import { sunlight } from './sunlight.ts';

type FloatNode = THREE.Node<'float'>;
type Vec2Node = THREE.Node<'vec2'>;
type IntNode = THREE.Node<'int'>;

export interface CascadeSize {
  /** Halbe Kantenlänge des abgedeckten Quadrats in Metern */
  radius: number;
  mapSize: number;
  /** Mitte so weit vor der Kamera */
  ahead: number;
  /** So tief (m) unter der Mitte liegt noch Boden. Ohne Angabe reicht es für ebenen Boden. */
  depth?: number;
  /** Neu gezeichnet nach so viel Weg (m) oder so vielen Bildern, gezählt bei 30 je Sekunde */
  refresh: { distance: number; frames: number };
}

/** Erste Ebene für Netze, die nur in einer Karte stehen, siehe ShadowView */
const FIRST_LAYER = 10;
/** Ebene für Netze, die in allen Karten stehen, aber nicht im Bild. */
export const SHADOW_ONLY = 9;

/**
 * Zeichnet einen Schatten mit Vorder- und Rückseiten. Danach steht im Material wieder der alte Wert: three.js rechnet ihn in den
 * Schlüssel des Shaders ein, und ein geänderter Schlüssel ließ jeden Shader beim Start zweimal entstehen.
 */
export function withBothSides(material: THREE.Material, draw: () => void): void {
  const own = material.shadowSide;
  material.shadowSide = own ?? THREE.DoubleSide;
  draw();
  material.shadowSide = own;
}

const SHADOW = {
  /** Texel, um die der Empfänger entlang seiner Normale versetzt wird */
  normalBias: 1.1,
  /** Texel Tiefenversatz zur Sonne */
  depthBias: 0.6,
  /** Schatten werfende Dinge stehen höchstens so weit vor dem Ausschnitt, reicht für 50 m hohe Türme */
  casterReach: 110,
  /** Verstärkt den natürlichen Halbschatten leicht, Dunst um die Sonne wirkt wie eine größere Scheibe. */
  softness: 1.35,
  /** Weitester Verdecker, nach dem gesucht wird, in Metern Halbschattenradius */
  maxPenumbra: 0.16,
  /** Proben je Bildpunkt: Suche nach Verdeckern, davon zuerst `scout`, und Filter im Halbschatten */
  blockerSamples: 14,
  scout: 5,
  filterSamples: 16,
  /** In Karten mit gröberen Bildpunkten (m) genügt so ein Anteil der Proben, dort ist der Halbschatten nur wenige Texel breit. */
  coarse: { texel: 0.015, share: 0.6 },
};

/** Für Standbilder: Bei ruhender Kamera reicht es, die nahen Schatten selten neu zu zeichnen. */
const STILL = { distance: 0.01, frames: 12 };
/** Karten, die höchstens so viele Bilder alt werden, richten sich nach STILL. */
const LIVE_FRAMES = 2;
/**
 * Karte für Bewegtes, drei mal drei Kacheln. In der Mitte steht `App.mover`: Die Kachel reicht bis zur Schwanzspitze im
 * Sprung und so weit hinab, dass der Schatten auch vom Dach bis auf den Boden fällt. In den acht Kacheln darum stehen die
 * nächsten fahrenden Autos, verkleinert, denn eine eigene Karte wäre eine Textur zu viel (docs/licht.md).
 */
const TILE = 1.8;
const MOVER: CascadeSize = { radius: 1.5 * TILE, mapSize: 1536, ahead: 0, depth: 60, refresh: { distance: 0, frames: 1 } };
/** Innerhalb dieses Anteils der Karte liegt die Kachel der Katze. */
const OWN_TILE = 0.49 / 3;
/** Halbe Kantenlänge (m), die eine Kachel von einem Auto zeigt, und um wie viel sie es dafür verkleinert */
const CAR = { reach: 2.95, shrink: 0.9 / 3 };
/** Kacheln der Autos: Spalte und Zeile neben der Mitte */
const CAR_TILES = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const;
/** So viele Autos bekommen einen genauen Schatten. */
export const CAR_SHADOWS = CAR_TILES.length;
/** Ebene für die verkleinerten Autos, die nur in dieser Karte stehen */
export const CAR_CASTER = 7;
/** Ab dieser Neigung von der Sonne weg (Kosinus) bekommt eine Fläche auch mit ihrem Relief kein Sonnenlicht. */
const TURNED_AWAY = -0.02;

/** So weit (Grad) wandert die Sonne, bis die Karten nachziehen. Bei jedem Bild wanderte ihr Raster mit, und die Kanten flimmerten. */
const TURN = 0.1;

const _center = new THREE.Vector3();
const _part = new THREE.Vector3();
const _axes = new THREE.Matrix4();
const _shrink = new THREE.Matrix4();

/** Leichter Lichtstellvertreter: ShadowNode braucht nur Lage, Ziel und Schatten. */
class CascadeLight extends THREE.Object3D {
  readonly target = new THREE.Object3D();
  castShadow = true;
  shadow!: THREE.DirectionalLightShadow;
}

/** Zeichnet eine Schattenkarte mit rohen Tiefen; gefiltert wird in SunShadowNode. */
class CascadeMapNode extends THREE.ShadowNode {
  /** true nur in der Karte für Bewegtes, alle anderen lassen es aus. */
  moving = false;

  setupRenderTarget(shadow: THREE.LightShadow, builder: unknown): unknown {
    const base = THREE.ShadowNode.prototype as unknown as {
      setupRenderTarget(s: THREE.LightShadow, b: unknown): { depthTexture: THREE.DepthTexture };
    };
    const target = base.setupRenderTarget.call(this, shadow, builder);
    target.depthTexture.compareFunction = null;
    return target;
  }

  setupShadow(builder: unknown): unknown {
    const base = THREE.ShadowNode.prototype as unknown as { setupShadow(b: unknown): unknown };
    const node = base.setupShadow.call(this, builder);
    const { depthTexture } = (this as unknown as { shadowMap: { depthTexture: THREE.DepthTexture } }).shadowMap;
    depthTexture.minFilter = depthTexture.magFilter = THREE.NearestFilter;
    return node;
  }

  /**
   * Zeichnet Vorder- und Rückseiten. Die Vorgabe von three.js, nur Rückseiten, lässt an
   * Hausecken und am Fuß von Wänden Licht durch.
   */
  override getShadowRenderObjectFunction(
    ...args: Parameters<THREE.ShadowNode['getShadowRenderObjectFunction']>
  ): ReturnType<THREE.ShadowNode['getShadowRenderObjectFunction']> {
    const draw = super.getShadowRenderObjectFunction(...args);
    return (object, scene, camera, geometry, material, ...rest) => {
      if (object.layers.isEnabled(MOVING) !== this.moving && !(this.moving && object.layers.isEnabled(CAR_CASTER))) return;
      // Autos stehen verkleinert in ihrer Kachel, und in der Kachel der Katze hat eine Maus daneben nichts verloren.
      if (this.moving && object.layers.isEnabled(MOVING) && this.aside(object)) return;
      withBothSides(material, () => draw(object, scene, camera, geometry, material, ...rest));
    };
  }

  private aside(object: THREE.Object3D): boolean {
    const { light } = this as unknown as { light: CascadeLight };
    _part.setFromMatrixPosition(object.matrixWorld).sub(light.position);
    _center.copy(light.target.position).sub(light.position).normalize();
    return _part.addScaledVector(_center, -_part.dot(_center)).length() > TILE / 2;
  }

  /** Außerhalb der Karte entscheidet SunShadowNode, deshalb hier kein Rand. */
  setupShadowFilter(_builder: unknown, inputs: { filterFn: (i: unknown) => unknown }): unknown {
    return inputs.filterFn(inputs);
  }
}

class Cascade {
  readonly light = new CascadeLight();
  readonly node: CascadeMapNode;
  /** Die Karte für openAt; sie entsteht erst beim ersten Bild. */
  readonly probe = texture(new THREE.DepthTexture(1, 1));
  readonly size: CascadeSize;
  private readonly drawnAt = new THREE.Vector3(Infinity, 0, 0);
  private age = 0;
  /** Die Sonne ist gewandert, seit die Karte entstand */
  private turned = false;
  /** So tief unter und über der Mitte schneidet der ebene Boden den Ausschnitt noch */
  private depth = 0;
  /** Tiefe, die die Schattenkamera abdeckt, in Metern */
  readonly range = shared(1);

  constructor(size: CascadeSize, layer: number, filter: (cascade: Cascade, inputs: never) => FloatNode) {
    this.size = size;
    const camera = new THREE.OrthographicCamera(-size.radius, size.radius, size.radius, -size.radius, 0, 1);
    const light = new THREE.DirectionalLight();
    const shadow = light.shadow;
    if (layer === MOVING) {
      camera.layers.set(MOVING);
      camera.layers.enable(CAR_CASTER);
    }
    else {
      camera.layers.enable(layer);
      camera.layers.enable(SHADOW_ONLY);
    }
    shadow.camera = camera;
    shadow.mapSize.setScalar(size.mapSize);
    shadow.normalBias = SHADOW.normalBias * this.texel;
    shadow.autoUpdate = false;
    (shadow as unknown as { filterNode: unknown }).filterNode = (inputs: never) => filter(this, inputs);
    this.light.shadow = shadow;
    this.node = new CascadeMapNode(this.light as unknown as THREE.Light, shadow);
    this.node.moving = layer === MOVING;
  }

  /** Tiefe unter der Mitte, die die Karte noch zeigt */
  get below(): number {
    return this.depth;
  }

  get texel(): number {
    return (2 * this.size.radius) / this.size.mapSize;
  }

  /** Die Karte zieht beim nächsten freien Bild nach. */
  turn(): void {
    this.turned = true;
  }

  /** Setzt den Ausschnitt vor die Kamera, wenn die Karte fällig ist. Sagt, ob sie in diesem Bild neu entsteht. */
  place(camera: THREE.Camera, axes: SunAxes, ground: Ground, force: boolean, still: boolean, busy: boolean, aged: number): boolean {
    camera.getWorldDirection(_center);
    _center.y = 0;
    if (_center.lengthSq() > 1e-6) _center.normalize();
    _center.multiplyScalar(this.size.ahead).add(camera.position);
    // Die Schattenempfänger liegen am Boden, auch wenn die Kamera hoch darüber steht.
    _center.y = ground.heightAt(_center.x, _center.z);
    const map = (this.node as unknown as { shadowMap: { depthTexture: THREE.DepthTexture } | null }).shadowMap;
    if (map) this.probe.value = map.depthTexture;
    const { distance, frames } = still && this.live ? STILL : this.size.refresh;
    this.age += aged;
    if (!force && !this.turned && frames > 1 && this.age < frames && _center.distanceTo(this.drawnAt) < distance) return false;
    // Höchstens eine Karte je Bild, so bleibt jedes Bild gleich schnell.
    if (!force && busy) return false;
    this.age = 0;
    this.drawnAt.copy(_center);
    this.turned = false;
    this.center(_center, axes);
    return true;
  }

  /** Verschiebt den Ausschnitt in ganzen Texeln, damit Schattenkanten beim Laufen nicht flimmern. */
  center(at: THREE.Vector3, axes: SunAxes): void {
    const snap = (value: number) => Math.round(value / this.texel) * this.texel;
    const [r, u, s] = [snap(at.dot(axes.right)), snap(at.dot(axes.up)), at.dot(axes.sun)];
    const { light, size } = this;
    this.depth = size.depth ?? size.radius * (Math.hypot(axes.sun.x, axes.sun.z) / axes.sun.y) + 5;
    const range = SHADOW.casterReach + 2 * this.depth;
    if (range !== this.range.value) {
      this.range.value = range;
      const camera = light.shadow.camera as THREE.OrthographicCamera;
      camera.far = range;
      camera.updateProjectionMatrix();
    }
    light.position
      .set(0, 0, 0)
      .addScaledVector(axes.right, r)
      .addScaledVector(axes.up, u)
      .addScaledVector(axes.sun, s + range - this.depth);
    light.target.position.copy(light.position).sub(axes.sun);
    light.updateMatrixWorld(true);
    light.target.updateMatrixWorld(true);
    light.shadow.needsUpdate = true;
  }

  get live(): boolean {
    return this.size.refresh.frames <= LIVE_FRAMES;
  }
}

interface SunAxes {
  /** wie die Schattenkamera ausgerichtet: rechts, oben, zur Sonne */
  right: THREE.Vector3;
  up: THREE.Vector3;
  sun: THREE.Vector3;
}

/**
 * Sonnenschatten in drei Stufen um die Kamera, dazu eine kleine Karte für die Katze. Der Halbschatten wächst mit dem Abstand zum
 * verdeckenden Gegenstand. Das Rauschen der wenigen Proben glättet die zeitliche Kantenglättung.
 */
export class SunShadowNode extends THREE.ShadowBaseNode {
  readonly views: readonly ShadowView[];
  private readonly cascades: Cascade[];
  private readonly mover: Cascade;
  private readonly hasMover = shared(0);
  /** Mitte der Autos, die eine Kachel haben, und die der Karte */
  private readonly cars = CAR_TILES.map(() => new THREE.Vector4());
  private readonly carCount = shared(0, 'int');
  private readonly moverAt = shared(new THREE.Vector3());
  /** Sonnenstand der Karten; er folgt `sunlight.direction` in kleinen Schritten. */
  private readonly axes: SunAxes = { right: new THREE.Vector3(), up: new THREE.Vector3(), sun: new THREE.Vector3() };
  private readonly frame = shared(0);
  /** Nur eine Probe je Bildpunkt, zum Messen */
  private readonly hard: boolean;
  private forced = true;

  constructor(light: THREE.DirectionalLight, sizes: readonly CascadeSize[], hard = false) {
    super(light);
    this.hard = hard;
    this.aim();
    this.cascades = sizes.map((size, i) => new Cascade(size, FIRST_LAYER + i, (cascade, inputs) => this.filter(cascade, inputs)));
    this.mover = new Cascade(MOVER, MOVING, (cascade, inputs) => this.filter(cascade, inputs));
    this.views = this.cascades.map(({ size, texel, light }, i) => ({
      ...this.axes,
      layer: FIRST_LAYER + i,
      radius: size.radius,
      texel,
      position: light.position,
      get due() {
        return light.shadow.needsUpdate;
      },
    }));
  }

  /** Vor jedem Bild aufrufen, nachdem die Kamera steht. `aged`: um so viele Bilder altern die Karten; bei hoher Bildrate um weniger als eines. */
  place(camera: THREE.Camera, ground: Ground, mover: THREE.Object3D | null, driving: readonly Driving[], still = false, aged = 1): void {
    this.frame.value = (this.frame.value + 1) % 64;
    if (this.axes.sun.angleTo(sunlight.direction.value) > THREE.MathUtils.degToRad(TURN)) {
      this.aim();
      for (const cascade of this.cascades) cascade.turn();
    }
    let busy = false;
    // Je Bild höchstens eine Karte: Die nahe geht vor, dann die ferne, die mittlere nimmt das nächste freie Bild.
    const [near, middle, far] = this.cascades as [Cascade, Cascade, Cascade];
    for (const cascade of [near, far, middle]) busy = cascade.place(camera, this.axes, ground, this.forced, still, busy, aged) || busy;
    this.hasMover.value = mover ? 1 : 0;
    this.carCount.value = Math.min(driving.length, CAR_SHADOWS);
    if (mover || driving.length) {
      this.mover.center(mover ? mover.getWorldPosition(_center) : _center.copy(camera.position), this.axes);
      this.park(driving);
    }
    this.forced = false;
  }

  /** Stellt die Autos verkleinert in ihre Kacheln. In Richtung der Sonne bleibt ihre Größe, damit Tiefen Meter bleiben. */
  private park(driving: readonly Driving[]): void {
    const { right, up, sun } = this.axes;
    const { light, range, below } = this.mover;
    const at = this.moverAt.value.copy(light.position).addScaledVector(sun, below - range.value);
    _axes.makeBasis(right, up, sun);
    driving.slice(0, CAR_SHADOWS).forEach(({ center, caster, object }, i) => {
      const [column, row] = CAR_TILES[i]!;
      this.cars[i]!.set(center.x, center.y, center.z, 0);
      _part.copy(at).addScaledVector(right, column * TILE).addScaledVector(up, row * TILE);
      caster.matrixWorld.makeTranslation(_part)
        .multiply(_axes).multiply(_shrink.makeScale(CAR.shrink, CAR.shrink, 1)).multiply(_shrink.copy(_axes).transpose())
        .multiply(_shrink.makeTranslation(-center.x, -center.y, -center.z)).multiply(object.matrixWorld);
    });
  }

  private aim(): void {
    const { right, up, sun } = this.axes;
    sun.copy(sunlight.direction.value);
    right.set(0, 1, 0).cross(sun).normalize();
    up.copy(sun).cross(right).normalize();
  }

  /** Alle Stufen beim nächsten Bild neu zeichnen, etwa nach dem Laden einer Kachel. */
  refresh(): void {
    this.forced = true;
  }

  setup(): THREE.Node {
    return Fn((builder: THREE.NodeBuilder) => {
      this.setupShadowPosition(builder);
      const lit = float(1).toVar('sunLit');
      const open = float(1).toVar('sunCascadeOpen');
      const dither = this.noise(17);
      // Von der Sonne abgewandte Flächen sind ohnehin dunkel. Laub nicht, es lässt Licht durch.
      if (!(builder.material instanceof THREE.MeshSSSNodeMaterial)) {
        If(normalWorld.dot(shared(this.axes.sun)).lessThan(TURNED_AWAY), () => {
          lit.assign(0);
          open.assign(0);
        });
      }
      for (const cascade of this.cascades) {
        const matrix = lightShadowMatrix(cascade.light as unknown as THREE.Light) as unknown as THREE.Node<'mat4'>;
        const at = matrix.mul(vec4(positionWorld, 1)).xy.sub(0.5).abs();
        // Gerasterter Übergang zur nächsten Stufe im äußeren Zwanzigstel
        const edge = at.x.max(at.y).add(dither.mul(0.025));
        If(open.greaterThan(0.5).and(edge.lessThan(0.49)), () => {
          lit.assign(cascade.node as unknown as FloatNode);
          open.assign(0);
        });
      }
      const own = lightShadowMatrix(this.mover.light as unknown as THREE.Light) as unknown as THREE.Node<'mat4'>;
      const near = own.mul(vec4(positionWorld, 1)).xy.sub(0.5).abs();
      If(lit.greaterThan(0).and(this.carCount.greaterThan(0).or(this.hasMover.greaterThan(0.5).and(near.x.max(near.y).lessThan(OWN_TILE)))), () => {
        lit.assign(lit.min(this.mover.node as unknown as FloatNode));
      });
      // Flache Bilder von Bäumen bringen den Schatten ihrer Krone selbst mit, siehe crownShadow in plants/materials.ts.
      const { selfShadowNode } = builder.material as { selfShadowNode?: FloatNode };
      if (selfShadowNode) lit.mulAssign(selfShadowNode);
      return lit;
    })() as unknown as THREE.Node;
  }

  /** Harter Schatten an einem beliebigen Punkt, für Lichtstrahlen im Dunst. Ohne die nahe Stufe. */
  openAt(position: THREE.Node<'vec3'>): FloatNode {
    return Fn((builder: THREE.NodeBuilder) => {
      const reversed = (builder.renderer as unknown as { reversedDepthBuffer: boolean }).reversedDepthBuffer;
      const open = float(1).toVar();
      const done = float(0).toVar();
      for (const { light, size, probe, range } of this.cascades.slice(1)) {
        const matrix = lightShadowMatrix(light as unknown as THREE.Light) as unknown as THREE.Node<'mat4'>;
        const at = matrix.mul(vec4(position, 1)).xyz.toVar();
        const inside = at.xy.sub(0.5).abs();
        If(done.lessThan(0.5).and(max(inside.x, inside.y).lessThan(0.49)), () => {
          const stored = probe.load(ivec2(vec2(at.x, at.y.oneMinus()).mul(size.mapSize).floor())).r;
          const towardSun = reversed ? stored.sub(at.z) : at.z.sub(stored);
          open.assign(towardSun.mul(range).greaterThan(0.2).select(float(0), float(1)));
          done.assign(1);
        });
      }
      return open;
    })() as unknown as FloatNode;
  }

  private noise(offset: number): FloatNode {
    return fract(interleavedGradientNoise(screenCoordinate.xy.add(this.frame.mul(5.588238)).add(offset)));
  }

  private filter(cascade: Cascade, inputs: never): FloatNode {
    const { depthTexture, shadowCoord } = inputs as { depthTexture: THREE.DepthTexture; shadowCoord: THREE.Node<'vec3'> };
    const { size, texel } = cascade;
    // Hinter dem Ende der Karte gilt ihr Rand, sonst läge dort alles im Schatten.
    const at = vec3(shadowCoord.xy, shadowCoord.z.clamp(0, 1));
    if (cascade !== this.mover) return this.soften(cascade, depthTexture, at, float(texel), float(2 * size.radius));
    return Fn(() => {
      const { right, up, sun } = this.axes;
      const list = sharedList(this.cars, 'vec4');
      const tiles = quietList(CAR_TILES.map(([column, row]) => new THREE.Vector2(column, row).multiplyScalar(TILE)), 'vec2');
      const matrix = lightShadowMatrix(cascade.light as unknown as THREE.Light) as unknown as THREE.Node<'mat4'>;
      const grain = texel / CAR.shrink;
      const own = shadowCoord.xy.sub(0.5).abs();
      const lit = float(1).toVar();
      // Ein Durchlauf für die Katze, danach einer je Auto. Zwei Filter hintereinander machten jeden Shader länger.
      Loop(this.carCount.add(1), ({ i }: { i: THREE.Node<'int'> }) => {
        const seat = vec3(at).toVar();
        const near = this.hasMover.greaterThan(0.5).and(own.x.max(own.y).lessThan(OWN_TILE)).toVar();
        const isCar = i.greaterThan(0).toVar();
        If(isCar, () => {
          const car = list.element(i.sub(1)) as unknown as THREE.Node<'vec4'>;
          const way = positionWorld.add(normalWorldGeometry.mul(SHADOW.normalBias * grain)).sub(car.xyz).toVar();
          const across = vec2(way.dot(shared(right)), way.dot(shared(up))).toVar();
          const toward = way.dot(shared(sun)).toVar();
          near.assign(across.x.abs().max(across.y.abs()).lessThan(CAR.reach).and(toward.lessThan(CAR.reach)));
          const spot = across.mul(CAR.shrink).add(tiles.element(i.sub(1)) as unknown as Vec2Node);
          const place = this.moverAt.add(shared(right).mul(spot.x)).add(shared(up).mul(spot.y)).add(shared(sun).mul(toward));
          const coord = matrix.mul(vec4(place as unknown as THREE.Node<'vec3'>, 1)).xyz;
          seat.assign(vec3(coord.x, coord.y.oneMinus(), coord.z.clamp(0, 1)));
        });
        If(near.and(lit.greaterThan(0)), () => {
          const scale = isCar.select(float(1 / CAR.shrink), float(1)).toVar();
          lit.assign(lit.min(this.soften(cascade, depthTexture, seat, scale.mul(texel), scale.mul(2 * size.radius))));
        });
      });
      return lit;
    })() as unknown as FloatNode;
  }

  /** Weicher Schatten an der Stelle `spot` der Karte. `texel` und `width` sind Bildpunkt und Breite der Karte in Metern der Welt. */
  private soften({ size, range }: Cascade, depthTexture: THREE.DepthTexture, spot: THREE.Node<'vec3'>, texel: FloatNode, width: FloatNode): FloatNode {
    const { right, up, sun } = this.axes;

    return Fn((builder: THREE.NodeBuilder) => {
      const reversed = (builder.renderer as unknown as { reversedDepthBuffer: boolean }).reversedDepthBuffer;
      const at = spot.toVar();
      const n = normalWorldGeometry;
      // Neigung der Fläche gegen die Sonne: ohne sie beschatten sich schräge Flächen im weiten Filter selbst.
      const facing = n.dot(shared(sun)).max(0.12);
      const slope = vec2(n.dot(shared(right)), n.dot(shared(up))).div(facing).clamp(-6, 6).toVar();

      /** Meter, um die an dieser Stelle etwas näher an der Sonne liegt als die Fläche */
      const above = (offset: Vec2Node): FloatNode => {
        const uv = at.xy.add(vec2(offset.x, offset.y.negate()).div(width));
        const cell = ivec2(uv.mul(size.mapSize).floor().clamp(0, size.mapSize - 1));
        const stored = texture(depthTexture).load(cell).r;
        const towardSun = reversed ? stored.sub(at.z) : at.z.sub(stored);
        return towardSun.mul(range).add(slope.dot(offset));
      };

      if (this.hard) return above(vec2(0) as Vec2Node).greaterThan(texel.mul(SHADOW.depthBias)).select(float(0), float(1));

      const angle = this.noise(0).mul(Math.PI * 2).toVar();
      const bias = texel.mul(SHADOW.depthBias).toVar();
      const nearest = texel.mul(SHADOW.depthBias + 0.35).toVar();
      const spread = sunlight.angularRadius.mul(SHADOW.softness);
      const search = texel.mul(1.5).max(SHADOW.maxPenumbra).toVar();

      const share = (2 * size.radius) / size.mapSize > SHADOW.coarse.texel ? SHADOW.coarse.share : 1;
      const searches = Math.round(SHADOW.blockerSamples * quality.shadows.samples * share);
      const filters = Math.round(SHADOW.filterSamples * quality.shadows.samples * share);

      const distance = float(0).toVar();
      const blockers = float(0).toVar();
      const look = (i: IntNode): void => {
        // Zur Mitte hin dichter, sonst fallen schmale Schatten wie Schwanz und Beine durchs Raster.
        const spot = vogelDiskSample(i, searches, angle).toVar();
        const gap = above(spot.mul(spot.length()).mul(search)).toVar();
        // Nur Verdecker, die so weit weg sind, dass sie bis hierher einen Halbschatten werfen können
        const blocks = gap.greaterThan(nearest).select(float(1), float(0)).toVar();
        distance.addAssign(gap.mul(blocks));
        blockers.addAssign(blocks);
      };
      // Immer als Schleife: Ausgeschrieben machten die Proben vier Fünftel jedes Shaders aus, und Windows übersetzte daran minutenlang.
      // Späher sind die Mitte und die äußersten Proben, die rundum liegen. Sind sie sich einig, liegt der Punkt ganz in Sonne oder Schatten.
      Loop(SHADOW.scout, ({ i }: { i: IntNode }) => look(i.equal(0).select(int(0), int(searches).sub(i))));
      const all = float(SHADOW.scout).toVar();
      If(blockers.greaterThan(0.5).and(blockers.lessThan(SHADOW.scout - 0.5)), () => {
        Loop({ start: int(1), end: int(searches - SHADOW.scout + 1), type: 'int', condition: '<' }, ({ i }: { i: IntNode }) => look(i));
        all.assign(searches);
      });

      const lit = float(1).toVar();
      // Sind sich alle Proben der Suche einig, steht das Ergebnis fest. Feiner geprüft wird nur im Halbschatten.
      If(blockers.greaterThan(all.sub(0.5)), () => {
        lit.assign(0);
      }).ElseIf(blockers.greaterThan(0.5), () => {
        const radius = distance.div(blockers).mul(spread).clamp(texel.mul(1.1), search).toVar();
        const shaded = float(0).toVar();
        Loop(filters, ({ i }: { i: IntNode }) => {
          const gap = above(vogelDiskSample(i, filters, angle).mul(radius).toVar());
          shaded.addAssign(gap.greaterThan(bias).select(float(1), float(0)));
        });
        lit.assign(shaded.div(filters).oneMinus());
      });
      return lit;
    })() as unknown as FloatNode;
  }

  dispose(): void {
    for (const { node, light } of [...this.cascades, this.mover]) {
      node.dispose();
      light.shadow.dispose();
    }
    super.dispose();
  }
}

