import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraPosition, cameraProjectionMatrix, float, fract, instanceIndex, pass, perspectiveDepthToViewZ, positionGeometry, positionView, screenSize, screenUV, sin, smoothstep,
  time, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { shared } from '../core/shared.ts';
import type { App } from '../core/app.ts';
import type { LampField } from '../night/lamps.ts';
import { LEVEL } from '../night/level.ts';
import type { Mood } from '../sky/moods.ts';
import { sunlight } from '../sky/sunlight.ts';
import { air } from './air.ts';

/**
 * Fallender Regen und Schnee rund um die Kamera, dazu Spritzer am Boden. Sie haben ein eigenes Bild, das erst nach
 * der zeitlichen Glättung über die Szene kommt: Die Glättung hielte jeden Strich für Rauschen und löschte ihn.
 * Andere kleine Teilchen (Staub, Mücken) zeichnet dasselbe Bild mit, siehe `join`.
 */

/** Zwei Kästen um die Kamera, nah und weit: Breite und Höhe in m, Anteil der Teilchen */
const BOXES = [{ wide: 11, high: 8, share: 0.5 }, { wide: 38, high: 20, share: 0.5 }] as const;
const RAIN = { fall: 8.2, /** Belichtungszeit in s, daraus wird die Länge der Striche */ shutter: 0.021, width: 0.0016, alpha: 0.62, wind: 1.5 };
const SNOW = { fall: 1.05, width: 0.0095, alpha: 0.92, wind: 0.9, swirl: 0.35 };
/** Spritzer: Umkreis in m, Lebensdauer in s, Größe in m */
/** Tröpfchen je Spritzer */
const DROPLETS = 5;
const SPLASH = { reach: 9, life: 0.2, size: 0.04 };
/** Anteil des Himmels, den ein Teilchen in die Kamera wirft */
const SKY = 1.05;
const WEST = new THREE.Vector2(0.92, 0.39);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

export interface Roofs {
  /** Höhe des höchsten festen Dings über einer Stelle, weit unten, wo nichts steht */
  topAt(position: V3): F;
  /** 1, wo die Sonne einen Punkt in der Luft trifft */
  sunlitAir(position: V3): F;
}

export class Falling {
  /** Bild der Teilchen, Farbe schon mit der Deckung malgenommen */
  readonly image: THREE.TextureNode;
  /** 0, solange nichts fällt */
  readonly active = shared(0);
  private readonly app: App;
  private readonly scene = new THREE.Scene();
  private readonly pass: THREE.PassNode;
  private readonly rain: THREE.Mesh;
  private readonly snow: THREE.Mesh;
  private readonly splashes: THREE.Mesh;
  /** Weg von Regen und Schnee in m, als Rest der Kastengröße, damit die Zahlen klein bleiben */
  private readonly drift = { rain: BOXES.map(() => shared(new THREE.Vector3())), snow: BOXES.map(() => shared(new THREE.Vector3())) };
  private readonly slant = { rain: shared(new THREE.Vector3(0, -1, 0)), snow: shared(new THREE.Vector3(0, -1, 0)) };
  private readonly places: THREE.InstancedBufferAttribute;
  readonly depth: THREE.TextureNode;
  readonly roofs: Roofs;
  private readonly guests: THREE.Mesh[] = [];
  private readonly lamps: LampField | null;
  private readonly near = shared(0.05);
  private readonly far = shared(8000);
  private seconds = 0;
  private wiped = false;

  constructor(app: App, depth: THREE.TextureNode, roofs: Roofs, lamps: LampField | null) {
    this.app = app;
    this.depth = depth;
    this.roofs = roofs;
    this.lamps = lamps;
    this.near.value = app.camera.near;
    this.far.value = app.camera.far;
    this.rain = this.particles('Regen', LEVEL.drops, this.dropMaterial());
    this.snow = this.particles('Schnee', LEVEL.flakes, this.flakeMaterial());
    this.places = new THREE.InstancedBufferAttribute(new Float32Array(LEVEL.splashes * 4), 4).setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < LEVEL.splashes; i++) this.places.setW(i, -Math.random() * SPLASH.life);
    this.splashes = this.particles('Spritzer', LEVEL.splashes, this.splashMaterial());
    this.splashes.geometry.setAttribute('splash', this.places);
    this.scene.add(this.rain, this.snow, this.splashes);

