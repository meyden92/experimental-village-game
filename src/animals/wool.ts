import * as THREE from 'three/webgpu';
import {
  attribute, diffuseColor, float, Fn, instanceIndex, mix, mrt, normalGeometry, normalLocal, normalView, positionGeometry, positionLocal,
  positionPrevious, positionView, positionViewDirection, smoothstep, texture, varying, vec2,
} from 'three/tsl';
import { quality } from '../core/quality.ts';

export const WOOL = {
  /** Höhe der Wolle über dem gebauten Modell (m) */
  height: 0.016,
  /** Zahl der Schichten ganz nah und an der Grenze */
  shells: { near: { mac: 10, hoch: 16, max: 24 }[quality.name], far: 5 },
  /** Bis hierher (m) steht Wolle ab, davor verblasst sie. */
  reach: 7 * quality.detail,
  /** Kantenlänge (m) der Wolltextur für Fasern und für Locken */
  tile: { fibres: 0.085, curls: 0.31 },
  /** Helligkeit am Ansatz und an der Spitze */
  shade: { root: 0.72, tip: 1.15 },
  /** Licht, das am Umriss durch die Wolle fällt, von hinten und von der Seite */
  glow: { behind: 0.9, side: 0.2 },
};

const TILE = 256;
/** Diese Knochen tragen kurze Haare statt Wolle. */
const SMOOTH = /^(head|ear|jaw|tibia|cannon|hoof|radius)/;
/** Auf der Stirn wächst ein Schopf ab dieser Höhe (m, im ruhenden Modell). */
const FORELOCK = { from: 0.825, full: 0.855 };

/** Wolle lässt am Umriss Licht durch, im Schatten leuchtet nichts. */
class WoolLightingModel extends THREE.PhysicalLightingModel {
  direct(data: Parameters<THREE.PhysicalLightingModel['direct']>[0], builder: THREE.NodeBuilder): void {
    super.direct(data, builder);
    const { lightDirection, lightColor, reflectedLight } = data as unknown as {
      lightDirection: THREE.Node<'vec3'>; lightColor: THREE.Node<'vec3'>; reflectedLight: { directDiffuse: THREE.Node<'vec3'> };
    };
    const rim = float(1).sub(normalView.dot(positionViewDirection).abs()).pow(2.2);
    const against = positionViewDirection.dot(lightDirection).negate().clamp().pow(2);
    const share = rim.mul(mix(float(WOOL.glow.side), float(WOOL.glow.behind), against)).div(Math.PI);
    reflectedLight.directDiffuse.addAssign(lightColor.mul(diffuseColor.rgb).mul(share));
  }
}

/** Kachelbar. R: Nähe zur Mitte einer Faser, G: ihre Länge, B: ihre Helligkeit */
function fibreTexture(): THREE.DataTexture {
  const cells = 30;
  const cell = TILE / cells;
  let seed = 11;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const fibres = Array.from({ length: cells * cells }, (_, i) => ({
    x: ((i % cells) + random()) * cell, y: (Math.floor(i / cells) + random()) * cell, length: 0.35 + 0.65 * random(), tone: random(),
  }));
  const data = new Uint8Array(TILE * TILE * 4).fill(255);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      let best = Infinity;
      let found = fibres[0]!;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const fibre = fibres[((Math.floor(y / cell) + j + cells) % cells) * cells + ((Math.floor(x / cell) + i + cells) % cells)]!;
          const dx = Math.abs(fibre.x - x - 0.5);
          const dy = Math.abs(fibre.y - y - 0.5);
          const d = Math.hypot(Math.min(dx, TILE - dx), Math.min(dy, TILE - dy));
          if (d < best) [best, found] = [d, fibre];
        }
      }
      data.set([255 * Math.max(0, 1 - best / (cell * 0.8)), 255 * found.length, 255 * found.tone], (y * TILE + x) * 4);
    }
  }
  const map = new THREE.DataTexture(data, TILE, TILE);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 4;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** Schreibt je Eckpunkt, wie viel Wolle dort steht: 0 an Gesicht, Ohren und Beinen, 1 am Rumpf. */
