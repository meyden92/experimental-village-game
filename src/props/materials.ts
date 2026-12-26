import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cos, float, int, mix, normalLocal, normalMap, positionGeometry, positionLocal, positionPrevious, sin, smoothstep,
  texture, uv, varying, vec2, vec3, vec4, vertexColor,
} from 'three/tsl';

/**
 * Ein Materialsatz für alle Teile. Farbe, Rauheit, Metall und Texturebene stehen in den Ecken,
 * Lage und Einfärbung je Exemplar in `propA` bis `propC`. So reichen vier Shader für alles.
 */
export const PART_NAMES = ['kit', 'cut', 'veil', 'car', 'scan', 'scancut'] as const;
export type PartName = (typeof PART_NAMES)[number];

const SHEET_COLUMNS = 4;
/** Kante der Ebenen: eigene kachelnde Bilder klein, die Bilder der Poly-Haven-Modelle groß. */
const LAYER_SIZE = { own: 512, scan: 1024 };
const CLEARCOAT = { strength: 1, roughness: 0.04 };
/** Drähte sind schmaler als ein Bildpunkt und verschwänden sonst in der Ferne. */
const VEIL_BOOST = 1.25;
const NORMAL_STRENGTH = 0.9;
/** Gebrauchsspuren. Farben als Rückstrahlwerte, Muster je Meter; `layer` ist die fleckige Metall-Ebene. */
const WEAR = {
  layer: 3,
  coarse: 0.9,
  fine: 4.3,
  footHeight: 0.2,
  dirt: [0.115, 0.088, 0.06] as const,
  dust: [0.36, 0.32, 0.26] as const,
  amount: { kit: 1, cut: 0, veil: 0.1, car: 0.3, scan: 0.45, scancut: 0 },
};

export interface PropMaterials {
  byPart: Record<PartName, THREE.NodeMaterial>;
  dispose(): void;
}

export async function loadPropMaterials(base = `${import.meta.env.BASE_URL}textures/props/`): Promise<PropMaterials> {
  const [own, scan] = await Promise.all([loadMaps(base, LAYER_SIZE.own), loadMaps(`${base}scan-`, LAYER_SIZE.scan)]);
  const byPart = Object.fromEntries(
    PART_NAMES.map((part) => [part, createMaterial(part, part.startsWith('scan') ? scan : own, own.color)]),
  ) as Record<PartName, THREE.NodeMaterial>;
  return {
    byPart,
    dispose() {
      for (const material of Object.values(byPart)) material.dispose();
      for (const map of [own.color, own.surface, scan.color, scan.surface]) map.dispose();
    },
  };
}

interface Maps {
  color: THREE.Texture;
  surface: THREE.Texture;
}

async function loadMaps(base: string, size: number): Promise<Maps> {
  const [color, alpha, normal] = await Promise.all(
    ['color', 'alpha', 'normal'].map((name) => loadPixels(`${base}${name}.webp`)),
  );
  // Deckung kommt aus einem eigenen Bild, weil WebP Farben unter durchsichtigen Stellen verwirft.
  for (let i = 0; i < color!.data.length; i += 4) color!.data[i + 3] = alpha!.data[i]!;
  return { color: arrayTexture(color!, size, THREE.SRGBColorSpace), surface: arrayTexture(normal!, size, THREE.NoColorSpace) };
}

