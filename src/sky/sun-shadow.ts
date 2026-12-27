import * as THREE from 'three/webgpu';
import {
  Fn, If, float, fract, interleavedGradientNoise, ivec2, lightShadowMatrix, max, normalWorld, normalWorldGeometry,
  positionWorld, screenCoordinate, texture, uniform, vec2, vec3, vec4, vogelDiskSample,
} from 'three/tsl';
import { MOVING, type ShadowView } from '../core/app.ts';
import type { Ground } from '../world/terrain.ts';
import { quality } from '../core/quality.ts';
import { sunlight } from './sunlight.ts';

type FloatNode = THREE.Node<'float'>;
type Vec2Node = THREE.Node<'vec2'>;

export interface CascadeSize {
  /** Halbe Kantenlänge des abgedeckten Quadrats in Metern */
  radius: number;
  mapSize: number;
  /** Mitte so weit vor der Kamera */
  ahead: number;
  /** So tief (m) unter der Mitte liegt noch Boden. Ohne Angabe reicht es für ebenen Boden. */
  depth?: number;
  /** Neu gezeichnet nach so viel Weg (m) oder so vielen Bildern */
  refresh: { distance: number; frames: number };
}

/** Erste Ebene für Netze, die nur in einer Karte stehen, siehe ShadowView */
const FIRST_LAYER = 10;
/** Ebene für Netze, die in allen Karten stehen, aber nicht im Bild. */
export const SHADOW_ONLY = 9;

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
 * Karte nur für `App.mover`. Sie reicht bis zur Schwanzspitze im Sprung und so weit hinab, dass der
 * Schatten auch vom Dach bis auf den Boden fällt.
 */
const MOVER: CascadeSize = { radius: 0.9, mapSize: 512, ahead: 0, depth: 60, refresh: { distance: 0, frames: 1 } };
/** Ab dieser Neigung von der Sonne weg (Kosinus) bekommt eine Fläche auch mit ihrem Relief kein Sonnenlicht. */
const TURNED_AWAY = -0.02;

/** So weit (Grad) wandert die Sonne, bis die Karten nachziehen. Bei jedem Bild wanderte ihr Raster mit, und die Kanten flimmerten. */
const TURN = 0.1;

