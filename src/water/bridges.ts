import * as THREE from 'three/webgpu';
import { attribute, float, int, mix, normalWorld, positionWorld, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import type { App, System } from '../core/app.ts';
import { groundTextures, layerIndex, TEXTURE_MEAN } from '../ground/textures.ts';
import data from './crossings.json' with { type: 'json' };

/** Einfahrt oder Weg über einen Graben, gefunden von tools/water/crossings.ts */
export interface Crossing {
  /** Mitte auf dem Graben, x und z */
  at: [number, number];
  /** Richtung des Grabens */
  along: [number, number];
  /** Halbe Breite der Fahrbahn */
  half: number;
  /** Abstand der Böschungskanten von der Mitte; rechts liegt bei (-uz, ux) */
  left: number;
  right: number;
  /** Boden an den vier Ecken: links vorn und hinten, rechts vorn und hinten, in Richtung des Grabens */
  heights: [number, number, number, number];
  asphalt?: true;
}

/** Eine schlichte Betonplatte mit zwei Randbalken, in Metern */
const PLATE = { above: 0.045, thick: 0.26, rests: 0.1 };
const BEAM = { wide: 0.24, high: 0.13, deep: 0.36 };
/** Linear */
const COLOR = { concrete: [0.3, 0.29, 0.265], asphalt: [0.115, 0.115, 0.115], damp: [0.1, 0.105, 0.08] } as const;
/** Meter je Bild */
const TEXTURE = 1.8;

/** Brücken über die Gräben. Alle zusammen sind ein Netz mit wenigen tausend Dreiecken. */
export async function bridges(app: App): Promise<System> {
  const { color } = await groundTextures();
  const crossings = data as unknown as Crossing[];
  const material = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  material.name = 'Brücken';
  const side = normalWorld.abs();
  // Von oben, von Osten und von Süden aufgelegt, je nachdem, wohin die Fläche zeigt
  const at = mix(mix(positionWorld.xy, positionWorld.zy, smoothstep(0.4, 0.6, side.x)), positionWorld.xz, smoothstep(0.4, 0.6, side.y)) as THREE.Node<'vec2'>;
  const grain = (texture(color, at.div(TEXTURE)) as THREE.TextureNode).depth(int(layerIndex('concrete'))).rgb.div(TEXTURE_MEAN) as unknown as THREE.Node<'vec3'>;
  const broad = (texture(color, vec2(at.x.add(at.y.mul(0.3)), at.y).div(TEXTURE * 4.7)) as THREE.TextureNode).depth(int(layerIndex('concrete'))).g.div(TEXTURE_MEAN);
  // Die Seiten sind vom Wasser her feucht und dunkel.
  const base = mix(vec3(...COLOR.damp), attribute<'vec3'>('tone', 'vec3'), smoothstep(-0.2, 0.7, normalWorld.y).mul(0.65).add(0.35));
  material.colorNode = base.mul(grain).mul(broad.mul(0.6).add(0.4));
  material.roughnessNode = float(0.9);

  const parts = crossings.map(bridgeGeometry);
  const shown = merge(parts);
  const mesh = new THREE.Mesh(shown, material);
  mesh.name = 'Brücken';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  app.scene.add(mesh);
  parts.forEach((geometry, i) => app.colliders.add(`bruecke:${i}`, geometry, { blocksCamera: false }));
  return {
    dispose() {
      app.scene.remove(mesh);
      parts.forEach((geometry, i) => {
        app.colliders.remove(`bruecke:${i}`);
        geometry.dispose();
      });
      shown.dispose();
      material.dispose();
    },
  };
}

/** Platte und Randbalken in Weltkoordinaten */
export function bridgeGeometry({ at: [x, z], along: [ux, uz], half, left, right, heights: [a, b, c, d], asphalt }: Crossing): THREE.BufferGeometry {
  const positions: number[] = [], normals: number[] = [], tones: number[] = [];
  const level = (along: number, across: number) => {
    const s = Math.min(Math.max(along / (1.4 * half) + 0.5, 0), 1);
    const t = Math.min(Math.max((across + left) / (left + right), 0), 1);
    return (a + (b - a) * s) * (1 - t) + (c + (d - c) * s) * t;
  };
  const block = (from: number, to: number, top: number, bottom: number, tone: readonly number[]) => {
    const corner = (k: number) => {
      const along = k & 1 ? to : from;
      const across = k & 2 ? right + PLATE.rests : -left - PLATE.rests;
      return new THREE.Vector3(x + ux * along - uz * across, level(along, across) + (k & 4 ? top : bottom), z + uz * along + ux * across);
    };
    const p = Array.from({ length: 8 }, (_, k) => corner(k));
    for (const face of [[4, 6, 7, 5], [0, 1, 3, 2], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) {
      const [i, j, k, l] = face.map((n) => p[n]!) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const normal = j.clone().sub(i).cross(k.clone().sub(i)).normalize();
      for (const v of [i, j, k, i, k, l]) {
        positions.push(v.x, v.y, v.z);
        normals.push(normal.x, normal.y, normal.z);
        tones.push(...tone);
      }
    }
  };
  block(-half, half, PLATE.above, -PLATE.thick, asphalt ? COLOR.asphalt : COLOR.concrete);
  for (const end of [-half - BEAM.wide, half]) block(end, end + BEAM.wide, PLATE.above + BEAM.high, -BEAM.deep, COLOR.concrete);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('tone', new THREE.Float32BufferAttribute(tones, 3));
  return geometry;
}

function merge(parts: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'tone']) {
    const all = parts.flatMap((g) => Array.from(g.getAttribute(name).array));
    merged.setAttribute(name, new THREE.Float32BufferAttribute(all, 3));
  }
  return merged;
}
