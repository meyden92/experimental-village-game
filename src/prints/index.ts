import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cos, float, mix, normalWorldGeometry, positionLocal, positionWorld, sin, smoothstep, texture, transformNormalToView, uv, varying, vec3 } from 'three/tsl';
import { shared } from '../core/shared.ts';
import { random as seeded } from '../audio/synth.ts';
import type { App, System } from '../core/app.ts';
import type { Cat } from '../cat/model/index.ts';
import type { CatMotion } from '../cat/motion.ts';
import { WALKABLE_NY } from '../cat/collision.ts';
import { groundTextures } from '../ground/textures.ts';
import { puddleAt, wetness } from '../sky/wetness.ts';
import { air } from '../weather/air.ts';
import { SNOW } from '../weather/surface.ts';
import type { Footing } from '../world/terrain.ts';
import { pawTexture, SPAN } from './shape.ts';
import { Tread, type Kind } from './tread.ts';

/** Älteste Abdrücke weichen den neuen. 1024 sind im Gehen gut 60 m Spur. Mehr passen in WebGPU nicht in einen Uniform-Puffer, und als Attribute wären es zu viele. */
const MOST = 1024;
/** Hinterpfoten sind kleiner. */
const HIND = 0.9;
/** Höhe über dem Boden, und so weit rückt der Abdruck zum Auge hin (m). Im Bild bleibt er dadurch am selben Fleck. */
const LIFT = 0.003;
const TOWARD = 0.01;
/** Sekunden bei vollem Schneefall, bis ein Abdruck zugeschneit ist, und bis ein nasser auf trockenem Boden weg ist */
const LASTS = { snow: 260, wet: 55 };
/** Ab hier (m) sind Abdrücke kleiner als ein Bildpunkt und blenden aus. */
const FAR = { from: 16, to: 30 };
const PIT = {
  /** Farbe am Grund: weniger Himmel, kaum bläulich, denn das Licht im Schatten ist es schon */
  color: [0.27, 0.28, 0.295] as const,
  /** Im Schnee spreizt die Pfote die Zehen, und der Rand gibt nach. */
  wide: 1.25,
  relief: 0.85,
};
const DAMP = { color: [0.018, 0.017, 0.016] as const, roughness: 0.34, alpha: 0.85 };
/** So weit über und unter der Pfote gehört eine Fläche noch zu ihr, und so hoch darüber zählt ein Dach (m) */
const FEEL = 0.05;
const ROOF = { from: 0.5, to: 14 };
/** Springt eine stehende Pfote weiter, stand sie vorher woanders (m). */
const MOVED = 0.04;

export interface Print {
  x: number;
  y: number;
  z: number;
  /** Wohin die Pfote zeigt */
  heading: number;
  front: boolean;
  kind: Kind;
  strength: number;
  size: number;
  normal?: THREE.Vector3;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Spuren der Katze: Abdrücke im Schnee und nasse Tapser auf hartem Boden, alle in einem Zeichenaufruf. */
export class PawPrints implements System {
  readonly tread = new Tread();
  private readonly app: App;
  private readonly cat: Cat;
  private readonly motion: CatMotion;
  private readonly noise: { data: ArrayLike<number>; width: number };
  private readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshStandardNodeMaterial>;
  /** Beginn, Stärke, Art (1 Schnee), Richtung */
  private readonly state = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly map = pawTexture();
  /** Vergangener Schneefall und vergangenes Trocknen, in Leben eines Abdrucks */
  private readonly snowed = shared(0);
  private readonly dried = shared(0);
  private readonly stood = Array.from({ length: 4 }, () => ({ on: false, at: new THREE.Vector3(), heading: 0 }));
  private next = 0;
  private readonly random = seeded(23);

  /** `motion` sagt, ob die Katze läuft, springt oder schwimmt. */
  static async create(app: App, cat: Cat, motion: CatMotion): Promise<PawPrints> {
    const { image } = (await groundTextures()).noise;
    return new PawPrints(app, cat, motion, image as unknown as { data: Uint8Array; width: number });
  }

  private constructor(app: App, cat: Cat, motion: CatMotion, noise: { data: ArrayLike<number>; width: number }) {
    this.app = app;
    this.cat = cat;
    this.motion = motion;
    this.noise = noise;
    const plane = new THREE.PlaneGeometry(SPAN, SPAN).rotateX(-Math.PI / 2).rotateY(Math.PI);
    plane.setAttribute('state', this.state);
    this.mesh = new THREE.InstancedMesh(plane, this.material(), MOST);
    this.mesh.name = 'Pfotenabdrücke';
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    app.scene.add(this.mesh);
  }

  update(dt: number): void {
    const { cat, motion, tread } = this;
    this.weather(dt);
    tread.dry(dt);
    if (motion.swimming) tread.soak();
    const walks = motion.mode === 'ground' && !motion.swimming;
    for (const foot of cat.animator.feet) {
      const before = this.stood[foot.index]!;
      at.copy(foot.position).multiplyScalar(cat.size);
      const stands = walks && foot.planted;
      // Der Abdruck erscheint erst, wenn die Pfote ihn freigibt. So liegt er nie auf ihr.
      if (before.on && (!stands || at.distanceTo(before.at) > MOVED)) this.leave(foot.index, foot.front, before.at, before.heading);
      before.on = stands;
      if (stands) {
        before.at.copy(at);
        before.heading = foot.heading;
      }
    }
  }

