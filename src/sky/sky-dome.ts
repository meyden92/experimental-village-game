import * as THREE from 'three/webgpu';
import { Fn, If, atan, float, max, mix, positionWorld, cameraPosition, smoothstep, texture, time, vec2, vec3, vec4 } from 'three/tsl';
import { shared } from '../core/shared.ts';
import type { Mood } from './moods.ts';
import { sunDirection } from './sun.ts';
import { shrink } from './sight.ts';
import { sunlight } from './sunlight.ts';
import { air, WEST } from '../weather/air.ts';

/** Dünne Schleierwolken in großer Höhe, flach auf eine Wolkendecke projiziert. */
const CLOUDS = {
  scale: 0.15,
  /** Fasern laufen entlang x und sind so viel länger als breit */
  stretch: 2,
  /** Drehung der Zugrichtung in rad */
  heading: 2.3,
  drift: 0.00035,
  /** Zum Horizont hin rücken die Wolken nur bis hierher zusammen */
  flat: 0.13,
};
/**
 * Schwere Wolken ziehen mit dem Wind und werfen Schatten. `perMeter` ist der Schritt in der Wolkenebene je Meter am Boden,
 * das entspricht einer Decke in 450 m Höhe. `pace` ist ihr Tempo als Vielfaches der Böen am Boden.
 */
const HEAVY = { perMeter: CLOUDS.scale / 450, pace: 2.2, /** Am Startplatz (x, z) stehen die Wolken wie in den abgestimmten Stimmungen. */ home: [-593, -508], /** Schatten vom Rand einer Wolke bis zur vollen Tiefe, in Dichte */ shade: [0.08, 0.62], /** Ab so vielen Metern reicht gröberes Rauschen, sonst flimmert die Ferne. */ coarse: 400 } as const;
const DISC = { radiance: 320, softness: 0.0025 };
const RADIUS = 6000;
const NOISE_SIZE = 256;
const TAU = Math.PI * 2;

/** Milchstraße: Nordpol der Galaxis und Richtung zu ihrer Mitte in Himmelskoordinaten, Helligkeit, halbe Breite */
const MILKY_WAY = { pole: [-0.8677, -0.1981, 0.4559], center: [-0.0548, -0.8734, -0.4838], light: 0.011, width: 0.17 } as const;

type Vec2Node = THREE.Node<'vec2'>;
type Vec3Node = THREE.Node<'vec3'>;
type Noise = (p: Vec2Node) => THREE.TextureNode<'vec4'>;

/** Werte der Stimmung im Shader. Zirren und schwere Wolken sind zwei Schichten, jede kann fehlen. */
class SkyValues {
  readonly toSun = shared(new THREE.Vector3(0, 1, 0));
  readonly discColor = shared(new THREE.Color());
  /** Kosinus vom Rand der Sonnenscheibe, innen und außen */
  readonly discEdge = shared(new THREE.Vector2(1, 1));
  readonly thin = { color: shared(new THREE.Color()), coverage: shared(0), opacity: shared(0), band: shared(0) };
  readonly heavy = { color: shared(new THREE.Color()), coverage: shared(0), opacity: shared(0), band: shared(0), shade: shared(0), fibre: shared(0) };
  /** Sichtbarkeit der Milchstraße und Drehung des Sternenhimmels */
  readonly stars = shared(0);
  readonly turn = shared(new THREE.Matrix3());

