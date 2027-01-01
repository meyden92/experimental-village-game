import * as THREE from 'three/webgpu';
import { Fn, If, Loop, float, fract, interleavedGradientNoise, ivec2, perspectiveDepthToViewZ, screenCoordinate, texture, vec2, vec4, vogelDiskSample } from 'three/tsl';
import { shared } from '../core/shared.ts';
import { MOVING, type ShadowView } from '../core/app.ts';
import { SHADOW_ONLY, withBothSides } from '../sky/sun-shadow.ts';
import type { Lamp } from './lamp-grid.ts';
import { SHADE } from './lamp-format.ts';
import { LEVEL } from './level.ts';

/**
 * Echte Schatten im Licht der nächsten Laternen. Jede Karte blickt vom Leuchtkopf senkrecht nach unten; so liegen ihre
 * Bildpunkte auf der Straße gleich dicht. Alle Karten liegen als Kacheln in einem einzigen Bild, und ein Streifen
 * darunter nennt die Häuser um alle Laternen. Materialien dürfen nur 16 Texturen lesen, hier genügt ihnen eine.
 */

/** Ebene für Netze, die nur in diesen Karten stehen */
const LAYER = 16;
const NEAR = 0.45;
const FAR = 24;
/** Halber Blickwinkel als Tangens: So oft passt die Höhe der Lampe in die halbe Breite. */
const WIDE = 2.9;
/** Umkreis um die Kamera, aus dem Bäume und Ausstattung Schatten werfen */
const REACH = 48;
const FILTER = { /** halbe Größe des Leuchtkopfs in m */ lamp: 0.13, /** engster und weitester Rand in Bildpunkten der Karte */ least: 1, most: 14, bias: 0.035 };

type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

/** Zeichnet Tiefen wie die Sonnenkarten, aber mit einer eigenen Kamera und außerhalb des Hauptbildes. */
class LampMapNode extends THREE.ShadowNode {
  readonly target: THREE.RenderTarget;
  readonly eye = new THREE.PerspectiveCamera(2 * THREE.MathUtils.radToDeg(Math.atan(WIDE)), 1, NEAR, FAR);

  constructor(size: number) {
    const light = new THREE.PointLight();
    super(light, light.shadow);
    this.target = new THREE.RenderTarget(size, size, { count: 0 });
    this.target.depthTexture = new THREE.DepthTexture(size, size);
    this.target.depthTexture.name = 'Laternenschatten';
    (this as unknown as { shadowMap: THREE.RenderTarget }).shadowMap = this.target;
    const { layers } = this.eye;
    layers.enable(LAYER);
    layers.enable(SHADOW_ONLY);
    layers.enable(MOVING);
    // Sonst übernähme three.js die Ebenen der Hauptkamera.
    light.shadow.camera.layers.mask = layers.mask;
    this.eye.up.set(0, 0, -1);
  }

  renderShadow({ renderer, scene }: { renderer: THREE.WebGPURenderer; scene: THREE.Scene }): void {
    renderer.render(scene, this.eye);
  }

  override getShadowRenderObjectFunction(...args: Parameters<THREE.ShadowNode['getShadowRenderObjectFunction']>): ReturnType<THREE.ShadowNode['getShadowRenderObjectFunction']> {
    const draw = super.getShadowRenderObjectFunction(...args);
    return (object, scene, camera, geometry, material, ...rest) => {
      withBothSides(material, () => draw(object, scene, camera, geometry, material, ...rest));
    };
  }

  draw(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, at: readonly [number, number, number]): void {
    this.eye.position.set(...at);
    this.eye.lookAt(at[0], at[1] - 1, at[2]);
    this.eye.updateMatrixWorld(true);
    (this as unknown as { updateShadow(frame: unknown): void }).updateShadow({ renderer, scene, camera });
  }
}

export class LampShadows {
  readonly view: ShadowView & { due: boolean };
  /** So viele Laternen haben eine Karte. */
  readonly count = LEVEL.maps;
  private readonly size = LEVEL.mapSize;
  private readonly atlas: THREE.RenderTarget;
  private readonly node: LampMapNode;
  private readonly tile = shared(new THREE.Vector2());
  private readonly copy: THREE.QuadMesh;
  private readonly walls: THREE.QuadMesh;
  private readonly houses: THREE.DataTexture;
  private readonly columns: number;
  private readonly strip: number;
  /** Laterne je Kachel und die Kacheln, deren Karte noch nicht stimmt */
  private readonly held: (Lamp | null)[];
  private readonly stale = new Set<number>();
  private readonly frame = shared(0);
  private turn = 0;
  private wallsDrawn = false;
  private warming = false;

