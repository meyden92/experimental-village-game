import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraPosition, float, fract, instanceIndex, positionGeometry, screenSize, select, sin, smoothstep, time, varying, vec3, vec4 } from 'three/tsl';
import { shared, sharedList } from '../core/shared.ts';
import { sunlight } from '../sky/sunlight.ts';
import type { Falling } from '../weather/falling.ts';
import { LIFE } from './level.ts';

/**
 * Winzige Teilchen im Bild von Regen und Schnee: Staub, Pollen und Flugsamen rund um die Kamera, dazu Schwärme aus
 * Mücken und aus kleinen Tieren im Lampenlicht. Alles bewegt sich im Shader.
 */

/** Größen als Halbmesser in m. `forward`: wie stark ein Körnchen gegen die Sonne aufleuchtet */
const DUST = { size: 0.0012, high: 4.2, alpha: 0.9, forward: 1.9, base: 0.02, sky: 0.05 };
/** Jedes wievielte ein Flugsamen ist, etwa von Pappel oder Löwenzahn */
const SEEDS = { share: 0.035, size: 0.0042, forward: 1.5, base: 0.07, sky: 0.08 };
const MIDGE = { size: 0.0034, alpha: 1, forward: 2.4, base: 0.02, sky: 0.07, lamp: 0.016, brightest: 2.6 };
/** So viel vom Hintergrund verdeckt ein Körnchen im Verhältnis zu seinem Licht. */
const COVERS = 0.25;
/** Was kleiner ist als ein Bildpunkt, wird blasser, aber nicht so stark wie in Wirklichkeit: Dort sieht das Auge feiner. */
const THIN = 0.6;
/** So weit (m) sind Schwärme zu sehen, am Ende blenden sie aus. */
export const SWARM_REACH = 38;
/** Kleinster Halbmesser im Verhältnis zur Bildhöhe: Mücken bleiben so auch auf feinen Bildschirmen zu sehen. */
const LEAST = { dust: 0.8 / 900, midge: 1.4 / 900 };
/** Vor hellem Himmel: Staub ist dort kaum zu sehen, sonst wirkte er wie Sterne am Tag. Mücken stehen dunkel davor. */
const BEFORE_SKY = { dust: 0.06, midge: 0.12 };
/** Näher (m) an der Kamera verschwindet Staub, sonst stünden dort große helle Scheiben. */
const DUST_NEAR = [0.7, 1.7] as const;
const WEST = new THREE.Vector2(0.92, 0.39);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface Swarm {
  x: number;
  y: number;
  z: number;
  /** 0 bis 1 */
  shown: number;
  wide: number;
  high: number;
  /** Lampe in der Mitte: Farbe und Stärke; ohne sie tanzen Mücken im Tageslicht. */
  lamp?: { color: readonly [number, number, number]; power: number; door?: readonly [number, number] };
}

const seed = (): N => attribute('seed', 'vec4') as N;

export class Motes {
  readonly dust: THREE.Mesh;
  readonly swarms: THREE.Mesh;
  private readonly falling: Falling;
  private readonly dusty = shared(0);
  private readonly drift = shared(new THREE.Vector3());
  private readonly clusters = LIFE.midges + LIFE.lamps;
  /** Ort und Anteil | Breite, Höhe, Richtung von der Wand weg | Farbe und Stärke der Lampe */
  private readonly data = Array.from({ length: this.clusters * 3 }, () => new THREE.Vector4());
  private readonly dataNode = sharedList(this.data, 'vec4') as N;

  constructor(falling: Falling) {
    this.falling = falling;
    this.dust = falling.particles('Staub', LIFE.dust, this.dustMaterial());
    this.swarms = falling.particles('Mücken', this.clusters * LIFE.each, this.swarmMaterial());
    this.dust.visible = this.swarms.visible = false;
    falling.join(this.dust);
    falling.join(this.swarms);
  }

  /** `amount` 0 bis 1, `wind` wie in air.wind */
  update(dt: number, amount: number, wind: number, swarms: readonly (Swarm | null)[]): void {
    this.dusty.value = amount;
    this.dust.visible = amount > 0.01;
    const { value } = this.drift;
    const blown = 0.16 * wind ** 1.5;
    value.set((value.x + WEST.x * blown * dt) % LIFE.dustWide, (value.y - 0.012 * dt) % DUST.high, (value.z + WEST.y * blown * dt) % LIFE.dustWide);
    this.swarms.visible = swarms.some((swarm) => swarm !== null && swarm.shown > 0);
    if (!this.swarms.visible) return;
    for (let i = 0; i < this.clusters; i++) {
      const swarm = swarms[i];
      this.data[i * 3]!.w = swarm?.shown ?? 0;
      if (!swarm) continue;
      const { x, y, z, shown, wide, high, lamp } = swarm;
      this.data[i * 3]!.set(x, y, z, shown);
      this.data[i * 3 + 1]!.set(wide, high, lamp?.door?.[0] ?? 0, lamp?.door?.[1] ?? 0);
      this.data[i * 3 + 2]!.set(...(lamp?.color ?? [0, 0, 0]), lamp?.power ?? 0);
    }
  }

