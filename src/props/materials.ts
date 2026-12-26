import * as THREE from 'three/webgpu';
import {
  Fn, If, attribute, cameraViewMatrix, cos, float, int, mix, normalLocal, normalView, positionGeometry, positionLocal, positionPrevious, positionView, sin, smoothstep,
  texture, time, uv, varying, vec2, vec3, vec4, vertexColor,
} from 'three/tsl';
import { poolCorner, type Corner } from './pool.ts';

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
/** Folien: ab welcher Glätte sie zum Rand hin dichter werden, und wie stark */
const FILM = { smooth: 0.25, rough: 0.42, rim: 0.6 };
const NORMAL_STRENGTH = 0.9;
/** Wasser in Becken: alles in `kit`, was glatter ist als `below`. Wellen je [Richtung x, z, Tempo, Neigung], Zahlen je Meter und Sekunde. */
const WATER = {
  below: 0.022,
  rough: 0.05,
  waves: [[5.1, 2.3, 1.1, 0.02], [-3.2, 6.4, 1.5, 0.016], [11.7, -8.3, 2.3, 0.012], [-15.1, -12.9, 2.9, 0.008]] as const,
  /** Lichtnetz auf dem Beckenboden */
  caustics: 0.2,
};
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

type Parts = Record<PartName, THREE.NodeMaterial>;

export interface PropMaterials {
  /** Für ganze Netze */
  byPart: Parts;
  /** Für die Päckchen aus pool.ts */
  pooled(pool: THREE.DataTexture): Parts;
  dispose(): void;
}

export async function loadPropMaterials(base = `${import.meta.env.BASE_URL}textures/props/`): Promise<PropMaterials> {
  const [own, scan] = await Promise.all([loadMaps(base, LAYER_SIZE.own), loadMaps(`${base}scan-`, LAYER_SIZE.scan)]);
  const made: THREE.NodeMaterial[] = [];
  const all = (corner: Corner): Parts =>
    Object.fromEntries(
      PART_NAMES.map((part) => {
        const material = createMaterial(part, part.startsWith('scan') ? scan : own, own.color, corner);
        made.push(material);
        return [part, material];
      }),
    ) as Parts;
  return {
    byPart: all(meshCorner()),
    pooled: (pool) => all(poolCorner(pool)),
    dispose() {
      for (const material of made) material.dispose();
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

/** Die Ecke eines gewöhnlichen Netzes */
function meshCorner(): Corner {
  const surface = attribute<'vec4'>('_mat', 'vec4');
  return {
    position: positionGeometry,
    normal: vec3(normalLocal),
    uv: uv(),
    color: vertexColor().rgb,
    layer: surface.x.mul(255),
    surface: surface.yzw,
  };
}

function createMaterial(part: PartName, maps: Maps, wearMap: THREE.Texture, corner: Corner): THREE.NodeMaterial {
  const material = part === 'car' ? new THREE.MeshPhysicalNodeMaterial() : new THREE.MeshStandardNodeMaterial();
  material.name = `Ausstattung ${part}`;

  const surface = varying(corner.surface);
  const layer = varying(corner.layer).add(0.5).toInt();
  const at = varying(corner.uv);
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
      corner.position.x.mul(shape.x),
      corner.position.y.mul(shape.z).add(corner.position.x.mul(shape.x).mul(shape.y)),
      corner.position.z.mul(shape.z),
    );
    normalLocal.assign(turn(corner.normal));
    const moved = turn(local).add(place.xyz);
    // Alles steht still: Für Bewegungsvektoren gilt dieselbe Lage wie im Bild davor.
    positionPrevious.assign(moved);
    return moved;
  })();

  const albedo = texture(maps.color, at).depth(layer);
  const detail = texture(maps.surface, at).depth(layer);
  const paint = part === 'veil' ? vec3(1) : mix(vec3(1), tint.mul(2), surface.z);
  const clean = varying(corner.color).mul(albedo.rgb).mul(2).mul(paint);

  // Gebrauchsspuren: Spritzschmutz am Fuß, Staub und Ausbleichen oben, Flecken überall.
  // Das Muster hängt an der Lage in der Welt, damit kein Exemplar dem anderen gleicht.
  const spot = varying(positionLocal.xyz);
  const height = varying(corner.position.y.mul(shape.z));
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
  material.roughnessNode = mix(surface.x.mul(detail.b).mul(2), float(0.95), foot.add(dust.mul(0.6)).mul(amount).clamp(0, 0.9)).clamp(0.04, 1);
  material.metalnessNode = surface.y;
  const slope = detail.rg.mul(2).sub(1);
  material.normalNode = bumped(vec3(slope.mul(NORMAL_STRENGTH), float(1).sub(slope.dot(slope)).max(0.05).sqrt()), at);
  if (part === 'kit') addWater(material, surface.x, clean, spot);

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
    // Glatte Folie spiegelt zum Rand hin und deckt dort mehr als ein rauer Draht.
    const facing = positionView.normalize().dot(normalView).abs();
    const rim = facing.oneMinus().pow(3).mul(smoothstep(FILM.rough, FILM.smooth, surface.x)).mul(FILM.rim);
    material.opacityNode = mix(albedo.a.mul(VEIL_BOOST).min(1).mul(surface.z), 1, rim);
  }
  if (material instanceof THREE.MeshPhysicalNodeMaterial) {
    material.clearcoat = CLEARCOAT.strength;
    material.clearcoatRoughness = CLEARCOAT.roughness;
  }
  return material;
}