  /** `houses`: Zeile je Laterne, Spalte je Richtung, siehe SHADE */
  constructor(houses: THREE.DataTexture) {
    this.houses = houses;
    this.columns = Math.ceil(Math.sqrt(this.count));
    this.strip = Math.ceil(this.count / this.columns) * this.size;
    const wide = Math.max(this.columns * this.size, houses.image.height);
    this.atlas = new THREE.RenderTarget(wide, this.strip + SHADE.bins, {
      type: THREE.FloatType, format: THREE.RedFormat, colorSpace: THREE.NoColorSpace,
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false,
    });
    this.atlas.texture.name = 'Laternenschatten';
    this.held = Array.from({ length: this.count }, () => null);
    this.node = new LampMapNode(this.size);
    const position = new THREE.Vector3();
    this.view = {
      layer: LAYER, radius: REACH, texel: 0.03, position, due: false,
      right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 0, -1), sun: new THREE.Vector3(0, 1, 0),
    };

    const cell = screenCoordinate.xy.floor();
    const copy = new THREE.NodeMaterial();
    copy.name = 'Laternenschatten';
    const depth = texture(this.node.target.depthTexture!).load(ivec2(cell.sub(this.tile))).r;
    // Meter unter der Lampe
    copy.fragmentNode = vec4(perspectiveDepthToViewZ(depth, float(NEAR), float(FAR)).negate(), 0, 0, 1);
    const walls = new THREE.NodeMaterial();
    walls.name = 'Häuser um Laternen';
    const at = ivec2(cell.sub(vec2(0, this.strip)).yx);
    const wall = texture(houses).load(at).rg.mul(255).round();
    walls.fragmentNode = vec4(wall.x.add(wall.y.mul(256)), 0, 0, 1);
    for (const material of [copy, walls]) material.depthTest = material.depthWrite = false;
    this.copy = new THREE.QuadMesh(copy);
    this.walls = new THREE.QuadMesh(walls);
  }

  /** Teilt den nächsten Laternen Kacheln zu. Wer schon eine hat, behält sie. Nennt je Laterne ihre Kachel oder −1. */
  assign(near: readonly Lamp[]): number[] {
    const wanted = near.slice(0, this.count);
    this.held.forEach((lamp, i) => {
      if (lamp && !wanted.includes(lamp)) this.held[i] = null;
    });
    for (const lamp of wanted) {
      if (this.held.includes(lamp)) continue;
      const free = this.held.indexOf(null);
      this.held[free] = lamp;
      this.stale.add(free);
    }
    return near.map((lamp) => this.held.indexOf(lamp));
  }

  /** Zeichnet beim Laden einmal, auch am Tag. */
  warmUp(): void {
    this.warming = true;
  }

  /** Vor der Auswahl der Dinge für die Karten: Welche Karten entstehen in diesem Bild? */
  plan(camera: THREE.Camera, on: boolean): void {
    this.frame.value = (this.frame.value + 1) % 64;
    this.turn++;
    this.view.due = (on || this.warming) && (this.stale.size > 0 || this.turn % LEVEL.mapEvery === 0) && this.held.some(Boolean);
    this.view.position.copy(camera.position);
    this.warming = false;
  }

  draw(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    if (!this.view.due) return;
    const before = renderer.getRenderTarget();
    const { autoClear } = renderer;
    const { x, y, z } = camera.position;
    // Die nächste Laterne geht vor, an ihr läuft die Katze. Die übrigen reihum, neue sofort.
    const byDistance = this.held.flatMap((lamp, i) => (lamp ? [{ i, d: Math.hypot(lamp.position[0] - x, lamp.position[1] - y, lamp.position[2] - z) }] : [])).sort((a, b) => a.d - b.d).map(({ i }) => i);
    const rest = byDistance.slice(LEVEL.mapsLive);
    const now = new Set([...byDistance.slice(0, LEVEL.mapsLive), ...this.stale, ...(rest.length ? [rest[this.turn % rest.length]!] : [])]);
    this.stale.clear();
    for (const i of now) {
      const lamp = this.held[i];
      if (!lamp) continue;
      renderer.autoClear = true;
      this.node.draw(renderer, scene, camera, lamp.position);
      this.tile.value.set((i % this.columns) * this.size, Math.floor(i / this.columns) * this.size);
      this.paint(renderer, this.copy, this.tile.value.x, this.tile.value.y, this.size, this.size);
    }
    if (!this.wallsDrawn) {
      this.wallsDrawn = true;
      this.paint(renderer, this.walls, 0, this.strip, this.houses.image.height, SHADE.bins);
    }
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(before);
  }

  private paint(renderer: THREE.WebGPURenderer, quad: THREE.QuadMesh, x: number, y: number, width: number, height: number): void {
    this.atlas.viewport.set(x, y, width, height);
    this.atlas.scissor.set(x, y, width, height);
    this.atlas.scissorTest = true;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.atlas);
    quad.render(renderer);
  }

  /** Entfernung und Höhe der ersten Wand in einer Richtung, je 0 bis 255 */
  wall(bin: THREE.Node<'int'>, row: THREE.Node<'int'>): THREE.Node<'vec2'> {
    const packed = texture(this.atlas.texture).load(ivec2(row, bin.add(this.strip))).r;
    const high = packed.div(256).floor();
    return vec2(packed.sub(high.mul(256)), high);
  }

  /** So weit (m) rückt ein Punkt für die Karte von seiner Fläche ab: gut zwei ihrer Bildpunkte in Straßenhöhe */
  readonly clear = Math.max(0.05, (2.2 * 2 * WIDE * 6) / LEVEL.mapSize);

  /** 1, wo die Laterne den Punkt trifft. `way`: vom Leuchtkopf zum Punkt; `exact` für Flächen, sonst nur eine Probe. */
  open(way: V3, tile: THREE.Node<'int'>, exact: boolean): F {
    const { size, columns } = this;
    return Fn(() => {
      const lit = float(1).toVar();
      const depth = way.y.negate().toVar();
      const at = vec2(way.x, way.z).div(depth.max(0.01).mul(WIDE)).toVar();
      If(depth.greaterThan(NEAR).and(at.x.abs().max(at.y.abs()).lessThan(0.985)), () => {
        const corner = vec2(float(tile.mod(columns)), float(tile.div(columns))).mul(size).toVar();
        const centre = at.mul(0.5).add(0.5).mul(size).toVar();
        const above = (offset: THREE.Node<'vec2'>): F => {
          const cell = centre.add(offset).clamp(0.5, size - 0.5).floor().add(corner);
          return depth.sub(texture(this.atlas.texture).load(ivec2(cell)).r);
        };
        // Ein Bildpunkt ist in der Tiefe größer, und schräge Flächen brauchen mehr Abstand.
        const bias = depth.mul(FILTER.bias / 4).mul(at.length().add(1)).add(FILTER.bias).toVar();
        if (!exact) {
          lit.assign(above(vec2(0)).greaterThan(bias).select(float(0), float(1)));
          return;
        }
        const angle = fract(interleavedGradientNoise(screenCoordinate.xy.add(this.frame.mul(5.588238)).add(29))).mul(Math.PI * 2).toVar();
        const [sum, blockers] = [float(0).toVar(), float(0).toVar()];
        // Als Schleife wie beim Sonnenschatten, damit der Shader kurz bleibt
        Loop(LEVEL.mapTaps / 2, ({ i }: { i: THREE.Node<'int'> }) => {
          const gap = above(vogelDiskSample(i, LEVEL.mapTaps / 2, angle).mul(FILTER.most * 0.6)).toVar();
          const blocks = gap.greaterThan(bias).select(float(1), float(0)).toVar();
          sum.addAssign(gap.mul(blocks));
          blockers.addAssign(blocks);
        });
        If(blockers.greaterThan(0.5), () => {
          const gap = sum.div(blockers).toVar();
          // Rand: Lampengröße mal Abstand hinter dem Verdecker durch Abstand davor, in Bildpunkten dieser Tiefe
          const metres = gap.mul(FILTER.lamp).div(depth.sub(gap).max(0.3));
          const radius = metres.div(depth.mul((2 * WIDE) / size)).clamp(FILTER.least, FILTER.most).toVar();
          const shaded = float(0).toVar();
          Loop(LEVEL.mapTaps, ({ i }: { i: THREE.Node<'int'> }) => {
            shaded.addAssign(above(vogelDiskSample(i, LEVEL.mapTaps, angle).mul(radius)).greaterThan(bias).select(float(1), float(0)));
          });
          lit.assign(shaded.div(LEVEL.mapTaps).oneMinus());
        });
      });
      return lit;
    })() as unknown as F;
  }

  dispose(): void {
    this.atlas.dispose();
    this.node.target.dispose();
    this.node.dispose();
    (this.copy.material as THREE.Material).dispose();
    (this.walls.material as THREE.Material).dispose();
  }
}