  /** Zeigt einen Abdruck. Für Bilder auch von Hand. */
  press({ x, y, z, heading, front, kind, strength, size, normal = UP }: Print): void {
    const i = this.next;
    this.next = (i + 1) % MOST;
    const { mesh, state } = this;
    const snow = kind === 'snow';
    turn.setFromUnitVectors(UP, normal).multiply(yaw.setFromAxisAngle(UP, heading));
    mesh.setMatrixAt(i, place.compose(spot.set(x, y, z).addScaledVector(normal, LIFT), turn, scale.setScalar(size * (front ? 1 : HIND) * (snow ? PIT.wide : 1))));
    state.setXYZW(i, snow ? this.snowed.value : this.dried.value, strength, snow ? 1 : 0, heading);
    mesh.count = Math.max(mesh.count, i + 1);
    mesh.visible = true;
    mesh.instanceMatrix.needsUpdate = true;
    state.needsUpdate = true;
  }

  dispose(): void {
    this.app.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
    this.map.dispose();
  }

  private weather(dt: number): void {
    this.snowed.value += (dt * air.snow.value) / LASTS.snow;
    // Ohne Schnee gibt es auch die alten Abdrücke nicht mehr, wenn neuer fällt.
    if (air.white.value < 0.2) this.snowed.value += dt;
    this.dried.value += dt / LASTS.wet;
  }

  private leave(paw: number, front: boolean, { x, y, z }: THREE.Vector3, heading: number): void {
    const { ground, colliders } = this.app;
    const solid = colliders.surfacesBelow(x, z, y + FEEL, y - FEEL).find((s) => s.normal.y >= WALKABLE_NY);
    const terrain = ground.heightAt(x, z);
    const onGround = !solid || solid.y < terrain;
    const top = onGround ? terrain : solid.y;
    // Über einer Kante hat die Pfote nichts berührt.
    if (Math.abs(top - y) > FEEL) return;
    if (onGround) {
      const e = 0.12;
      normal.set(ground.heightAt(x - e, z) - ground.heightAt(x + e, z), 2 * e, ground.heightAt(x, z - e) - ground.heightAt(x, z + e)).normalize();
    } else normal.copy(solid.normal);
    const wetWeather = air.white.value > 0 || wetness.value > 0.3;
    const open = !wetWeather || colliders.surfacesBelow(x, z, top + ROOF.to, top + ROOF.from).length === 0;
    const footing: Footing = (onGround ? ground.footingAt?.(x, z) : solid.footing) ?? 'grass';
    const mark = this.tread.step(paw, {
      footing, up: normal.y,
      water: onGround ? puddleAt(x, z, this.noise) : 0,
      snow: open ? air.white.value : 0,
      damp: open ? wetness.value : 0,
    });
    if (!mark) return;
    // Kein Abdruck gleicht genau dem anderen.
    const vary = (by: number) => (this.random() - 0.5) * 2 * by;
    this.press({ x, y: top, z, heading: heading + vary(0.09), front, size: this.cat.size * (1 + vary(0.07)), normal, kind: mark.kind, strength: mark.strength * (0.92 + vary(0.08)) });
  }

  private material(): THREE.MeshStandardNodeMaterial {
    const material = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, metalness: 0 });
    material.positionNode = positionLocal.add(cameraPosition.sub(positionLocal).normalize().mul(TOWARD));
    const state = varying(attribute('state', 'vec4') as N) as N;
    const [birth, strength, snow, heading] = [state.x, state.y, state.z, state.w];
    const paw = (texture(this.map, uv()) as N).toVar();
    // Zuschneien macht flacher, Trocknen frisst den nassen Rand nach innen.
    const left = mix(this.dried, this.snowed, snow).sub(birth).oneMinus().clamp(0, 1).toVar();
    const near = smoothstep(FAR.to, FAR.from, positionWorld.distance(cameraPosition));
    const deep = strength.mul(smoothstep(0, 0.8, left)).mul(smoothstep(0.25, 0.7, air.white)).toVar();
    const depth = paw.r.sub(0.2).div(0.8).toVar();
    const slope = paw.ba.sub(0.5).mul(4).toVar();
    // Beide in der Welt, in Richtung von u und v auf der gedrehten Fläche
    const [across, ahead] = [vec3(cos(heading).negate(), 0, sin(heading)), vec3(sin(heading), 0, cos(heading))];
    const tilted = normalWorldGeometry.add(across.mul(slope.x).add(ahead.mul(slope.y)).mul(deep).mul(PIT.relief).mul(snow)).normalize();
    material.normalNode = transformNormalToView(tilted);
    const pit = mix(vec3(...SNOW.color).mul(vec3(0.95, 0.92, 0.86)), vec3(...PIT.color), smoothstep(0.1, 0.95, depth).mul(deep));
    material.colorNode = mix(vec3(...DAMP.color), pit, snow);
    material.roughnessNode = mix(float(DAMP.roughness), float(SNOW.roughness), snow);
    const trace = depth.mul(1.7).max(slope.length().mul(0.5)).clamp(0, 1).mul(smoothstep(0, 0.35, deep));
    const edge = left.oneMinus().mul(0.75).toVar();
    const wet = smoothstep(edge, edge.add(0.35), paw.g).mul(strength.sqrt()).mul(smoothstep(0, 0.35, left)).mul(DAMP.alpha);
    material.opacityNode = mix(wet, trace, snow).mul(near);
    return material;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const at = new THREE.Vector3();
const spot = new THREE.Vector3();
const scale = new THREE.Vector3();
const normal = new THREE.Vector3();
const turn = new THREE.Quaternion();
const yaw = new THREE.Quaternion();
const place = new THREE.Matrix4();
