import * as THREE from 'three/webgpu';
import {
  Fn, If, float, fract, interleavedGradientNoise, ivec2, lightShadowMatrix, max, normalWorld, normalWorldGeometry,
  positionWorld, screenCoordinate, texture, uniform, vec2, vec4, vogelDiskSample,
} from 'three/tsl';
import type { ShadowView } from '../core/app.ts';
import type { Ground } from '../world/terrain.ts';

type FloatNode = THREE.Node<'float'>;
type Vec2Node = THREE.Node<'vec2'>;

export interface CascadeSize {
  /** Halbe Kantenlänge des abgedeckten Quadrats in Metern */
  radius: number;
  mapSize: number;
  /** Mitte so weit vor der Kamera */
  ahead: number;
  /** Neu gezeichnet nach so viel Weg (m) oder so vielen Bildern */
  refresh: { distance: number; frames: number };
}

/** Erste Ebene für Netze, die nur in einer Karte stehen, siehe ShadowView */
const FIRST_LAYER = 10;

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
  blockerSamples: 14,
  filterSamples: 16,
};

/** Für Standbilder: Bei ruhender Kamera reicht es, die nahen Schatten selten neu zu zeichnen. */
const STILL = { distance: 0.01, frames: 12 };
/** Karten, die höchstens so viele Bilder alt werden, gelten als laufend gezeichnet, siehe ShadowView. */
const LIVE_FRAMES = 2;
/** Ab dieser Neigung von der Sonne weg (Kosinus) bekommt eine Fläche auch mit ihrem Relief kein Sonnenlicht. */
const TURNED_AWAY = -0.02;

const _center = new THREE.Vector3();

/** Leichter Lichtstellvertreter: ShadowNode braucht nur Lage, Ziel und Schatten. */
class CascadeLight extends THREE.Object3D {
  readonly target = new THREE.Object3D();
  castShadow = true;
  shadow!: THREE.DirectionalLightShadow;
}