  dispose(): void {
    for (const { geometry, material } of [this.dust, this.swarms]) {
      geometry.dispose();
      (material as THREE.Material).dispose();
    }
  }

  /** Licht auf einem Körnchen; gegen die Sonne leuchtet es auf. */
  private light(at: N, toCamera: N, { forward, base, sky }: { forward: N; base: N; sky: N }): N {
    const against = toCamera.dot(sunlight.direction).negate().max(0).toVar();
    const glow = against.pow(5).mul(forward).add(against.pow(2).mul(forward).mul(0.04)).add(base);
    return (sunlight.color as N).mul(glow).mul(this.falling.roofs.sunlitAir(at)).add((this.falling.sky as N).mul(sky));
  }

  private dustMaterial(): THREE.NodeMaterial {
    const { falling } = this;
    const material = falling.material('Staub');
    const shade = vec4(0).toVarying('vDust') as N;
    material.positionNode = Fn((): N => {
      const own = seed();
      const size = vec3(LIFE.dustWide, DUST.high, LIFE.dustWide);
      const local = (fract(own.xyz.mul(size).add(this.drift).sub(cameraPosition).div(size)) as N).sub(0.5).toVar();
      const edge = local.abs().toVar();
      const inside = smoothstep(0.5, 0.36, edge.x.max(edge.z)).mul(smoothstep(0.5, 0.4, edge.y));
      const slow = (time as N).mul(own.w.mul(0.35).add(0.25)).toVar();
      const float3 = vec3(sin(slow.add(own.x.mul(40))), sin(slow.mul(1.3).add(own.y.mul(40))).mul(0.6), sin(slow.mul(0.8).add(own.z.mul(40)))).mul(0.22);
      const middle = (cameraPosition as N).add(local.mul(size)).add(float3).toVar();
      const way = middle.sub(cameraPosition).toVar();
      const distance = way.length().toVar();
      const toCamera = way.div(distance).negate().toVar();
      const isSeed = own.w.lessThan(SEEDS.share).toVar();
      const pick = (seeds: number, dust: number) => select(isSeed, float(seeds), float(dust));
      const real = pick(SEEDS.size, DUST.size).mul(own.y.mul(17).fract().mul(0.9).add(0.55)).toVar();
      const width = falling.pixel(distance).mul(screenSize.y.mul(LEAST.dust).max(1.15)).max(real).toVar();
      const right = vec3(0, 1, 0).cross(way).normalize().toVar();
      const up = toCamera.cross(right);
      // Die meisten Körner sind matt, nur wenige hell.
      const shine = own.z.mul(29).fract().toVar();
      const bright = shine.mul(shine).mul(1.3).add(0.12);
      // Ein Korn dreht sich und blitzt dabei auf.
      const glint = sin((time as N).mul(own.x.mul(2).add(0.7)).add(own.z.mul(60))).mul(0.45).add(0.75).mul(bright);
      const alpha = inside.mul(this.dusty).mul(DUST.alpha).mul(real.div(width).pow(THIN)).mul(smoothstep(...DUST_NEAR, distance)).toVar();
      shade.assign(vec4(this.light(middle, toCamera, { forward: pick(SEEDS.forward, DUST.forward).mul(glint), base: pick(SEEDS.base, DUST.base), sky: pick(SEEDS.sky, DUST.sky) }), alpha));
      return middle.add(right.mul((positionGeometry as N).x.mul(width))).add(up.mul((positionGeometry as N).y.mul(width)))
        .add(vec3(0, select(alpha.lessThan(0.002) as N, float(-9000), float(0)) as N, 0));
    })();
    const reach = (varying((positionGeometry as N).xy) as N).length();
    const cover = shade.a.mul(smoothstep(1, 0.25, reach)).mul(falling.visible()).mul(falling.openSky().mul(1 - BEFORE_SKY.dust).oneMinus());
    // Mehr Licht als Schatten: Ein Körnchen verdeckt fast nichts von dem dahinter.
    // Mit der Deckung nimmt three.js die Farbe selbst mal, deshalb steht sie hier geteilt.
    material.colorNode = vec4(shade.rgb.div(COVERS), cover.mul(COVERS));
    return material;
  }

