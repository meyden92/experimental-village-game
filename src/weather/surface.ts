import * as THREE from 'three/webgpu';
import {
  Fn, If, diffuseColor, diffuseContribution, float, fract, hash, metalness, mix, normalWorld, positionWorld, roughness, smoothstep, specularColorBlended, vec2, vec3,
} from 'three/tsl';
import { wetness } from '../sky/wetness.ts';
import { air } from './air.ts';

/**
 * Schnee und Nässe auf allem, was in der Welt steht. Jedes beleuchtete Material bekommt sie nach seiner eigenen
 * Farbe und Rauheit, ohne davon zu wissen. Bei trockenem Wetter kostet es zwei Vergleiche je Bildpunkt.
 *
 * `material.userData.weather = false` nimmt ein Material aus, etwa die Katze und das Wasser. `userData.soaked` heißt,
 * dass `soak()` es schon nass macht.
 */
export const SNOW = { color: [0.74, 0.79, 0.86] as const, roughness: 0.78 };
/** So viel dunkler und glatter wird, worauf Regen steht oder läuft */
const WET = { darken: 0.3, smooth: 0.55, least: 0.16 };

type F = THREE.Node<'float'>;

/** Weiches Rauschen von 0 bis 1 ohne Textur, denn viele Materialien haben keine mehr frei. */
function patches(at: THREE.Node<'vec2'>): F {
  const cell = at.floor().toVar();
  const inner = fract(at).toVar();
  const s = inner.mul(inner).mul(inner.mul(-2).add(3)).toVar();
  const corner = (x: number, y: number) => {
    const c = cell.add(vec2(x, y)).toVar();
    return hash(c.x.add(4096).add(c.y.add(4096).mul(8192)));
  };
  return mix(mix(corner(0, 0), corner(1, 0), s.x), mix(corner(0, 1), corner(1, 1), s.x), s.y);
}

function weathered(open: F, soaked: boolean): void {
  Fn(() => {
    const up = normalWorld.y;
    if (!soaked) {
      If(wetness.greaterThan(0.2), () => {
        const damp = smoothstep(0.2, 1, wetness).mul(smoothstep(0.2, 0.7, open)).mul(smoothstep(-0.35, 0.7, up)).toVar();
        diffuseContribution.mulAssign(damp.mul(WET.darken).oneMinus());
        diffuseColor.rgb.mulAssign(damp.mul(WET.darken).oneMinus());
        roughness.assign(mix(roughness, roughness.mul(WET.smooth).max(WET.least).min(roughness), damp));
      });
    }
    If(air.white.greaterThan(0), () => {
      const flat = positionWorld.xz;
      const drift = patches(flat.mul(0.55)).mul(0.6).add(patches(flat.mul(3.1)).mul(0.28)).add(patches(flat.mul(17)).mul(0.12)).toVar();
      // Zuerst liegt er auf flachen Stellen in Flecken, zuletzt auch auf steilen Dächern.
      const lies = up.mul(0.9).add(drift.mul(0.5)).add(air.white.mul(0.95)).sub(1.42);
      const cover = smoothstep(0, 0.22, lies).mul(smoothstep(0.35, 0.65, open.add(drift.sub(0.5).mul(0.2)))).toVar();
      const snow = vec3(...SNOW.color).mul(drift.mul(0.3).add(0.8));
      diffuseColor.rgb.assign(mix(diffuseColor.rgb, snow, cover));
      diffuseContribution.assign(mix(diffuseContribution, snow, cover));
      specularColorBlended.assign(mix(specularColorBlended, vec3(0.02), cover));
      metalness.assign(mix(metalness, float(0), cover));
      roughness.assign(mix(roughness, float(SNOW.roughness), cover));
    });
  }, 'void')();
}

interface Variants {
  setupVariants(this: THREE.NodeMaterial, builder: THREE.NodeBuilder): void;
}

let installed = false;

/** Einmal vor dem ersten Bild. Greift auch bei Unterklassen, die `setupVariants` der Basis aufrufen. */
export function installSurfaceWeather(): void {
  if (installed) return;
  installed = true;
  const base = THREE.MeshStandardNodeMaterial.prototype as unknown as Variants;
  const original = base.setupVariants;
  base.setupVariants = function (builder) {
    original.call(this, builder);
    if (this.userData.weather === false || this.transparent) return;
    const { ao } = (builder as unknown as { context: { ao?: F } }).context;
    weathered(ao ? float(ao) : float(1), this.userData.soaked === true);
  };
}

/** Nimmt alles unter einem Objekt vom Wetter aus. */
export function shelter(object: THREE.Object3D): void {
  object.traverse((child) => {
    const { material } = child as THREE.Mesh;
    for (const one of Array.isArray(material) ? material : material ? [material] : []) one.userData.weather = false;
  });
}
