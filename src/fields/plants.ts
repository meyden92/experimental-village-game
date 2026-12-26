import * as THREE from 'three/webgpu';
import type { Crop } from './data.ts';

/** Modelle aus tools/fields/plants.py */
export interface FieldPlants {
  atlas: THREE.Texture;
  /** Je Modell die Attribute position, normal, uv und shade */
  parts: ReadonlyMap<string, THREE.BufferGeometry>;
  /** Mittlere Farbe der oberen Pflanzenhälfte, linear */
  colors: Record<Crop, readonly number[]>;
}

const ROOT = `${import.meta.env.BASE_URL}fields/`;
let shared: Promise<FieldPlants> | null = null;

export function loadPlants(): Promise<FieldPlants> {
  return (shared ??= load());
}

async function get(name: string): Promise<Response> {
  const response = await fetch(ROOT + name);
  if (!response.ok) throw new Error(`fields/${name}: ${response.status}`);
  return response;
}

async function load(): Promise<FieldPlants> {
  const [head, bin, image] = await Promise.all([
    get('plants.json').then((r) => r.json() as Promise<{ parts: Record<string, { offset: number; vertices: number; indices: number }>; colors: FieldPlants['colors'] }>),
    get('plants.bin').then((r) => r.arrayBuffer()),
    get('plants.webp').then(async (r) => createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })),
  ]);
  const atlas = new THREE.Texture(image);
  Object.assign(atlas, { colorSpace: THREE.SRGBColorSpace, flipY: false, anisotropy: 4, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, needsUpdate: true });
  const parts = new Map<string, THREE.BufferGeometry>();
  for (const [name, { offset, vertices, indices }] of Object.entries(head.parts)) {
    const geometry = new THREE.BufferGeometry();
    let at = offset;
    for (const [attribute, size] of [['position', 3], ['normal', 3], ['uv', 2], ['shade', 1]] as const) {
      geometry.setAttribute(attribute, new THREE.BufferAttribute(new Float32Array(bin, at, vertices * size), size));
      at += vertices * size * 4;
    }
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(bin, at, indices), 1));
    parts.set(name, geometry);
  }
  return { atlas, parts, colors: head.colors };
}