  private swarmMaterial(): THREE.NodeMaterial {
    const { falling } = this;
    const material = falling.material('Mücken');
    const shade = vec4(0).toVarying('vMidge') as N;
    const byDay = float(0).toVarying('vByDay') as N;
    material.positionNode = Fn((): N => {
      const own = seed();
      const first = (instanceIndex as N).toInt().div(LIFE.each).mul(3).toVar();
      const [place, extent, lamp] = [0, 1, 2].map((i) => this.dataNode.element(first.add(i)).toVar()) as [N, N, N];
      const atLamp = lamp.w.greaterThan(0).toVar();
      byDay.assign(select(atLamp, float(0), float(1)));
      const atDoor = extent.z.abs().add(extent.w.abs()).greaterThan(0.01).toVar();
      const wave = (rate: N, turn: N): N => sin((time as N).mul(rate).add(turn.mul(80)));
      // Jede Mücke hat ihren Fleck im Schwarm und zuckt darum herum, meist auf und ab.
      const round = own.x.mul(Math.PI * 2);
      const out = own.y.sqrt().toVar();
      const hover = vec3(round.cos().mul(out), own.z.mul(2).sub(1), round.sin().mul(out));
      const dart = vec3(wave(own.x.mul(1.7).add(2.1), own.y).mul(0.3).add(wave(own.z.mul(3).add(4.3), own.w).mul(0.16)), wave(own.w.mul(2).add(3.4), own.x).mul(0.32).add(wave(own.y.mul(4).add(6.5), own.z).mul(0.16)), wave(own.w.mul(1.9).add(1.8), own.z).mul(0.3).add(wave(own.y.mul(3).add(4.9), own.x).mul(0.16)));
      const sway = vec3(wave(0.43, place.x.fract()), wave(0.8, place.z.fract()), wave(0.37, place.z.fract())).mul(vec3(0.14, 0.12, 0.14));
      // Um eine Lampe kreisen sie in engen, schiefen Bahnen, die meisten dicht am Licht.
      const angle = (time as N).mul(own.w.mul(4).add(2.5)).mul(select(own.z.greaterThan(0.5), float(1), float(-1))).add(own.x.mul(60));
      const near = own.y.mul(own.y).mul(0.85).add(0.14);
      const orbit = vec3(angle.cos().mul(near), wave(own.x.mul(2).add(1.6), own.z).mul(0.6).mul(near).add(wave(own.y.mul(3).add(3), own.w).mul(0.2)), angle.sin().mul(near));
      const size = vec3(extent.x, extent.y, extent.x);
      const offset = select(atLamp, orbit.mul(size).add(dart.mul(0.12)), hover.add(dart).mul(size).add(sway)).toVar();
      // Vor der Wand der Haustürlampe bleiben
      const wall = vec3(extent.z, 0, extent.w);
      const depth = offset.dot(wall).toVar();
      offset.addAssign(select(atDoor.and(depth.lessThan(-0.06)), wall.mul(depth.mul(-2).sub(0.12)), vec3(0)) as N);
      const middle = place.xyz.add(offset).toVar();
      const way = middle.sub(cameraPosition).toVar();
      const distance = way.length().toVar();
      const toCamera = way.div(distance).negate().toVar();
      const real = own.w.mul(0.7).add(0.65).mul(MIDGE.size).toVar();
      const width = falling.pixel(distance).mul(screenSize.y.mul(LEAST.midge).max(1.15)).max(real).toVar();
      const right = vec3(0, 1, 0).cross(way).normalize().toVar();
      const up = toCamera.cross(right);
      const shown = smoothstep(own.z.mul(0.7), own.z.mul(0.7).add(0.3), place.w).mul(smoothstep(SWARM_REACH, SWARM_REACH * 0.7, distance));
      const alpha = shown.mul(MIDGE.alpha).mul(real.div(width).pow(THIN)).mul(smoothstep(0.15, 0.5, distance)).toVar();
      const light = this.light(middle, toCamera, { forward: float(MIDGE.forward), base: float(MIDGE.base), sky: float(MIDGE.sky) }).toVar();
      light.addAssign(lamp.rgb.mul(lamp.w.mul(MIDGE.lamp).div(offset.dot(offset).add(0.12)).min(MIDGE.brightest)));
      shade.assign(vec4(light, alpha));
      return middle.add(right.mul((positionGeometry as N).x.mul(width))).add(up.mul((positionGeometry as N).y.mul(width)))
        .add(vec3(0, select(alpha.lessThan(0.002) as N, float(-9000), float(0)) as N, 0));
    })();
    const reach = (varying((positionGeometry as N).xy) as N).length();
    const cover = shade.a.mul(smoothstep(1, 0.45, reach)).mul(falling.visible());
    material.colorNode = vec4(shade.rgb.mul(falling.openSky().mul(byDay).mul(1 - BEFORE_SKY.midge).oneMinus()), cover);
    return material;
  }
}