/** Zeichnet eine Schattenkarte mit rohen Tiefen; gefiltert wird in SunShadowNode. */
class CascadeMapNode extends THREE.ShadowNode {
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
      material.shadowSide ??= THREE.DoubleSide;
      draw(object, scene, camera, geometry, material, ...rest);
    };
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
  /** So tief unter und über der Mitte schneidet der ebene Boden den Ausschnitt noch */
  private readonly depth: number;

  constructor(size: CascadeSize, layer: number, sun: THREE.Vector3, filter: (cascade: Cascade, inputs: never) => FloatNode) {
    this.size = size;
    this.depth = size.radius * (Math.hypot(sun.x, sun.z) / sun.y) + 5;
    const camera = new THREE.OrthographicCamera(-size.radius, size.radius, size.radius, -size.radius, 0, this.range);
    const light = new THREE.DirectionalLight();
    const shadow = light.shadow;
    camera.layers.enable(layer);
    shadow.camera = camera;
    shadow.mapSize.setScalar(size.mapSize);
    shadow.normalBias = SHADOW.normalBias * this.texel;
    shadow.autoUpdate = false;
    (shadow as unknown as { filterNode: unknown }).filterNode = (inputs: never) => filter(this, inputs);
    this.light.shadow = shadow;
    this.node = new CascadeMapNode(this.light as unknown as THREE.Light, shadow);
  }

  get texel(): number {
    return (2 * this.size.radius) / this.size.mapSize;
  }

  /** Tiefe, die die Schattenkamera abdeckt, in Metern */
  get range(): number {
    return SHADOW.casterReach + 2 * this.depth;
  }

  /** Verschiebt den Ausschnitt in ganzen Texeln, damit Schattenkanten beim Laufen nicht flimmern. */
  place(camera: THREE.Camera, axes: SunAxes, ground: Ground, force: boolean, still: boolean, busy: boolean): boolean {
    camera.getWorldDirection(_center);
    _center.y = 0;
    if (_center.lengthSq() > 1e-6) _center.normalize();
    _center.multiplyScalar(this.size.ahead).add(camera.position);
    // Die Schattenempfänger liegen am Boden, auch wenn die Kamera hoch darüber steht.
    _center.y = ground.heightAt(_center.x, _center.z);
    const map = (this.node as unknown as { shadowMap: { depthTexture: THREE.DepthTexture } | null }).shadowMap;
    if (map) this.probe.value = map.depthTexture;
    const { distance, frames } = still && this.live ? STILL : this.size.refresh;
    this.age++;
    if (!force && this.age < frames && _center.distanceTo(this.drawnAt) < distance) return false;
    // Seltene Karten warten auf ein Bild, in dem keine andere fällig ist. So bleibt jedes Bild gleich schnell.
    if (!force && busy && !this.live && this.drawnAt.x !== Infinity) return false;
    this.age = 0;
    this.drawnAt.copy(_center);

    const snap = (value: number) => Math.round(value / this.texel) * this.texel;
    const [r, u, s] = [snap(_center.dot(axes.right)), snap(_center.dot(axes.up)), _center.dot(axes.sun)];
    const { light } = this;
    light.position
      .set(0, 0, 0)
      .addScaledVector(axes.right, r)
      .addScaledVector(axes.up, u)
      .addScaledVector(axes.sun, s + this.range - this.depth);
    light.target.position.copy(light.position).sub(axes.sun);
    light.updateMatrixWorld(true);
    light.target.updateMatrixWorld(true);
    light.shadow.needsUpdate = true;
    return true;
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
 * Sonnenschatten in drei Stufen um die Kamera. Der Halbschatten wächst mit dem Abstand zum
 * verdeckenden Gegenstand. Das Rauschen der wenigen Proben glättet die zeitliche Kantenglättung.
 */
export class SunShadowNode extends THREE.ShadowBaseNode {
  readonly views: readonly ShadowView[];
  private readonly cascades: Cascade[];
  private readonly axes: SunAxes;
  private readonly frame = uniform(0);
  private readonly angularRadius: number;
  private forced = true;

  constructor(light: THREE.DirectionalLight, sun: THREE.Vector3, sizes: readonly CascadeSize[], angularRadius: number) {
    super(light);
    this.angularRadius = angularRadius;
    const right = new THREE.Vector3(0, 1, 0).cross(sun).normalize();
    this.axes = { right, up: sun.clone().cross(right).normalize(), sun: sun.clone() };
    this.cascades = sizes.map((size, i) => new Cascade(size, FIRST_LAYER + i, sun, (cascade, inputs) => this.filter(cascade, inputs)));
    this.views = this.cascades.map(({ size, texel, light, live }, i) => ({
      ...this.axes,
      layer: FIRST_LAYER + i,
      radius: size.radius,
      texel,
      position: light.position,
      live,
      get due() {
        return light.shadow.needsUpdate;
      },
    }));
  }

  /** Vor jedem Bild aufrufen, nachdem die Kamera steht. */
  place(camera: THREE.Camera, ground: Ground, still = false): void {
    this.frame.value = (this.frame.value + 1) % 64;
    let busy = false;
    for (const cascade of this.cascades) {
      const drawn = cascade.place(camera, this.axes, ground, this.forced, still, busy);
      // Die nächste Karte entsteht in jedem Bild, sie zählt hier nicht.
      busy ||= drawn && cascade !== this.cascades[0];
    }
    this.forced = false;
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
        If(normalWorld.dot(uniform(this.axes.sun)).lessThan(TURNED_AWAY), () => {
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
    const { size, texel, range } = cascade;
    const { right, up, sun } = this.axes;
    const width = 2 * size.radius;

    return Fn((builder: THREE.NodeBuilder) => {
      const reversed = (builder.renderer as unknown as { reversedDepthBuffer: boolean }).reversedDepthBuffer;
      const at = shadowCoord.toVar();
      const n = normalWorldGeometry;
      // Neigung der Fläche gegen die Sonne: ohne sie beschatten sich schräge Flächen im weiten Filter selbst.
      const facing = n.dot(uniform(sun)).max(0.12);
      const slope = vec2(n.dot(uniform(right)), n.dot(uniform(up))).div(facing).clamp(-6, 6).toVar();

      /** Meter, um die an dieser Stelle etwas näher an der Sonne liegt als die Fläche */
      const above = (offset: Vec2Node): FloatNode => {
        const uv = at.xy.add(vec2(offset.x, offset.y.negate()).div(width));
        const cell = ivec2(uv.mul(size.mapSize).floor().clamp(0, size.mapSize - 1));
        const stored = texture(depthTexture).load(cell).r;
        const towardSun = reversed ? stored.sub(at.z) : at.z.sub(stored);
        return towardSun.mul(range).add(slope.dot(offset));
      };

      const angle = this.noise(0).mul(Math.PI * 2).toVar();
      const bias = SHADOW.depthBias * texel;
      const spread = this.angularRadius * SHADOW.softness;
      const search = Math.max(SHADOW.maxPenumbra, 1.5 * texel);

      const distance = float(0).toVar();
      const blockers = float(0).toVar();
      for (let i = 0; i < SHADOW.blockerSamples; i++) {
        // Zur Mitte hin dichter, sonst fallen schmale Schatten wie Schwanz und Beine durchs Raster.
        const spot = vogelDiskSample(i, SHADOW.blockerSamples, angle);
        const gap = above(spot.mul(spot.length()).mul(search)).toVar();
        // Nur Verdecker, die so weit weg sind, dass sie bis hierher einen Halbschatten werfen können
        const blocks = gap.greaterThan(bias + 0.35 * texel).select(float(1), float(0)).toVar();
        distance.addAssign(gap.mul(blocks));
        blockers.addAssign(blocks);
      }

      const lit = float(1).toVar();
      // Sind sich alle Proben der Suche einig, steht das Ergebnis fest. Feiner geprüft wird nur im Halbschatten.
      If(blockers.greaterThan(SHADOW.blockerSamples - 0.5), () => {
        lit.assign(0);
      }).ElseIf(blockers.greaterThan(0.5), () => {
        const radius = distance.div(blockers).mul(spread).clamp(1.1 * texel, search).toVar();
        const shaded = float(0).toVar();
        for (let i = 0; i < SHADOW.filterSamples; i++) {
          const gap = above(vogelDiskSample(i, SHADOW.filterSamples, angle).mul(radius));
          shaded.addAssign(gap.greaterThan(bias).select(float(1), float(0)));
        }
        lit.assign(shaded.div(SHADOW.filterSamples).oneMinus());
      });
      return lit;
    })() as unknown as FloatNode;
  }

  dispose(): void {
    for (const { node, light } of this.cascades) {
      node.dispose();
      light.shadow.dispose();
    }
    super.dispose();
  }
}