    this.pass = pass(this.scene, app.camera, { samples: 0, depthBuffer: false });
    this.pass.name = 'Regen und Schnee';
    this.pass.setMRT(null);
    this.image = this.pass.getTextureNode('output');
    const draw = this.pass.updateBefore.bind(this.pass);
    // Bei trockenem Wetter einmal leeren und dann gar nicht mehr zeichnen
    this.pass.updateBefore = (frame) => {
      if (this.active.value === 0 && this.wiped) return undefined;
      this.wiped = this.active.value === 0;
      return draw(frame);
    };
  }

  update(dt: number, { skylight, sky }: Mood): void {
    const [rain, snow, wind] = [air.rain.value, air.snow.value, air.wind.value];
    this.active.value = rain > 0.01 || snow > 0.01 || this.guests.some(({ visible }) => visible) ? 1 : 0;
    this.rain.visible = this.splashes.visible = rain > 0.01;
    this.snow.visible = snow > 0.01;
    if (!this.active.value) return;
    const { saturated, deck } = sky;
    this.sky.value.fromArray(saturated.map((c, i) => (c + ((deck?.color[i] ?? c) - c) * (deck?.amount ?? 0)) * skylight[i]! * SKY));
    if (!this.rain.visible && !this.snow.visible) return;
    this.seconds += dt;
    // Böen, damit der Regen nicht wie ein Vorhang steht
    const gust = 1 + 0.35 * Math.sin(this.seconds * 0.7) + 0.2 * Math.sin(this.seconds * 1.9 + 1);
    const set = (kind: 'rain' | 'snow', fall: number, blown: number) => {
      const way = _way.set(WEST.x * blown * wind * gust, -fall, WEST.y * blown * wind * gust);
      this.slant[kind].value.copy(way);
      this.drift[kind].forEach(({ value }, i) => {
        const { wide, high } = BOXES[i]!;
        value.addScaledVector(way, dt);
        value.set(value.x % wide, value.y % high, value.z % wide);
      });
    };
    set('rain', RAIN.fall, RAIN.wind);
    set('snow', SNOW.fall, SNOW.wind);
    if (this.splashes.visible) this.splash(dt, rain);
  }

  /** Zeichnet ein Netz aus Teilchen mit, solange es sichtbar ist. Wer es anlegt, gibt es auch frei. */
  join(mesh: THREE.Mesh): void {
    this.guests.push(mesh);
    this.scene.add(mesh);
  }

  /** Lässt alle Netze einmal übersetzen, damit der erste Regen nicht ruckelt. */
  warmUp(): void {
    this.rain.visible = this.snow.visible = this.splashes.visible = true;
    for (const guest of this.guests) guest.visible = true;
    this.wiped = false;
  }

  dispose(): void {
    for (const { geometry, material } of [this.rain, this.snow, this.splashes]) {
      geometry.dispose();
      (material as THREE.Material).dispose();
    }
    this.pass.dispose();
  }

  /** Jeder abgelaufene Spritzer sucht sich eine neue Stelle vor der Kamera. */
  private splash(dt: number, rain: number): void {
    const { camera, ground, colliders } = this.app;
    const view = camera.getWorldDirection(_way);
    const heading = Math.atan2(view.z, view.x);
    const { places } = this;
    for (let i = 0; i < places.count; i++) {
      const age = places.getW(i) + dt;
      if (age < SPLASH.life) {
        places.setW(i, age);
        continue;
      }
      // Weniger Regen, weniger Spritzer
      if (Math.random() > rain) {
        places.setW(i, -Math.random() * SPLASH.life * 4);
        places.setY(i, -1000);
        continue;
      }
      const angle = heading + (Math.random() - 0.5) * 2;
      const far = 0.35 + SPLASH.reach * Math.random() ** 1.4;
      const [x, z] = [camera.position.x + Math.cos(angle) * far, camera.position.z + Math.sin(angle) * far];
      const [solid] = i % 4 === 0 ? colliders.surfacesBelow(x, z, camera.position.y + 1.5, camera.position.y - 2) : [];
      places.setXYZW(i, x, Math.max(ground.heightAt(x, z), solid?.y ?? -Infinity), z, 0);
    }
    places.needsUpdate = true;
  }

  /** `count` Rechtecke, jedes mit vier Zufallszahlen im Attribut `seed` */
  particles(name: string, count: number, material: THREE.NodeMaterial): THREE.Mesh {
    const plane = new THREE.PlaneGeometry(2, 2);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.attributes.position!);
    const seeds = new Float32Array(count * 4);
    let seed = 91;
    for (let i = 0; i < seeds.length; i++) seeds[i] = (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
    geometry.instanceCount = count;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }

  /** Ort eines Teilchens im Kasten, der mit der Kamera wandert, und seine Sichtbarkeit am Rand */
  private place(drift: readonly THREE.UniformNode<'vec3', THREE.Vector3>[], count: number): { at: V3; seen: F } {
    const seed = attribute<'vec4'>('seed', 'vec4');
    const outer = float(instanceIndex).div(count).greaterThan(BOXES[0].share);
    const size = outer.select(vec3(BOXES[1].wide, BOXES[1].high, BOXES[1].wide), vec3(BOXES[0].wide, BOXES[0].high, BOXES[0].wide)).toVar();
    const moved = outer.select(drift[1]!, drift[0]!) as unknown as V3;
    const local = fract(seed.xyz.mul(size).add(moved).sub(cameraPosition).div(size)).sub(0.5).toVar();
    const edge = local.abs().toVar();
    const seen = smoothstep(0.5, 0.4, edge.x.max(edge.z)).mul(smoothstep(0.5, 0.44, edge.y));
    return { at: cameraPosition.add(local.mul(size)) as unknown as V3, seen };
  }

  /** Licht auf einem Teilchen: Himmel, Laternen und Mond oder Sonne von hinten */
  light(at: V3, forward: number): V3 {
    const toCamera = cameraPosition.sub(at).normalize().toVar();
    const sum = vec3(this.sky as unknown as V3).toVar();
    const phase = (toLight: V3) => toCamera.dot(toLight).negate().max(0).pow(6).mul(forward).add(0.16);
    sum.addAssign(vec3(sunlight.color as unknown as V3).mul(phase(sunlight.direction as unknown as V3)).mul(0.12));
    this.lamps?.shine((toLamp, light) => sum.addAssign(light.mul(phase(toLamp))), at, false);
    return sum;
  }
  /** Mittlere Leuchtdichte des Himmels, vom Tageslauf gesetzt */
  readonly sky = shared(new THREE.Vector3(0.5, 0.5, 0.5));

  /** Weich ausgeblendet, wo gleich dahinter etwas steht; unsichtbar, wo etwas davor steht */
  visible(): F {
    const behind = perspectiveDepthToViewZ(this.depth.sample(screenUV).r, this.near, this.far);
    return smoothstep(-0.02, 0.12, positionView.z.sub(behind));
  }

  /** 1, wo hinter einem Teilchen nur Himmel ist */
  openSky(): F {
    return smoothstep(-2000, -4000, perspectiveDepthToViewZ(this.depth.sample(screenUV).r, this.near, this.far));
  }

  material(name: string): THREE.MeshBasicNodeMaterial {
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, fog: false, side: THREE.DoubleSide, premultipliedAlpha: true });
    material.name = name;
    material.lights = false;
    material.blending = THREE.CustomBlending;
    material.blendSrc = THREE.OneFactor;
    material.blendDst = THREE.OneMinusSrcAlphaFactor;
    material.blendSrcAlpha = THREE.OneFactor;
    material.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    return material;
  }

  /** Halbe Größe eines Bildpunkts in m in dieser Entfernung */
  readonly pixel = (distance: F): F =>
    distance.mul(2).div((cameraProjectionMatrix as unknown as { element(i: number): THREE.Node<'vec4'> }).element(1).y.mul(screenSize.y));

  private dropMaterial(): THREE.NodeMaterial {
    const material = this.material('Regen');
    const { at, seen } = this.place(this.drift.rain, LEVEL.drops);
    const shade = vec4(0).toVarying('vDrop') as N;
    material.positionNode = Fn(() => {
      const middle = at.toVar();
      const way = middle.sub(cameraPosition).toVar();
      const distance = way.length().toVar();
      const least = this.pixel(distance).mul(0.55).toVar();
      const width = least.max(RAIN.width).toVar();
      const slant = vec3(this.slant.rain).toVar();
      const along = slant.normalize();
      const side = along.cross(way.div(distance)).normalize();
      const half = slant.length().mul(RAIN.shutter * 0.5).mul(attribute<'vec4'>('seed', 'vec4').w.mul(0.6).add(0.7));
      const dry = this.roofs.topAt(middle).greaterThan(middle.y.add(0.05)).select(float(0), float(1));
      const few = attribute<'vec4'>('seed', 'vec4').w.lessThan(air.rain.mul(1.05)).select(float(1), float(0));
      const alpha = seen.mul(dry).mul(few).mul(RAIN.alpha).mul(float(RAIN.width).div(width).pow(0.75)).mul(smoothstep(0.25, 0.9, distance)).toVar();
      shade.assign(vec4(this.light(middle, 5), alpha));
      return middle.add(side.mul(positionGeometry.x.mul(width))).add(along.mul(positionGeometry.y.mul(half)))
        .add(vec3(0, alpha.lessThan(0.002).select(float(-9000), float(0)), 0));
    })();
    const across = varying(positionGeometry.xy);
    const soft = across.x.abs().oneMinus().mul(across.y.mul(across.y).oneMinus()).mul(1.6).min(1);
    const alpha = shade.a.mul(soft).mul(this.visible());
    material.colorNode = vec4(shade.rgb.mul(alpha), alpha);
    return material;
  }

  private flakeMaterial(): THREE.NodeMaterial {
    const material = this.material('Schnee');
    const { at, seen } = this.place(this.drift.snow, LEVEL.flakes);
    const shade = vec4(0).toVarying('vFlake') as N;
    material.positionNode = Fn(() => {
      const seed = attribute<'vec4'>('seed', 'vec4');
      const turn = time.mul(seed.w.mul(1.2).add(0.7)).add(seed.x.mul(40)).toVar();
      const middle = at.add(vec3(sin(turn), sin(turn.mul(1.7)).mul(0.3), sin(turn.mul(0.83).add(2))).mul(SNOW.swirl)).toVar();
      const way = middle.sub(cameraPosition).toVar();
      const distance = way.length().toVar();
      const size = seed.w.mul(0.9).add(0.55).mul(SNOW.width).toVar();
      const width = this.pixel(distance).mul(0.7).max(size).toVar();
      const right = vec3(0, 1, 0).cross(way).normalize().toVar();
      const up = way.div(distance).cross(right);
      const dry = this.roofs.topAt(middle).greaterThan(middle.y.add(0.05)).select(float(0), float(1));
      const few = seed.y.mul(0.37).add(seed.z.mul(0.63)).lessThan(air.snow.mul(1.05)).select(float(1), float(0));
      const alpha = seen.mul(dry).mul(few).mul(SNOW.alpha).mul(size.div(width).pow(1.4)).mul(smoothstep(0.2, 0.7, distance)).toVar();
      shade.assign(vec4(this.light(middle, 1.2).mul(1.5), alpha));
      return middle.add(right.mul(positionGeometry.x.mul(width))).add(up.mul(positionGeometry.y.mul(width)))
        .add(vec3(0, alpha.lessThan(0.002).select(float(-9000), float(0)), 0));
    })();
    const reach = varying(positionGeometry.xy).length();
    const alpha = shade.a.mul(smoothstep(1, 0.35, reach)).mul(this.visible());
    material.colorNode = vec4(shade.rgb.mul(alpha), alpha);
    return material;
  }

  private splashMaterial(): THREE.NodeMaterial {
    const material = this.material('Spritzer');
    const splash = attribute<'vec4'>('splash', 'vec4');
    const shade = vec4(0).toVarying('vSplash') as N;
    const age = splash.w.div(SPLASH.life).clamp(0, 1);
    material.positionNode = Fn(() => {
      const foot = splash.xyz.toVar();
      const way = foot.sub(cameraPosition).toVar();
      const distance = way.length().toVar();
      const right = vec3(0, 1, 0).cross(way).normalize();
      const size = this.pixel(distance).mul(1.4).max(age.mul(0.7).add(0.4).mul(SPLASH.size)).toVar();
      const dry = this.roofs.topAt(foot).greaterThan(foot.y.add(0.4)).select(float(0), float(1));
      const alpha = dry.mul(age.oneMinus()).mul(splash.w.greaterThan(0).select(float(0.55), float(0))).mul(smoothstep(SPLASH.reach + 0.4, SPLASH.reach * 0.6, distance));
      shade.assign(vec4(this.light(foot, 2.5), alpha));
      return foot.add(right.mul(positionGeometry.x.mul(size))).add(vec3(0, positionGeometry.y.add(1).mul(size).mul(0.6), 0));
    })();
    // Ein paar Tröpfchen springen in kleinen Bögen auseinander, jedes anders weit und hoch.
    const at = varying(positionGeometry.xy);
    const grown = varying(age);
    const seed = varying(attribute<'vec4'>('seed', 'vec4'));
    let drops: F = float(0);
    for (let i = 0; i < DROPLETS; i++) {
      const wild = fract(seed.x.mul(37.7 + i * 11.3).add(seed.y.mul(5.1 + i * 7.9)));
      const high = fract(seed.z.mul(23.9 + i * 9.7).add(seed.w));
      const sideways = float((i + 0.5) / DROPLETS - 0.5).mul(1.5).add(wild.sub(0.5).mul(0.35)).mul(grown);
      const up = grown.mul(high.mul(0.55).add(1.05).sub(grown)).mul(high.mul(2.2).add(0.9));
      const place = vec2(sideways, up.mul(2).sub(0.9));
      drops = drops.max(smoothstep(wild.mul(0.05).add(0.1), 0.02, at.sub(place).length()));
    }
    const alpha = shade.a.mul(drops);
    material.colorNode = vec4(shade.rgb.mul(alpha), alpha);
    return material;
  }
}

const _way = new THREE.Vector3();