/** Macht aus den glattesten Flächen des Materials Wasser: kein Staub, kleine Wellen, ein wanderndes Lichtnetz. */
function addWater(material: THREE.MeshStandardNodeMaterial, rough: THREE.Node<'float'>, clean: THREE.Node<'vec3'>, spot: THREE.Node<'vec3'>): void {
  const { colorNode, roughnessNode, normalNode } = material;
  const water = rough.lessThan(WATER.below);
  const phase = (k: number) => {
    const [x, z, speed] = WATER.waves[k]!;
    return spot.x.mul(x).add(spot.z.mul(z)).add(time.mul(speed));
  };
  material.colorNode = Fn(() => {
    const color = vec4(colorNode as THREE.Node<'vec4'>).toVar();
    If(water, () => {
      const net = sin(phase(0).add(sin(phase(2)))).add(sin(phase(1).add(sin(phase(3))))).abs().oneMinus().max(0).pow(3);
      color.rgb.assign(clean.mul(net.mul(WATER.caustics).add(1 - WATER.caustics / 4)));
    });
    return color;
  })();
  material.roughnessNode = water.select(float(WATER.rough), roughnessNode as THREE.Node<'float'>);
  material.normalNode = Fn(() => {
    const normal = vec3(normalNode as THREE.Node<'vec3'>).toVar();
    If(water, () => {
      const lean = vec2(0).toVar();
      WATER.waves.forEach(([x, z, , tilt], k) => lean.addAssign(vec2(x, z).normalize().mul(cos(phase(k)).mul(tilt))));
      normal.assign(cameraViewMatrix.mul(vec4(lean.x.negate(), 1, lean.y.negate(), 0)).xyz.normalize());
    });
    return normal;
  })();
}

/** Wie normalMap von three.js, das die Bildkoordinaten nur aus einem Attribut des Netzes nimmt. */
function bumped(bump: THREE.Node<'vec3'>, at: THREE.Node<'vec2'>): THREE.Node<'vec3'> {
  const n = normalView;
  const [q0, q1, s0, s1] = [positionView.dFdx(), positionView.dFdy(), at.dFdx(), at.dFdy()];
  const [across, along] = [q1.cross(n), n.cross(q0)];
  const t = across.mul(s0.x).add(along.mul(s1.x));
  const b = across.mul(s0.y).add(along.mul(s1.y));
  const scale = t.dot(t).max(b.dot(b)).max(1e-20).inverseSqrt();
  return t.mul(bump.x).add(b.mul(bump.y)).mul(scale).add(n.mul(bump.z)).normalize();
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
