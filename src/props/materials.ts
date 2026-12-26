import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cos, float, mix, normalLocal, normalMap, positionGeometry, positionPrevious, sin, texture, uv, varying,
  vec3, vec4, vertexColor,
} from 'three/tsl';

/**
 * Ein Materialsatz für alle Teile. Farbe, Rauheit, Metall und Texturebene stehen in den Ecken,
 * Lage und Einfärbung je Exemplar in `propA` bis `propC`. So reichen vier Shader für alles.
 */
export const PART_NAMES = ['kit', 'cut', 'veil', 'car'] as const;
export type PartName = (typeof PART_NAMES)[number];

const SHEET_COLUMNS = 4;
const LAYER_SIZE = 512;
const CLEARCOAT = { strength: 1, roughness: 0.04 };
const NORMAL_STRENGTH = 0.9;

export interface PropMaterials {
  byPart: Record<PartName, THREE.NodeMaterial>;
  dispose(): void;
}

export async function loadPropMaterials(base = `${import.meta.env.BASE_URL}textures/props/`): Promise<PropMaterials> {
  const [color, alpha, normal] = await Promise.all(
    ['color', 'alpha', 'normal'].map((name) => loadPixels(`${base}${name}.webp`)),
  );
  // Deckung kommt aus einem eigenen Bild, weil WebP Farben unter durchsichtigen Stellen verwirft.
  for (let i = 0; i < color!.data.length; i += 4) color!.data[i + 3] = alpha!.data[i]!;
  const colorMap = arrayTexture(color!, THREE.SRGBColorSpace);
  const surfaceMap = arrayTexture(normal!, THREE.NoColorSpace);
  const byPart = Object.fromEntries(
    PART_NAMES.map((part) => [part, createMaterial(part, colorMap, surfaceMap)]),
  ) as Record<PartName, THREE.NodeMaterial>;
  return {
    byPart,
    dispose() {
      for (const material of Object.values(byPart)) material.dispose();
      colorMap.dispose();
      surfaceMap.dispose();
    },
  };
}

function createMaterial(part: PartName, colorMap: THREE.Texture, surfaceMap: THREE.Texture): THREE.NodeMaterial {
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

  const albedo = texture(colorMap, uv()).depth(layer);
  const detail = texture(surfaceMap, uv()).depth(layer);
  const paint = part === 'veil' ? vec3(1) : mix(vec3(1), tint.mul(2), surface.w);
  material.colorNode = vec4(vertexColor().rgb.mul(albedo.rgb).mul(2).mul(paint), 1);
  material.roughnessNode = surface.y.mul(detail.b).mul(2).clamp(0.04, 1);
  material.metalnessNode = surface.z;
  const slope = detail.rg.mul(2).sub(1);
  const bump = vec3(slope, float(1).sub(slope.dot(slope)).max(0.05).sqrt());
  material.normalNode = normalMap(bump.mul(0.5).add(0.5), float(NORMAL_STRENGTH));

  if (part === 'cut') {
    material.side = THREE.DoubleSide;
    material.opacityNode = albedo.a;
    material.alphaTest = 0.4;
  }
  if (part === 'veil') {
    material.side = THREE.DoubleSide;
    material.transparent = true;
    material.depthWrite = false;
    material.opacityNode = albedo.a.mul(surface.w);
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

/** Schneidet ein Blatt aus 512er-Kacheln in die Ebenen einer Array-Textur. */
function arrayTexture({ data, width, height }: ImageData, colorSpace: THREE.ColorSpace): THREE.DataArrayTexture {
  const layers = (width / LAYER_SIZE) * (height / LAYER_SIZE);
  const row = LAYER_SIZE * 4;
  const out = new Uint8Array(layers * LAYER_SIZE * row);
  for (let layer = 0; layer < layers; layer++) {
    const left = (layer % SHEET_COLUMNS) * row;
    const top = Math.floor(layer / SHEET_COLUMNS) * LAYER_SIZE;
    for (let y = 0; y < LAYER_SIZE; y++) {
      const from = (top + y) * width * 4 + left;
      out.set(data.subarray(from, from + row), (layer * LAYER_SIZE + y) * row);
    }
  }
  const map = new THREE.DataArrayTexture(out, LAYER_SIZE, LAYER_SIZE, layers);
  map.colorSpace = colorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}
