import * as THREE from 'three/webgpu';
import { Fn, If, Loop, exp, float, mix, smoothstep, texture, vec2, vec3, vec4 } from 'three/tsl';
import { quality } from '../core/quality.ts';
import type { Daylight } from '../sky/daylight.ts';
import { sunlight } from '../sky/sunlight.ts';
import { air, WEST } from './air.ts';
import type { LandMap } from './land-map.ts';

/**
 * Bodennebel: eine flache Schicht über Wiesen, Feldern und Gräben, aus der Bäume und Dächer ragen. `LandMap` rund um die
 * Kamera kennt Bodenhöhe und offenes Land, der Blickstrahl sammelt den Nebel nur dort ein, wo er durch die Schicht geht.
 * Wie viel gerade liegt, sagt `groundFog` in src/sky/day.ts.
 */
const FOG = {
  /** Proben je Bildpunkt */
  steps: { mac: 7, hoch: 14, max: 24 }[quality.name],
  /** So weit (m) reicht der Blick durch den Nebel */
  reach: 900,
  /** Trübung je Meter an der dichtesten Stelle */
  thick: 0.03,
  /** Höhe der Schicht (m) an dünnen Stellen und so viel mehr an dichten */
  low: 0.7, more: 2.4,
  /** Schwaden: Größe des Musters in m, und wie langsam sie gegen den Wind bleiben */
  size: 640, slow: 0.22,
  /** Um die Kamera herum ist er dünn, damit die Katze zu sehen bleibt (m) */
  near: [3, 38] as const,
  /** Rest zwischen Häusern und auf Straßen */
  built: 0.1,
  /** Sonnenlicht, das der Nebel in den Blick streut: rundum und zur Sonne hin */
  glow: [0.006, 0.05] as const,
};
type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

export class GroundFog {
  private readonly noise: THREE.Texture;
  private readonly land: LandMap;

  constructor(land: LandMap, noise: THREE.Texture) {
    this.land = land;
    this.noise = noise;
  }

  /** Nebel vor einer Farbe: rgb kommt dazu, a bleibt von der Farbe übrig. `far` ist die Entfernung der Fläche dahinter, beim Himmel beliebig groß. */
  over(daylight: Daylight, eye: V3, direction: V3, far: F, jitter: F): THREE.Node<'vec4'> {
    return Fn(() => {
      const result = vec4(0, 0, 0, 1).toVar();
      const top = FOG.low + FOG.more;
      const reach = far.min(FOG.reach).toVar();
      // Höhe über dem Boden an beiden Enden. Dazwischen steigt der Boden ungefähr gleichmäßig.
      const from = this.land.at(eye).height.max(0).toVar();
      const to = this.land.at(eye.add(direction.mul(reach)) as unknown as V3).height.toVar();
      const slope = to.sub(from).toVar();
      const cross = float(top).sub(from).div(slope.abs().max(1e-3).mul(slope.lessThan(0).select(float(-1), float(1)))).clamp(0, 1).toVar();
      const start = from.greaterThan(top).select(cross, float(0)).mul(reach).toVar();
      const end = to.greaterThan(top).select(from.greaterThan(top).select(float(0), cross), float(1)).mul(reach).toVar();
      If(end.greaterThan(start), () => {
        const depth = float(0).toVar();
        const bright = float(0).toVar();
        const length = end.sub(start).toVar();
        const wind = vec2(...WEST).mul(air.travel.mul(FOG.slow));
        Loop(FOG.steps, ({ i }: { i: THREE.Node<'int'> }) => {
          // Nah dichter gesetzt, dort sieht man die Schwaden am besten.
          const share = float(i).add(jitter).div(FOG.steps).toVar();
          const along = start.add(share.mul(share).mul(length)).toVar();
          const point = eye.add(direction.mul(along)).toVar() as unknown as V3;
          const { height, open } = this.land.at(point);
          const swirl = texture(this.noise, point.xz.sub(wind).div(FOG.size)).level(float(0)) as unknown as THREE.Node<'vec4'>;
          const bank = smoothstep(0.3, 0.68, swirl.r.mul(0.55).add(swirl.g.mul(0.45))).toVar();
          const tall = bank.mul(FOG.more).add(FOG.low);
          const layer = smoothstep(tall, tall.mul(0.25), height).mul(bank.mul(0.75).add(0.25));
          const dense = layer.mul(mix(float(FOG.built), float(1), open)).mul(smoothstep(...FOG.near, along)).toVar();
          const passed = dense.mul(share.mul(2 / FOG.steps)).mul(length).mul(sunlight.groundFog.mul(FOG.thick)).toVar();
          if (quality.name !== 'mac') bright.addAssign(passed.mul(depth.negate().exp()).mul(daylight.sunlitAir(point)));
          depth.addAssign(passed);
        });
        const cover = exp(depth.negate()).oneMinus().toVar();
        const lit = quality.name === 'mac' ? cover : bright.min(cover);
        const toward = direction.dot(sunlight.direction).max(0).pow(6);
        const veil = daylight.sky.clear(vec3(direction.x, 0.07, direction.z).normalize() as unknown as V3);
        const glow = vec3(sunlight.color as unknown as V3).mul(toward.mul(FOG.glow[1]).add(FOG.glow[0]));
        result.assign(vec4(veil.mul(cover).add(glow.mul(lit)), cover.oneMinus()));
      });
      return result;
    })() as unknown as THREE.Node<'vec4'>;
  }
}
