import type * as THREE from 'three/webgpu';
import { mix, normalWorldGeometry, positionWorld, smoothstep, texture, uniform, vec3 } from 'three/tsl';

const WET = {
  /** Nasses dunkelt poröse Flächen auf diesen Anteil ab. */
  darken: 0.52,
  roughness: 0.42,
  puddle: { color: 0.42, roughness: 0.02, /** Abstand der Pfützen in Metern */ size: 5.3, /** Anteil des Bodens */ share: 0.3 },
};

/** 0 trocken bis 1 nach einem Schauer. Daylight setzt den Wert aus der Stimmung. */
export const wetness = uniform(0);

type F = THREE.Node<'float'>;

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
    slope: slope.mul(puddle.oneMinus()),
  };
}
