import type * as THREE from 'three/webgpu';
import { Fn, If, float, fract, hash, mix, normalWorldGeometry, positionWorld, smoothstep, texture, time, uniform, vec2, vec3 } from 'three/tsl';
import { air } from '../weather/air.ts';

const WET = {
  /** Nasses dunkelt poröse Flächen auf diesen Anteil ab. */
  darken: 0.52,
  roughness: 0.42,
  puddle: { color: 0.42, roughness: 0.02, /** Abstand der Pfützen in Metern */ size: 5.3, /** Anteil des Bodens */ share: 0.3 },
};

/** 0 trocken bis 1 nach einem Schauer. Daylight setzt den Wert aus der Stimmung. */
export const wetness = uniform(0);

type F = THREE.Node<'float'>;

/** Ringe, die Tropfen in Pfützen schlagen: Kantenlänge einer Zelle mit einem Tropfen in m, Einschläge je Sekunde */
const RINGS = [{ cell: 0.31, rate: 1.3 }, { cell: 0.19, rate: 1.7 }] as const;

/** Neigung der Wasseroberfläche durch fallende Tropfen */
export const raindrops = (at: THREE.Node<'vec2'>): THREE.Node<'vec2'> =>
  Fn(() => {
    const slope = vec2(0).toVar();
    If(air.rain.greaterThan(0.02), () => {
      for (const [i, { cell, rate }] of RINGS.entries()) {
        const place = at.div(cell).add(i * 0.37).toVar();
        const square = place.floor().toVar();
        const seed = hash(square.x.add(8192).add(square.y.add(8192).mul(16384)).add(i * 7)).toVar();
        const beat = time.mul(rate).add(seed.mul(17)).toVar();
        const phase = fract(beat).toVar();
        // Jeder Tropfen fällt woanders hin.
        const turn = hash(beat.floor().add(seed.mul(4096))).toVar();
        const away = fract(place).sub(vec2(turn.mul(0.5).add(0.25), fract(turn.mul(7)).mul(0.5).add(0.25))).toVar();
        const far = away.length().toVar();
        const wave = far.sub(phase.mul(0.42)).toVar();
        const ring = wave.mul(64).sin().mul(wave.mul(wave).mul(-420).exp()).mul(phase.oneMinus().pow(1.5)).mul(smoothstep(0.5, 0.36, far));
        slope.addAssign(away.div(far.max(0.01)).mul(ring).mul(turn.lessThan(air.rain.mul(1.1)).select(float(0.34), float(0))));
      }
    });
    return slope;
  })();

export interface GroundSurface {
  color: THREE.Node<'vec3'>;
  roughness: F;
  slope: THREE.Node<'vec2'>;
}

/**
 * Macht eine Bodenfläche nass. `noise` ist ein kachelbares Rauschen, `low` steht für Mulden:
 * Dort sammelt sich Wasser, bei gutem Wetter ändert sich nichts.
 */
export function soak({ color, roughness, slope }: GroundSurface, noise: THREE.Texture): GroundSurface {
  const at = positionWorld.xz.div(WET.puddle.size);
  const broad = texture(noise, at.div(2.7)).g;
  const small = texture(noise, at).r;
  const { share } = WET.puddle;
  const level = broad.mul(0.65).add(small.mul(0.35)).add(slope.length().mul(-0.12));
  const flat = smoothstep(0.985, 0.998, normalWorldGeometry.y);
  const puddle = smoothstep(1 - share - 0.18, 1 - share - 0.12, level.add(wetness.sub(1).mul(0.5))).mul(flat).toVar();
  const damp = smoothstep(0, 0.6, wetness.mul(level.mul(0.6).add(0.7))).toVar();
  const wetColor = color.mul(mix(vec3(1), vec3(WET.darken), damp));
  return {
    color: mix(wetColor, color.mul(WET.puddle.color), puddle),
    roughness: mix(mix(roughness, roughness.mul(WET.roughness), damp), WET.puddle.roughness, puddle) as F,
    slope: slope.mul(puddle.oneMinus()).add(raindrops(positionWorld.xz).mul(puddle)),
  };
}