  apply({ sun, sky, clouds, heavy, night }: Mood): void {
    const at = sky.source ?? sun;
    this.toSun.value.copy(sunDirection(at.elevation, at.azimuth));
    // Die Scheibe verblasst hinter Dunst und Wolken und unter dem Horizont. Den Mond zeichnet night-sky.ts.
    const shown = at.elevation > -1.5 ? Math.min(1, sun.intensity / 0.4) * Math.max(0, 1 - 1.08 * (sky.deck?.amount ?? 0)) : 0;
    this.discColor.value.setRGB(...sun.color).multiplyScalar(shown);
    const edge = Math.cos(sun.angularRadius);
    this.discEdge.value.set(edge - DISC.softness * sun.angularRadius, edge);
    const both = clouds.fibre === undefined ? { thin: clouds, heavy } : { thin: null, heavy: { ...clouds, fibre: clouds.fibre } };
    const { thin } = both;
    this.thin.color.value.setRGB(...clouds.color);
    this.thin.coverage.value = clouds.coverage;
    this.thin.opacity.value = thin?.opacity ?? 0;
    this.thin.band.value = thin?.band ?? 0;
    this.heavy.opacity.value = both.heavy?.opacity ?? 0;
    this.heavy.band.value = thin ? 0 : clouds.band;
    if (both.heavy) {
      this.heavy.color.value.setRGB(...both.heavy.color);
      this.heavy.coverage.value = both.heavy.coverage;
      this.heavy.shade.value = both.heavy.shade;
      this.heavy.fibre.value = both.heavy.fibre;
    }
    this.stars.value = night?.stars ?? 0;
  }
}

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
  /** Weiches, kachelbares Rauschen der Wolken, auch für Nebelschwaden */
  readonly noise = cloudNoise();
  /** Ort der Kamera, x und z. Wer weit läuft, hat andere Wolken über sich. */
  private readonly place = shared(new THREE.Vector2());
  private readonly table: THREE.DataTexture;
  private readonly values = new SkyValues();

  constructor(table: THREE.DataTexture, mood: Mood) {
    this.table = table;
    this.values.apply(mood);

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

  /** Himmel, Wolken und Scheibe folgen einer neuen Stimmung. Die Tabelle erneuert `Daylight`. */
  apply(mood: Mood): void {
    this.values.apply(mood);
  }

  /** Dreht Sterne und Milchstraße: Himmelskoordinaten in Welt. */
  set turn(matrix: THREE.Matrix3) {
    this.values.turn.value.copy(matrix);
  }

  /** Was Wolken in einer Richtung vom Himmel verdecken, 0 bis 1. Auch im Vertex-Shader. */
  readonly covered = (direction: Vec3Node): THREE.Node<'float'> =>
    Fn(() => {
      const { thin, heavy } = this.layers(direction, 2);
      return thin.oneMinus().mul(heavy.oneMinus()).oneMinus();
    })();

  radiance(direction: Vec3Node, disc: boolean): Vec3Node {
    const { values } = this;
    return Fn(() => {
      const color = this.clear(direction).toVar();
      const toSun = direction.dot(values.toSun).toVar();
      if (disc) {
        If(values.stars.greaterThan(0.01), () => { color.addAssign(this.milkyWay(direction)); });
        const glare = smoothstep(values.discEdge.x, values.discEdge.y, toSun);
        color.addAssign(values.discColor.mul(glare.mul(DISC.radiance)));
      }
      const { thin, heavy, thick } = this.layers(direction);
      color.assign(mix(color, this.lit(vec3(values.thin.color as unknown as Vec3Node), toSun), thin));
      return mix(color, this.lit(vec3(values.heavy.color as unknown as Vec3Node), toSun).mul(thick.oneMinus()), heavy);
    })();
  }

  /** Dichte der schweren Wolken an einer Stelle ihrer Ebene, ab 0 sichtbar */
  private heavyDensity(plane: Vec2Node, noise: Noise): THREE.Node<'float'> {
    const { heavy } = this.values;
    const [c, s] = [Math.cos(CLOUDS.heading), Math.sin(CLOUDS.heading)];
    const at = plane.sub(vec2(...WEST).mul(air.travel.mul(HEAVY.perMeter * HEAVY.pace))).toVar();
    const along = vec2(at.x.mul(c).add(at.y.mul(s)), at.y.mul(c).sub(at.x.mul(s))).toVar();
    const spread = noise(along.mul(0.55).add(vec2(0.37, 0.11))).toVar();
    const warp = spread.rg.sub(0.5).mul(0.3);
    const fibre = noise(along.mul(vec2(1 / CLOUDS.stretch, 1).mul(2.1)).add(warp)).r;
    const strand = noise(along.mul(vec2(1 / CLOUDS.stretch, 1).mul(6.7)).add(warp.mul(2.6))).r;
    const body = spread.g.sub(heavy.coverage.oneMinus()).mul(1.9);
    return body.add(fibre.sub(0.5).mul(heavy.fibre.mul(1.8))).add(strand.sub(0.5).mul(heavy.fibre.mul(heavy.fibre).mul(0.95)));
  }

  /**
   * Wie viel Sonne die schweren Wolken einem Ort in der Welt nehmen, 0 bis 1. Es sind dieselben Wolken wie am Himmel:
   * Zieht eine vor die Sonnenscheibe, liegt die Kamera in ihrem Schatten.
   */
  readonly cloudShadow = (position: Vec3Node): THREE.Node<'float'> =>
    Fn(() => {
      const shade = float(0).toVar();
      If(sunlight.cloudShade.greaterThan(0), () => {
        const { toSun } = this.values;
        const plane = toSun.xz.div(toSun.y.max(0).add(CLOUDS.flat)).mul(CLOUDS.scale).add(position.xz.sub(vec2(...HEAVY.home)).mul(HEAVY.perMeter)) as unknown as Vec2Node;
        const level = position.xz.sub(this.place).length().div(HEAVY.coarse).max(1).log2().toVar();
        const density = this.heavyDensity(plane, (p) => texture(this.noise, p).level(level));
        shade.assign(smoothstep(...HEAVY.shade, density).mul(sunlight.cloudShade));
      });
      return shade;
    })();

  /** Deckkraft beider Schichten; `thick` dunkelt dichte Stellen. `level` für Stellen ohne Ableitungen. */
  private layers(direction: Vec3Node, level?: number) {
    const { thin, heavy } = this.values;
    const up = direction.y.max(0);
    const plane = direction.xz.div(up.add(CLOUDS.flat)).mul(CLOUDS.scale).toVar();
    const high = plane.add(vec2(time.mul(CLOUDS.drift), 0));
    const [c, s] = [Math.cos(CLOUDS.heading), Math.sin(CLOUDS.heading)];
    const along = vec2(high.x.mul(c).add(high.y.mul(s)), high.y.mul(c).sub(high.x.mul(s))).toVar();
    const noise = (p: THREE.Node<'vec2'>) => (level === undefined ? texture(this.noise, p) : texture(this.noise, p).level(float(level)));
    // Vor den Verzweigungen gelesen, weil Texturen dort keine Ableitungen haben.
    const fine = this.cirrus(direction, up, along, noise(along.mul(0.55).add(vec2(0.37, 0.11))).g.toVar(), noise).toVar();
    const { alpha, thick } = this.cumulus(direction, up, plane.add(this.place.sub(vec2(...HEAVY.home)).mul(HEAVY.perMeter)) as unknown as Vec2Node, noise);
    return { thin: thin.opacity.greaterThan(0).or(thin.band.greaterThan(0)).select(fine, 0), heavy: heavy.opacity.greaterThan(0).select(alpha, 0), thick };
  }

  /** Schwere Wolken: weiche Ballen mit streifigen Rändern */
  private cumulus(direction: Vec3Node, up: THREE.Node<'float'>, plane: Vec2Node, noise: Noise) {
    const { heavy } = this.values;
    const density = this.heavyDensity(plane, noise).toVar();
    const alpha = smoothstep(0, 1.15, density).pow(1.2).mul(heavy.opacity).mul(smoothstep(0.015, 0.16, up));

    // Flaches Schleierband tief über dem Horizont, wie es im weiten Moos oft liegt
    const around = atan(direction.z, direction.x);
    const band = noise(vec2(around.mul(0.32), up.mul(5.5))).r.sub(0.42).mul(3).clamp(0, 1)
      .mul(smoothstep(0.02, 0.06, up)).mul(smoothstep(0.1, 0.2, up).oneMinus()).mul(heavy.band);
    // Dünne Ränder leuchten, dicke Stellen bleiben dunkel.
    return { alpha: max(alpha, band).toVar(), thick: smoothstep(0.35, 1.5, density).mul(heavy.shade).toVar() };
  }

  /** Feine Zirren: Fäden in vier Größen, die einer weich gebogenen Strömung folgen. */
  private cirrus(
    direction: Vec3Node, up: THREE.Node<'float'>, along: THREE.Node<'vec2'>, broad: THREE.Node<'float'>, noise: (p: THREE.Node<'vec2'>) => THREE.TextureNode<'vec4'>,
  ): THREE.Node<'float'> {
    const { coverage, opacity, band: bands } = this.values.thin;
    const bend = noise(along.yx.mul(0.8).add(vec2(0.7, 0.2))).g.sub(0.5);
    // Nur mit dem weichen Kanal biegen, feines Rauschen gäbe Marmor statt Eisfäden.
    const flow = along.add(vec2(broad.sub(0.5).mul(0.26), bend.mul(0.11))).toVar();
    const coarse = noise(flow.mul(vec2(0.8, 2.3))).r.toVar();
    const threads = coarse.mul(0.38)
      .add(noise(flow.mul(vec2(1.4, 4.3)).add(vec2(0.3, coarse.mul(0.05)))).r.mul(0.3))
      .add(noise(flow.mul(vec2(3.7, 9.5)).add(vec2(0, coarse.mul(0.12)))).r.mul(0.2))
      .add(noise(flow.mul(vec2(11, 23))).r.mul(0.12));
    const patch = smoothstep(coverage.oneMinus().sub(0.1), coverage.oneMinus().add(0.28), broad.add(coarse.sub(0.5).mul(0.6)));
    const alpha = patch.mul(smoothstep(0.38, 0.7, threads).pow(1.3)).mul(opacity).mul(smoothstep(0.015, 0.16, up));

    // Schmale Bänke tief über dem Horizont, wie sie im weiten Moos oft liegen
    const around = atan(direction.z, direction.x);
    const bank = noise(vec2(around.mul(0.32), up.mul(7))).r.mul(0.7).add(noise(vec2(around.mul(1.3), up.mul(26))).r.mul(0.3));
    const band = smoothstep(0.47, 0.66, bank).mul(smoothstep(0.02, 0.06, up)).mul(smoothstep(0.1, 0.2, up).oneMinus()).mul(bands);
    return max(alpha, band);
  }

  private lit(color: Vec3Node, toSun: THREE.Node<'float'>): Vec3Node {
    return color.mul(float(0.82).add(toSun.mul(0.5).add(0.5).pow(6).mul(0.7)));
  }

  /** Das Band der Milchstraße mit dunklen Staubwolken, heller zur Mitte im Schützen hin */
  private milkyWay(direction: Vec3Node): Vec3Node {
    const { stars, turn } = this.values;
    // Zeilenvektor mal Matrix ist die Umkehrung der Drehung.
    const at = direction.mul(turn).toVar();
    const pole = vec3(...MILKY_WAY.pole);
    const middle = vec3(...MILKY_WAY.center);
    const height = at.dot(pole).toVar();
    const along = atan(at.dot(pole.cross(middle)), at.dot(middle)).toVar();
    const noise = (x: number, y: number) => texture(this.noise, vec2(along.div(TAU).mul(x), height.mul(y))).level(float(0));
    const clumps = noise(5, 1.3).r.mul(0.65).add(noise(14, 4.1).r.mul(0.35)).toVar();
    const core = smoothstep(2.4, 0, along.abs()).mul(0.75).add(0.25);
    const band = height.div(MILKY_WAY.width).pow(2).negate().exp();
    const dust = smoothstep(0.42, 0.62, noise(3, 2.3).r).mul(height.add(0.01).div(0.06).pow(2).negate().exp()).mul(0.7);
    const light = band.mul(core).mul(smoothstep(0.2, 0.8, clumps)).mul(dust.oneMinus()).mul(stars.mul(stars)).mul(smoothstep(0.03, 0.35, direction.y));
    return vec3(0.86, 0.92, 1.08).mul(light.mul(MILKY_WAY.light));
  }

  update(camera: THREE.Camera): void {
    this.object.position.copy(camera.position);
    this.object.scale.setScalar(shrink(RADIUS));
    this.place.value.set(camera.position.x, camera.position.z);
  }

  dispose(): void {
    this.object.geometry.dispose();
    (this.object.material as THREE.Material).dispose();
    this.noise.dispose();
  }
}
