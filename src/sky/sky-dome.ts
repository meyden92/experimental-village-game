import * as THREE from 'three/webgpu';
import { Fn, atan, float, max, mix, positionWorld, cameraPosition, smoothstep, texture, time, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { Mood } from './moods.ts';

/** Dünne Schleierwolken in großer Höhe, flach auf eine Wolkendecke projiziert. */
const CLOUDS = {
  scale: 0.15,
  /** Fasern laufen entlang x und sind so viel länger als breit */
  stretch: 2,
  /** Drehung der Zugrichtung in rad */
  heading: 2.3,
  drift: 0.00035,
};
const DISC = { radiance: 320, softness: 0.0025 };
const RADIUS = 6000;
const NOISE_SIZE = 256;
const TAU = Math.PI * 2;

type Vec3Node = THREE.Node<'vec3'>;

/** Kachelbares Rauschen: R mit vielen Oktaven für Fasern, G weich für die Verteilung. */
function cloudNoise(): THREE.DataTexture {
  let seed = 20260605;
  const random = () => {
    seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0;
    return ((seed ^ (seed >>> 13)) >>> 0) / 2 ** 32;
  };
  const layers = Array.from({ length: 7 }, (_, octave) => {
    const cells = 4 << octave;
    return { cells, values: Float32Array.from({ length: cells * cells }, random) };
  });
  const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const sample = (layer: number, u: number, v: number) => {
    const { cells, values } = layers[layer]!;
    const x = u * cells;
    const y = v * cells;
    const [ix, iy] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [smooth(x - ix), smooth(y - iy)];
    const at = (a: number, b: number) => values[(b % cells) * cells + (a % cells)]!;
    const top = at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx;
    const bottom = at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx;
    return top * (1 - fy) + bottom * fy;
  };
  const data = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
  for (let y = 0; y < NOISE_SIZE; y++) {
    for (let x = 0; x < NOISE_SIZE; x++) {
      const [u, v] = [(x + 0.5) / NOISE_SIZE, (y + 0.5) / NOISE_SIZE];
      let fine = 0;
      let weight = 0;
      for (let o = 1; o < 7; o++) {
        fine += sample(o, u, v) * 0.6 ** o;
        weight += 0.6 ** o;
      }
      const broad = sample(0, u, v) * 0.65 + sample(1, u, v) * 0.35;
      const at = (y * NOISE_SIZE + x) * 4;
      data[at] = Math.round((fine / weight) * 255);
      data[at + 1] = Math.round(broad * 255);
      data[at + 3] = 255;
    }
  }
  const noise = new THREE.DataTexture(data, NOISE_SIZE, NOISE_SIZE);
  noise.name = 'Himmel / Wolken';
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = THREE.LinearFilter;
  noise.minFilter = THREE.LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  noise.anisotropy = 8;
  noise.needsUpdate = true;
  return noise;
}

/** Farbe des Himmels: Tabelle, Wolken, Sonnenscheibe. */
export class Sky {
  readonly object: THREE.Mesh;
  private readonly noise = cloudNoise();
  private readonly table: THREE.DataTexture;
  private readonly sun: Vec3Node;
  private readonly mood: Mood;

  constructor(table: THREE.DataTexture, sunDirection: THREE.Vector3, mood: Mood) {
    this.mood = mood;
    this.table = table;
    this.sun = uniform(sunDirection);

    const direction = positionWorld.sub(cameraPosition).normalize();
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
    material.name = 'Himmel';
    // Der Himmel leuchtet selbst. Mit Beleuchtung nähme ihm `Daylight.lightContext` im Zenit alles Licht.
    material.lights = false;
    material.colorNode = vec4(this.radiance(direction, true), 1);
    this.object = new THREE.Mesh(new THREE.SphereGeometry(RADIUS, 48, 32), material);
    this.object.name = 'Himmel';
    this.object.frustumCulled = false;
    // Zuletzt gezeichnet, damit nur sichtbarer Himmel gerechnet wird.
    this.object.renderOrder = 1000;
  }

  /** Klarer Himmel ohne Wolken und Scheibe, für Dunst und Spiegelungen. */
  readonly clear = (direction: Vec3Node): Vec3Node => {
    const u = atan(direction.z, direction.x).div(TAU).add(1).fract();
    const v = direction.y.sign().mul(direction.y.abs().sqrt()).mul(0.5).add(0.5);
    return texture(this.table, vec2(u, v)).level(float(0)).rgb;
  };

  radiance(direction: Vec3Node, disc: boolean): Vec3Node {
    const { sun } = this.mood;
    return Fn(() => {
      const color = this.clear(direction).toVar();
      const toSun = direction.dot(this.sun).toVar();
      const cloud = this.clouds(direction, toSun).toVar();
      if (disc) {
        const edge = Math.cos(sun.angularRadius);
        const glare = smoothstep(edge - DISC.softness * sun.angularRadius, edge, toSun);
        color.addAssign(vec3(...sun.color).mul(glare.mul(DISC.radiance)));
      }
      return mix(color, cloud.rgb, cloud.a);
    })();
  }

  private clouds(direction: Vec3Node, toSun: THREE.Node<'float'>): THREE.Node<'vec4'> {
    const { clouds } = this.mood;
    const up = direction.y.max(0);
    const plane = direction.xz.div(up.add(0.13)).mul(CLOUDS.scale).add(vec2(time.mul(CLOUDS.drift), 0));
    const [c, s] = [Math.cos(CLOUDS.heading), Math.sin(CLOUDS.heading)];
    const along = vec2(plane.x.mul(c).add(plane.y.mul(s)), plane.y.mul(c).sub(plane.x.mul(s)));
    const noise = (p: THREE.Node<'vec2'>) => texture(this.noise, p);

    const spread = noise(along.mul(0.55).add(vec2(0.37, 0.11)));
    if (clouds.fibre === undefined) return this.cirrus(direction, toSun, up, along, spread.g);
    const warp = spread.rg.sub(0.5).mul(0.3);
    const fibre = noise(along.mul(vec2(1 / CLOUDS.stretch, 1).mul(2.1)).add(warp)).r;
    const strand = noise(along.mul(vec2(1 / CLOUDS.stretch, 1).mul(6.7)).add(warp.mul(2.6))).r;
    const body = spread.g.sub(1 - clouds.coverage).mul(1.9);
    const density = body.add(fibre.sub(0.5).mul(1.8 * clouds.fibre)).add(strand.sub(0.5).mul(0.95 * clouds.fibre ** 2));
    const alpha = smoothstep(0, 1.15, density).pow(1.2).mul(clouds.opacity).mul(smoothstep(0.015, 0.16, up));

    // Flaches Schleierband tief über dem Horizont, wie es im weiten Moos oft liegt
    const around = atan(direction.z, direction.x);
    const band = noise(vec2(around.mul(0.32), up.mul(5.5))).r.sub(0.42).mul(3).clamp(0, 1)
      .mul(smoothstep(0.02, 0.06, up)).mul(smoothstep(0.1, 0.2, up).oneMinus()).mul(clouds.band);
    // Dünne Ränder leuchten, dicke Stellen bleiben dunkel.
    const thick = smoothstep(0.35, 1.5, density).mul(clouds.shade);
    return vec4(this.cloudColor(toSun).mul(thick.oneMinus()), max(alpha, band));
  }

  /** Feine Zirren: Fäden in vier Größen, die einer weich gebogenen Strömung folgen. */
  private cirrus(
    direction: Vec3Node, toSun: THREE.Node<'float'>, up: THREE.Node<'float'>, along: THREE.Node<'vec2'>, broad: THREE.Node<'float'>,
  ): THREE.Node<'vec4'> {
    const { clouds } = this.mood;
    const noise = (p: THREE.Node<'vec2'>) => texture(this.noise, p);
    const bend = noise(along.yx.mul(0.8).add(vec2(0.7, 0.2))).g.sub(0.5);
    // Nur mit dem weichen Kanal biegen, feines Rauschen gäbe Marmor statt Eisfäden.
    const flow = along.add(vec2(broad.sub(0.5).mul(0.26), bend.mul(0.11))).toVar();
    const coarse = noise(flow.mul(vec2(0.8, 2.3))).r.toVar();
    const threads = coarse.mul(0.38)
      .add(noise(flow.mul(vec2(1.4, 4.3)).add(vec2(0.3, coarse.mul(0.05)))).r.mul(0.3))
      .add(noise(flow.mul(vec2(3.7, 9.5)).add(vec2(0, coarse.mul(0.12)))).r.mul(0.2))
      .add(noise(flow.mul(vec2(11, 23))).r.mul(0.12));
    const patch = smoothstep(0.9 - clouds.coverage, 1.28 - clouds.coverage, broad.add(coarse.sub(0.5).mul(0.6)));
    const alpha = patch.mul(smoothstep(0.38, 0.7, threads).pow(1.3)).mul(clouds.opacity).mul(smoothstep(0.015, 0.16, up));

    // Schmale Bänke tief über dem Horizont, wie sie im weiten Moos oft liegen
    const around = atan(direction.z, direction.x);
    const bank = noise(vec2(around.mul(0.32), up.mul(7))).r.mul(0.7).add(noise(vec2(around.mul(1.3), up.mul(26))).r.mul(0.3));
    const band = smoothstep(0.47, 0.66, bank).mul(smoothstep(0.02, 0.06, up)).mul(smoothstep(0.1, 0.2, up).oneMinus()).mul(clouds.band);
    return vec4(this.cloudColor(toSun), max(alpha, band));
  }

  private cloudColor(toSun: THREE.Node<'float'>): Vec3Node {
    return vec3(...this.mood.clouds.color).mul(float(0.82).add(toSun.mul(0.5).add(0.5).pow(6).mul(0.7)));
  }

  update(camera: THREE.Camera): void {
    this.object.position.copy(camera.position);
  }

  dispose(): void {
    this.object.geometry.dispose();
    (this.object.material as THREE.Material).dispose();
    this.noise.dispose();
  }
}
