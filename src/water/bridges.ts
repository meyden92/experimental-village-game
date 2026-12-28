import * as THREE from 'three/webgpu';
import { attribute, float, int, mix, normalWorld, positionWorld, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import type { App, System } from '../core/app.ts';
import { groundTextures, layerIndex, TEXTURE_MEAN } from '../ground/textures.ts';
import data from './crossings.json' with { type: 'json' };
import culvertData from './culverts.json' with { type: 'json' };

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

/** Rohrende unter einer Straße, gefunden von tools/water/culverts.ts */
export interface Culvert {
  /** Mitte der Stirnwand, x und z */
  at: [number, number];
  /** Richtung zum Wasser */
  out: [number, number];
  /** Halbe Breite des Wassers */
  half: number;
  level: number;
  /** Höhe der Straße dahinter */
  top: number;
}

/** Eine schlichte Betonplatte mit zwei Randbalken, in Metern */
const PLATE = { above: 0.045, thick: 0.26, rests: 0.1 };
const BEAM = { wide: 0.24, high: 0.13, deep: 0.36 };
/** Stirnwand: So viel breiter als das Wasser je Seite, Dicke, über der Straße, unter dem Wasserspiegel */
const WALL = { beside: 1.1, thick: 0.25, above: 0.12, below: 0.6 };
/** Rohr: Radius, Mitte über dem Wasserspiegel, Ecken, Rand */
const PIPE = { radius: 0.3, high: 0.04, sides: 16, rim: 0.06 };
/** Geländer aus verzinkten Rohren auf der Stirnwand */
const RAIL = { high: 0.95, middle: 0.5, thick: 0.045, post: 1.5 };
/** Linear */
const COLOR = { concrete: [0.3, 0.29, 0.265], asphalt: [0.115, 0.115, 0.115], damp: [0.1, 0.105, 0.08], steel: [0.36, 0.37, 0.37], pipe: [0.006, 0.006, 0.006] } as const;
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

  const parts = [...crossings.map(bridgeGeometry), ...(culvertData as unknown as Culvert[]).map(culvertGeometry)];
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

/** Stirnwand mit Rohröffnung und Geländer in Weltkoordinaten */
export function culvertGeometry({ at: [x, z], out: [ox, oz], half, level, top }: Culvert): THREE.BufferGeometry {
  const positions: number[] = [], normals: number[] = [], tones: number[] = [];
  // Rechts liegt bei (oz, -ox), damit rechts, oben und vorn ein Rechtssystem bilden.
  const world = (right: number, y: number, out: number): [number, number, number] => [x + oz * right + ox * out, y, z - ox * right + oz * out];
  const add = (corners: readonly (readonly [number, number, number])[], [nr, ny, no]: readonly [number, number, number], tone: readonly number[]) => {
    for (const corner of corners) {
      positions.push(...world(...corner));
      normals.push(oz * nr + ox * no, ny, -ox * nr + oz * no);
      tones.push(...tone);
    }
  };
  const box = (r0: number, r1: number, y0: number, y1: number, o0: number, o1: number, tone: readonly number[]) => {
    const quad = (a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number], normal: [number, number, number]) => add([a, b, c, a, c, d], normal, tone);
    quad([r0, y0, o1], [r1, y0, o1], [r1, y1, o1], [r0, y1, o1], [0, 0, 1]);
    quad([r1, y0, o0], [r0, y0, o0], [r0, y1, o0], [r1, y1, o0], [0, 0, -1]);
    quad([r1, y0, o1], [r1, y0, o0], [r1, y1, o0], [r1, y1, o1], [1, 0, 0]);
    quad([r0, y0, o0], [r0, y0, o1], [r0, y1, o1], [r0, y1, o0], [-1, 0, 0]);
    quad([r0, y1, o1], [r1, y1, o1], [r1, y1, o0], [r0, y1, o0], [0, 1, 0]);
    quad([r0, y0, o0], [r1, y0, o0], [r1, y0, o1], [r0, y0, o1], [0, -1, 0]);
  };
  const wide = half + WALL.beside;
  const crown = top + WALL.above;
  const front = WALL.thick / 2;
  box(-wide, wide, level - WALL.below, crown, -front, front, COLOR.concrete);

  const disc = (radius: number, out: number, tone: readonly number[]) => {
    const point = (i: number): [number, number, number] => {
      const angle = (i / PIPE.sides) * Math.PI * 2;
      return [Math.cos(angle) * radius, level + PIPE.high + Math.sin(angle) * radius, out];
    };
    for (let i = 0; i < PIPE.sides; i++) add([[0, level + PIPE.high, out], point(i), point(i + 1)], [0, 0, 1], tone);
  };
  disc(PIPE.radius + PIPE.rim, front + 0.015, COLOR.concrete);
  disc(PIPE.radius, front + 0.03, COLOR.pipe);

  const t = RAIL.thick / 2;
  const reach = wide - 0.1;
  const posts = Math.max(Math.round((2 * reach) / RAIL.post), 1);
  for (let i = 0; i <= posts; i++) {
    const r = -reach + (2 * reach * i) / posts;
    box(r - t, r + t, crown - 0.02, crown + RAIL.high, -t, t, COLOR.steel);
  }
  for (const high of [RAIL.middle, RAIL.high]) box(-reach - t, reach + t, crown + high - t, crown + high + t, -t, t, COLOR.steel);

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