export function growWool(mesh: THREE.SkinnedMesh): void {
  const { geometry, skeleton } = mesh;
  const { smoothstep } = THREE.MathUtils;
  const positions = geometry.getAttribute('position');
  const head = skeleton.bones.findIndex(({ name }) => name === 'head');
  const joints = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  const woolly = skeleton.bones.map(({ name }) => (SMOOTH.test(name) ? 0 : 1));
  const wool = new Float32Array(joints.count);
  for (let i = 0; i < wool.length; i++) {
    for (let k = 0; k < 4; k++) wool[i]! += weights.getComponent(i, k) * woolly[joints.getComponent(i, k)]!;
    wool[i] = smoothstep(wool[i]!, 0.2, 1);
    const onHead = Array.from({ length: 4 }, (_, k) => (joints.getComponent(i, k) === head ? weights.getComponent(i, k) : 0)).reduce((a, b) => a + b);
    if (onHead > 0.5) wool[i] = Math.max(wool[i]!, 0.8 * smoothstep(positions.getY(i), FORELOCK.from, FORELOCK.full));
  }
  geometry.setAttribute('wool', new THREE.BufferAttribute(wool, 1));
}

export interface WoolMaps {
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
}

function woolBase(maps: WoolMaps): THREE.MeshStandardNodeMaterial {
  // Wolle glänzt nicht, deshalb kein Metall aus der Vorlage.
  const material = new THREE.MeshStandardNodeMaterial({ ...maps, roughness: 1, metalness: 0 });
  material.setupLightingModel = () => new WoolLightingModel();
  return material;
}

export interface Wool {
  skin: THREE.MeshStandardNodeMaterial;
  /** Schichten abstehender Wolle, eine je Instanz, Instanz 0 außen. Ihre Zahl steht in `shellCount`. */
  shells: THREE.MeshStandardNodeMaterial;
  dispose(): void;
}

/** 1 ganz nah, 0 an der Grenze */
const nearness = (distance: number) => THREE.MathUtils.clamp(1 - distance / WOOL.reach, 0, 1);
export const shellCount = (distance: number): number =>
  distance >= WOOL.reach ? 0 : Math.round(THREE.MathUtils.lerp(WOOL.shells.far, WOOL.shells.near, nearness(distance)));

export function woolMaterials(maps: WoolMaps, layers: THREE.Node<'float'>): Wool {
  const fibres = fibreTexture();
  const skin = woolBase(maps);
  const shells = woolBase(maps);

  const amount = attribute<'float'>('wool', 'float');
  const height = float(1).sub(float(instanceIndex).div(layers));
  const h = varying(height, 'woolHeight');
  const here = varying(amount, 'woolAmount');
  const away = varying(positionView.z.negate(), 'woolAway');
  shells.positionNode = Fn(() => {
    // Beide Bilder gleich verschieben, sonst zieht das zeitliche Hochskalieren Schlieren.
    const shift = normalLocal.mul(height.mul(amount).mul(WOOL.height)).toVar();
    positionPrevious.addAssign(shift);
    return positionLocal.add(shift);
  })();

  // Die Textur liegt je nach Ausrichtung von oben, vorn oder der Seite auf dem ruhenden Tier: Die UV-Inseln sind verschieden groß.
  const facing = normalGeometry.abs();
  const at = varying(positionGeometry, 'woolAt');
  const side = varying(facing, 'woolSide');
  const flat = side.y.greaterThan(side.x.max(side.z)).select(at.xz, side.x.greaterThan(side.z).select(at.zy, at.xy)) as unknown as THREE.Node<'vec2'>;
  const curl = texture(fibres, flat.div(WOOL.tile.curls)) as unknown as THREE.Node<'vec4'>;
  const fibre = texture(fibres, flat.add(curl.rg.mul(0.006)).div(WOOL.tile.fibres)) as unknown as THREE.Node<'vec4'>;
  const fade = smoothstep(WOOL.reach, WOOL.reach * 0.6, away);
  const reach = fibre.g.mul(mix(float(0.45), float(1.15), curl.r)).mul(fade).clamp(0.001, 1);
  const rest = h.div(reach);
  shells.maskNode = here.greaterThan(0.05).and(rest.lessThan(1)).and(fibre.r.greaterThan(rest.mul(rest).mul(0.7).add(0.1)));

  const calm = smoothstep(2, 5, away);
  const depth = mix(mix(float(WOOL.shade.root), float(WOOL.shade.tip), smoothstep(0, 0.8, h)), float(1), calm.mul(0.7));
  const tone = fibre.b.sub(0.5).mul(0.22).mul(calm.oneMinus()).add(1);
  shells.colorNode = (texture(maps.map!) as unknown as THREE.Node<'vec4'>).rgb.mul(depth).mul(tone);
  // Als indirektes Licht gemeldet: Sonst fänden die Kontaktschatten an jeder Faser eine Kante und machten die Wolle dunkelgrau.
  shells.mrtNode = mrt({ share: vec2(0.9, 0) });

  return {
    skin, shells,
    dispose() {
      fibres.dispose();
      skin.dispose();
      shells.dispose();
    },
  };
}