function createMaterial(part: PartName, maps: Maps, wearMap: THREE.Texture): THREE.NodeMaterial {
  const material = part === 'car' ? new THREE.MeshPhysicalNodeMaterial() : new THREE.MeshStandardNodeMaterial();
  material.name = `Ausstattung ${part}`;

  // Ecken: Ebene, Rauheit, Metall, Einfärbbarkeit
  const surface = varying(attribute<'vec4'>('_mat', 'vec4'));
  const layer = varying(attribute<'vec4'>('_mat', 'vec4').x.mul(255)).add(0.5).toInt();
  // Exemplar: Ort und Drehung; Streckung, Steigung, Maßstab; Farbe
  const place = attribute<'vec4'>('propA', 'vec4');
  const shape = attribute<'vec4'>('propB', 'vec4');
  const tint = varying(attribute<'vec4'>('propC', 'vec4').rgb);

  material.positionNode = Fn(() => {
    const c = cos(place.w);
    const s = sin(place.w);
    const turn = (v: THREE.Node<'vec3'>) =>
      vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
    const local = vec3(
      positionGeometry.x.mul(shape.x),
      positionGeometry.y.mul(shape.z).add(positionGeometry.x.mul(shape.x).mul(shape.y)),
      positionGeometry.z.mul(shape.z),
    );
    normalLocal.assign(turn(vec3(normalLocal)));
    const moved = turn(local).add(place.xyz);
    // Alles steht still: Für Bewegungsvektoren gilt dieselbe Lage wie im Bild davor.
    positionPrevious.assign(moved);
    return moved;
  })();

  const albedo = texture(maps.color, uv()).depth(layer);
  const detail = texture(maps.surface, uv()).depth(layer);
  const paint = part === 'veil' ? vec3(1) : mix(vec3(1), tint.mul(2), surface.w);
  const clean = vertexColor().rgb.mul(albedo.rgb).mul(2).mul(paint);

  // Gebrauchsspuren: Spritzschmutz am Fuß, Staub und Ausbleichen oben, Flecken überall.
  // Das Muster hängt an der Lage in der Welt, damit kein Exemplar dem anderen gleicht.
  const spot = varying(positionLocal.xyz);
  const height = varying(positionGeometry.y.mul(shape.z));
  const up = varying(normalLocal.y);
  const flat = vec2(spot.x.add(spot.z), spot.y.add(spot.z.sub(spot.x).mul(0.5)));
  const coarse = texture(wearMap, flat.mul(WEAR.coarse)).depth(int(WEAR.layer)).r;
  const fine = texture(wearMap, flat.mul(WEAR.fine)).depth(int(WEAR.layer)).r;
  const blotch = smoothstep(0.38, 0.9, coarse.mul(0.65).add(fine.mul(0.35)));
  const amount = WEAR.amount[part];
  const foot = smoothstep(WEAR.footHeight, 0, height.add(blotch.sub(0.5).mul(0.16))).mul(blotch.mul(0.7).add(0.45));
  const dust = smoothstep(0.35, 0.95, up).mul(blotch.mul(0.5).add(0.25));
  const stain = blotch.mul(0.5).add(0.62);
  const worn = mix(mix(clean.mul(mix(float(1), stain, amount)), vec3(...WEAR.dust), dust.mul(amount * 0.42)), vec3(...WEAR.dirt), foot.mul(amount * 0.65).clamp(0, 0.85));
  material.colorNode = vec4(worn, 1);
  material.roughnessNode = mix(surface.y.mul(detail.b).mul(2), float(0.95), foot.add(dust.mul(0.6)).mul(amount).clamp(0, 0.9)).clamp(0.04, 1);
  material.metalnessNode = surface.z;
  const slope = detail.rg.mul(2).sub(1);
  const bump = vec3(slope, float(1).sub(slope.dot(slope)).max(0.05).sqrt());
  material.normalNode = normalMap(bump.mul(0.5).add(0.5), float(NORMAL_STRENGTH));

  if (part === 'cut' || part === 'scancut') {
    material.side = THREE.DoubleSide;
    material.opacityNode = albedo.a;
    material.alphaTest = 0.4;
  }
  if (part === 'veil') {
    material.side = THREE.DoubleSide;
    material.transparent = true;
    material.forceSinglePass = true;
    material.depthWrite = false;
    material.opacityNode = albedo.a.mul(VEIL_BOOST).min(1).mul(surface.w);
  }
  if (material instanceof THREE.MeshPhysicalNodeMaterial) {
    material.clearcoat = CLEARCOAT.strength;
    material.clearcoatRoughness = CLEARCOAT.roughness;
  }
  return material;
}

async function loadPixels(url: string): Promise<ImageData> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return context.getImageData(0, 0, context.canvas.width, context.canvas.height);
}

/** Schneidet ein Blatt in die Ebenen einer Array-Textur. */
function arrayTexture({ data, width, height }: ImageData, size: number, colorSpace: THREE.ColorSpace): THREE.DataArrayTexture {
  const layers = (width / size) * (height / size);
  const row = size * 4;
  const out = new Uint8Array(layers * size * row);
  for (let layer = 0; layer < layers; layer++) {
    const left = (layer % SHEET_COLUMNS) * row;
    const top = Math.floor(layer / SHEET_COLUMNS) * size;
    for (let y = 0; y < size; y++) {
      const from = (top + y) * width * 4 + left;
      out.set(data.subarray(from, from + row), (layer * size + y) * row);
    }
  }
  const map = new THREE.DataArrayTexture(out, size, size, layers);
  map.colorSpace = colorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}
