import * as THREE from 'three/webgpu';
import { Fn, If, float, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { shared } from '../core/shared.ts';
import { quality } from '../core/quality.ts';
import { sunlight } from '../sky/sunlight.ts';
import type { LandMap } from './land-map.ts';

/**
 * Flimmernde Hitze: Über heißem Boden bricht die Luft das Licht. Weit hinten zittert das Bild, und Asphalt spiegelt in
 * flachem Blick den hellen Himmel wie eine Pfütze, die beim Näherkommen verschwindet. Wie heiß es ist, sagt `heatAt` in
 * src/sky/day.ts.
 */
const HEAT = {
  /** Von hier an (m) flimmert es, und ab hier voll */
  from: [40, 170] as const,
  /** Weiter reicht der Blick durch heiße Luft nicht, auch vor dem Himmel */
  reach: 700,
  /** So hoch (m) über dem Boden ist die Luft noch unruhig */
  layer: 2.6,
  /** Ausschlag quer und hoch in Bildpunkten bei 1080 Zeilen */
  bend: [7, 13] as const,
  /** Schlieren je Bogenmaß quer und hoch, und wie schnell sie steigen */
  grain: [5, 17] as const, rise: 0.11,
  /** Über Wiesen und Feldern bleibt so viel davon */
  cool: 0.3,
  /** Luftspiegelung: ab so flachem Blick (Höhe durch Entfernung) und so stark */
  mirage: { angle: [0.0105, 0.0052] as const, share: 0.7, from: [50, 100] as const },
  probes: { mac: 2, hoch: 4, max: 6 }[quality.name],
};

type F = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;
type V3 = THREE.Node<'vec3'>;
type V4 = THREE.Node<'vec4'>;

export class HeatHaze {
  private readonly noise: THREE.Texture;
  private readonly land: LandMap;
  private readonly risen = shared(0);

  constructor(land: LandMap, noise: THREE.Texture) {
    this.land = land;
    this.noise = noise;
  }

  update(dt: number): void {
    // Das Rauschen wiederholt sich, so bleibt die Zahl klein und genau.
    this.risen.value = (this.risen.value + dt * HEAT.rise) % 10;
  }

  /**
   * Wohin sich der Blick biegt: xy Versatz im Bild in Bildpunkten bei 1080 Zeilen, z Anteil der Luftspiegelung.
   * `far` ist die Entfernung der Fläche, beim Himmel beliebig groß.
   */
  bend(eye: V3, direction: V3, far: F): V3 {
    return Fn(() => {
      const result = vec3(0).toVar();
      const reach = far.min(HEAT.reach).toVar();
      // Steiler Blick läuft nur kurz durch die heiße Schicht.
      If(reach.greaterThan(HEAT.from[0]).and(direction.y.abs().lessThan(0.12)), () => {
        const [air, hot] = [float(0).toVar(), float(0).toVar()];
        for (let i = 0; i < HEAT.probes; i++) {
          const point = eye.add(direction.mul(reach.mul((i + 1) / HEAT.probes))) as unknown as V3;
          const land = this.land.at(point);
          air.addAssign(land.height.max(0).div(-HEAT.layer).exp());
          hot.addAssign(land.hot);
        }
        const heated = smoothstep(0.04, 0.3, hot.div(HEAT.probes)).toVar();
        const strength = air.div(HEAT.probes).mul(smoothstep(...HEAT.from, reach)).mul(heated.mul(1 - HEAT.cool).add(HEAT.cool)).mul(sunlight.heat).toVar();
        const across = direction.x.atan(direction.z);
        const spot = vec2(across, direction.y).mul(vec2(...HEAT.grain)).toVar();
        // Ohne die feinsten Stufen, sonst wird aus Schlieren Körnung.
        const look = (at: V2) => (texture(this.noise, at).level(float(2.5)) as unknown as V4).r.sub(0.5);
        // Zwei Lagen steigen verschieden schnell, sonst liefe ein festes Muster nach oben.
        const slow = look(spot.sub(vec2(0, this.risen)) as unknown as V2);
        const quick = look(spot.mul(2).add(vec2(0.37, this.risen.mul(-3))) as unknown as V2);
        const wave = vec2(slow.sub(quick), slow.add(quick)).mul(2).toVar();
        result.xy.assign(wave.mul(vec2(...HEAT.bend)).mul(strength));

        // Nur der Boden selbst spiegelt, nicht das Auto darauf.
        const end = this.land.at(eye.add(direction.mul(far.min(HEAT.reach))) as unknown as V3).height;
        const steep = direction.y.negate().add(wave.y.mul(0.004)).toVar();
        const grazing = smoothstep(...HEAT.mirage.angle, steep).mul(smoothstep(0, 0.0004, direction.y.negate()));
        result.z.assign(grazing.mul(smoothstep(...HEAT.mirage.from, far)).mul(smoothstep(0.6, 0.3, end)).mul(smoothstep(0.12, 0.34, hot.div(HEAT.probes))).mul(sunlight.heat).mul(HEAT.mirage.share));
      });
      return result;
    })() as unknown as V3;
  }
}