const _center = new THREE.Vector3();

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
      if (object.layers.isEnabled(MOVING) !== this.moving) return;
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
  /** Die Sonne ist gewandert, seit die Karte entstand */
  private turned = false;
  /** So tief unter und über der Mitte schneidet der ebene Boden den Ausschnitt noch */
  private depth = 0;
  /** Tiefe, die die Schattenkamera abdeckt, in Metern */
  readonly range = uniform(1);

  constructor(size: CascadeSize, layer: number, filter: (cascade: Cascade, inputs: never) => FloatNode) {
    this.size = size;
    const camera = new THREE.OrthographicCamera(-size.radius, size.radius, size.radius, -size.radius, 0, 1);
    const light = new THREE.DirectionalLight();
    const shadow = light.shadow;
    if (layer === MOVING) camera.layers.set(MOVING);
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

  get texel(): number {
    return (2 * this.size.radius) / this.size.mapSize;
  }

  /** Die Karte zieht beim nächsten freien Bild nach. */
  turn(): void {
    this.turned = true;
  }

  /** Setzt den Ausschnitt vor die Kamera, wenn die Karte fällig ist. Sagt, ob sie in diesem Bild neu entsteht. */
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
    if (!force && !this.turned && this.age < frames && _center.distanceTo(this.drawnAt) < distance) return false;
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
  private readonly hasMover = uniform(0);
  /** Sonnenstand der Karten; er folgt `sunlight.direction` in kleinen Schritten. */
  private readonly axes: SunAxes = { right: new THREE.Vector3(), up: new THREE.Vector3(), sun: new THREE.Vector3() };
  private readonly frame = uniform(0);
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

  /** Vor jedem Bild aufrufen, nachdem die Kamera steht. */
  place(camera: THREE.Camera, ground: Ground, mover: THREE.Object3D | null, still = false): void {
    this.frame.value = (this.frame.value + 1) % 64;
    if (this.axes.sun.angleTo(sunlight.direction.value) > THREE.MathUtils.degToRad(TURN)) {
      this.aim();
      for (const cascade of this.cascades) cascade.turn();
    }
    let busy = false;
    // Je Bild höchstens eine Karte: Die nahe geht vor, dann die ferne, die mittlere nimmt das nächste freie Bild.
    const [near, middle, far] = this.cascades as [Cascade, Cascade, Cascade];
    for (const cascade of [near, far, middle]) busy = cascade.place(camera, this.axes, ground, this.forced, still, busy) || busy;
    this.hasMover.value = mover ? 1 : 0;
    if (mover) this.mover.center(mover.getWorldPosition(_center), this.axes);
    this.forced = false;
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
      const own = lightShadowMatrix(this.mover.light as unknown as THREE.Light) as unknown as THREE.Node<'mat4'>;
      const near = own.mul(vec4(positionWorld, 1)).xy.sub(0.5).abs();
      If(this.hasMover.greaterThan(0.5).and(lit.greaterThan(0)).and(near.x.max(near.y).lessThan(0.49)), () => {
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
    const { size, texel, range } = cascade;
    const { right, up, sun } = this.axes;
    const width = 2 * size.radius;

    return Fn((builder: THREE.NodeBuilder) => {
      const reversed = (builder.renderer as unknown as { reversedDepthBuffer: boolean }).reversedDepthBuffer;
      // Hinter dem Ende der Karte gilt ihr Rand, sonst läge dort alles im Schatten.
      const at = vec3(shadowCoord.xy, shadowCoord.z.clamp(0, 1)).toVar();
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

      if (this.hard) return above(vec2(0) as Vec2Node).greaterThan(SHADOW.depthBias * texel).select(float(0), float(1));

      const angle = this.noise(0).mul(Math.PI * 2).toVar();
      const bias = SHADOW.depthBias * texel;
      const spread = sunlight.angularRadius.mul(SHADOW.softness);
      const search = Math.max(SHADOW.maxPenumbra, 1.5 * texel);

      const share = texel > SHADOW.coarse.texel ? SHADOW.coarse.share : 1;
      const searches = Math.round(SHADOW.blockerSamples * quality.shadows.samples * share);
      const filters = Math.round(SHADOW.filterSamples * quality.shadows.samples * share);

      const distance = float(0).toVar();
      const blockers = float(0).toVar();
      const look = (i: number): void => {
        // Zur Mitte hin dichter, sonst fallen schmale Schatten wie Schwanz und Beine durchs Raster.
        const spot = vogelDiskSample(i, searches, angle);
        const gap = above(spot.mul(spot.length()).mul(search)).toVar();
        // Nur Verdecker, die so weit weg sind, dass sie bis hierher einen Halbschatten werfen können
        const blocks = gap.greaterThan(bias + 0.35 * texel).select(float(1), float(0)).toVar();
        distance.addAssign(gap.mul(blocks));
        blockers.addAssign(blocks);
      };
      // Späher sind die Mitte und die äußersten Proben, die rundum liegen. Sind sie sich einig, liegt der Punkt ganz in Sonne oder Schatten.
      const scouts = [0, ...Array.from({ length: SHADOW.scout - 1 }, (_, i) => searches - 1 - i)];
      for (const i of scouts) look(i);
      const all = float(SHADOW.scout).toVar();
      If(blockers.greaterThan(0.5).and(blockers.lessThan(SHADOW.scout - 0.5)), () => {
        for (let i = 0; i < searches; i++) if (!scouts.includes(i)) look(i);
        all.assign(searches);
      });

      const lit = float(1).toVar();
      // Sind sich alle Proben der Suche einig, steht das Ergebnis fest. Feiner geprüft wird nur im Halbschatten.
      If(blockers.greaterThan(all.sub(0.5)), () => {
        lit.assign(0);
      }).ElseIf(blockers.greaterThan(0.5), () => {
        const radius = distance.div(blockers).mul(spread).clamp(1.1 * texel, search).toVar();
        const shaded = float(0).toVar();
        for (let i = 0; i < filters; i++) {
          const gap = above(vogelDiskSample(i, filters, angle).mul(radius));
          shaded.addAssign(gap.greaterThan(bias).select(float(1), float(0)));
        }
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

