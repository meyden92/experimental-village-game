import * as THREE from 'three/webgpu';
import {
  Fn, attribute, bumpMap, cameraViewMatrix, float, floor, fract, hash, instanceIndex, max, mix, mx_fractal_noise_float, mx_noise_float,
  positionGeometry, positionWorld, smoothstep, step, texture, uv, varying, vec2, vec3,
} from 'three/tsl';
import type { SystemFactory } from '../core/app.ts';
import { TERRAIN_SAMPLES, TILE_SIZE } from '../world/grid.ts';
import type { Building, Hedge, Tile, Tree, WorldIndex } from '../world/schema.ts';
import { decodeTerrain, sampleTerrain } from '../world/terrain.ts';
import { SKY_BLOCKER } from './skylight-field.ts';

/**
 * Probeszene für Licht und Bildeffekte (`?probe`): einfache Körper aus den echten Geodaten, damit sich
 * das Licht ohne die Pakete für Häuser, Boden und Pflanzen beurteilen lässt. Kein Teil des Spiels.
 */
const AROUND = { x: -600, z: -500, tiles: 3 };
const EXTRA = { x: -650, z: 350, tiles: 1 };
const GRASS = { radius: 26, spacing: 0.055, height: 0.15 };
const LEAVES = { perTree: 1500, size: 0.34 };
const NEAR_TREES = 140;

type F = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;
type V3 = THREE.Node<'vec3'>;

const srgb = (hex: number): V3 => vec3(...new THREE.Color(hex).toArray());

interface Loaded {
  ix: number;
  iz: number;
  tile: Tile;
  heights: Float32Array;
  aerial: THREE.Texture;
  classes: THREE.Texture;
  classData: Uint8ClampedArray;
}

async function load(index: WorldIndex, ix: number, iz: number): Promise<Loaded> {
  const base = `/world/tiles/${ix}_${iz}`;
  const image = async (name: string) => createImageBitmap(await (await fetch(`${base}/${name}`)).blob(), { colorSpaceConversion: 'none' });
  const [tile, terrain, aerialImage, classImage] = await Promise.all([
    fetch(`${base}/tile.json`).then((r) => r.json() as Promise<Tile>),
    fetch(`${base}/terrain.bin`).then((r) => r.arrayBuffer()),
    image('aerial.webp'),
    image('ground.png'),
  ]);
  const map = (picture: ImageBitmap, isColor: boolean) => {
    const t = new THREE.Texture(picture);
    t.flipY = false;
    t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.magFilter = isColor ? THREE.LinearFilter : THREE.NearestFilter;
    t.minFilter = isColor ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter;
    t.generateMipmaps = isColor;
    t.anisotropy = isColor ? 8 : 1;
    t.needsUpdate = true;
    return t;
  };
  const canvas = new OffscreenCanvas(classImage.width, classImage.height);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(classImage, 0, 0);
  return {
    ix, iz, tile,
    heights: decodeTerrain(terrain, index),
    aerial: map(aerialImage, true),
    classes: map(classImage, false),
    classData: context.getImageData(0, 0, classImage.width, classImage.height).data,
  };
}

function terrainGeometry({ heights }: Loaded): THREE.BufferGeometry {
  const last = TERRAIN_SAMPLES - 1;
  const geometry = new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE, last, last).rotateX(-Math.PI / 2);
  geometry.translate(TILE_SIZE / 2, 0, TILE_SIZE / 2);
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) position.setY(i, heights[i]!);
  geometry.computeVertexNormals();
  return geometry;
}

const fine = (p: V3 | V2, octaves = 3): F => mx_fractal_noise_float(p as V3, octaves) as unknown as F;

/** Boden: Klassen aus ground.png mit ausgefransten Rändern, Farbstich aus dem Luftbild. */
function groundMaterial({ aerial, classes }: Loaded): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 });
  const p = positionWorld.xz;
  // Pixelzeile 0 liegt am kleinsten z, PlaneGeometry zählt v andersherum.
  const groundUv = vec2(uv().x, uv().y.oneMinus());
  const wobble = vec2(fine(p.mul(1.7)), fine(p.mul(1.7).add(31))).mul(0.0022);
  const kind = texture(classes, groundUv.add(wobble).fract()).r.mul(255).round().toVar();
  const at = (from: number, to = from): F => step(from - 0.5, kind).mul(step(kind, to + 0.5)) as unknown as F;

  const clumps = fine(p.mul(3.1), 4).mul(0.5).add(0.5);
  const grit = fine(p.mul(38), 3).mul(0.5).add(0.5);
  const stones = smoothstep(-0.35, 0.5, mx_noise_float(p.mul(78))).mul(grit.mul(0.6).add(0.55)) as unknown as F;
  const slabs = p.div(0.4);
  const joint = max(fract(slabs.x).sub(0.5).abs(), fract(slabs.y).sub(0.5).abs());
  const seam = smoothstep(0.478, 0.492, joint.add(fine(p.mul(9)).mul(0.012))) as unknown as F;
  const slabTone = hash(floor(slabs.x).add(floor(slabs.y).mul(57)).add(9000)) as unknown as F;

  const grass = mix(srgb(0x4d5a24), srgb(0x7f8a3e), clumps);
  const gravel = mix(srgb(0x7d725f), srgb(0xb5a88f), stones).mul(grit.mul(0.5).add(0.72));
  const paving = mix(srgb(0x8f877a).mul(slabTone.mul(0.22).add(0.84)).mul(grit.mul(0.3).add(0.82)), srgb(0x4a4a2c), seam);
  const asphalt = srgb(0x77716a).mul(grit.mul(0.45).add(0.72)).mul(clumps.mul(0.2).add(0.88));
  const soil = mix(srgb(0x2b231d), srgb(0x4a3c30), grit);
  const dirt = mix(srgb(0x8a7f5a), srgb(0x5b6a2f), clumps);

  material.colorNode = Fn(() => {
    const c = grass.toVar();
    c.assign(mix(c, asphalt, at(0, 1)));
    c.assign(mix(c, paving, at(2)));
    c.assign(mix(c, gravel, at(3)));
    c.assign(mix(c, soil, at(4)));
    c.assign(mix(c, dirt, at(7)));
    c.assign(mix(c, soil, at(10)));
    const photo = texture(aerial, groundUv).rgb;
    const tint = photo.div(photo.dot(vec3(0.333)).max(0.02)).clamp(0.6, 1.5);
    return c.mul(mix(vec3(1), tint, 0.35));
  })();
  const height = at(3).mul(stones.mul(0.012)).add(at(2).mul(seam.mul(-0.008).add(grit.mul(0.0015)))).add(at(0, 1).mul(grit.mul(0.0025))).add(at(4, 10).mul(clumps.mul(0.02)));
  material.normalNode = bumpMap(height as unknown as F, float(9) as unknown as F) as unknown as V3;
  return material;
}

interface Facade { position: number[]; uv: number[]; size: number[]; tint: number[] }

function addSurfaces(building: Building, walls: Facade, roofs: Facade, random: () => number): void {
  const plaster = new THREE.Color([0xe9dfcb, 0xe8e2d4, 0xdfd0ae, 0xe5dccb, 0xd9cdb8][Math.floor(random() * 5)]!);
  const tiles = new THREE.Color(building.roofColor ?? 0x7d4a35);
  tiles.lerp(new THREE.Color(0x8d4a30), 0.35);
  const normal = new THREE.Vector3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (const { t, ring, holes = [] } of building.surfaces) {
    if (t === 'ground') continue;
    const points = ring.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    normal.set(0, 0, 0);
    points.forEach((p, i) => normal.add(a.copy(p).cross(points[(i + 1) % points.length]!)));
    if (normal.lengthSq() < 1e-8) continue;
    normal.normalize();
    // u waagerecht, v die Fläche hinauf
    const along = new THREE.Vector3(0, 1, 0).cross(normal);
    if (along.lengthSq() < 1e-6) along.set(1, 0, 0);
    along.normalize();
    const up = b.copy(normal).cross(along).normalize().clone();
    const flat = (p: THREE.Vector3) => new THREE.Vector2(p.dot(along), p.dot(up));
    const outline = points.map(flat);
    const inner = holes.map((h) => h.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const all = [...points, ...inner.flat()];
    const min = new THREE.Vector2(Math.min(...outline.map((p) => p.x)), Math.min(...outline.map((p) => p.y)));
    const width = Math.max(...outline.map((p) => p.x)) - min.x;
    const target = t === 'roof' ? roofs : walls;
    const tint = t === 'roof' ? tiles : plaster;
    const living = building.kind === 'building' && building.use.startsWith('31001') ? building.eaveY - building.baseY : 0;
    for (const face of THREE.ShapeUtils.triangulateShape(outline, inner.map((h) => h.map(flat)))) {
      const corners = face.map((i) => all[i!]!);
      a.copy(corners[1]!).sub(corners[0]!).cross(new THREE.Vector3().copy(corners[2]!).sub(corners[0]!));
      if (a.dot(normal) < 0) corners.reverse();
      for (const p of corners) {
        const q = flat(p);
        target.position.push(p.x + (t === 'roof' ? normal.x * 0.08 : 0), p.y + (t === 'roof' ? normal.y * 0.08 : 0), p.z + (t === 'roof' ? normal.z * 0.08 : 0));
        target.uv.push(q.x - min.x, t === 'roof' ? q.y - min.y : p.y - building.baseY);
        target.size.push(width, living);
        target.tint.push(tint.r, tint.g, tint.b);
      }
    }
  }
}

function facadeMesh(data: Facade, material: THREE.Material): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(data.uv, 2));
  geometry.setAttribute('extent', new THREE.Float32BufferAttribute(data.size, 2));
  geometry.setAttribute('tint', new THREE.Float32BufferAttribute(data.tint, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.layers.enable(SKY_BLOCKER);
  return mesh;
}

/** Putz mit Sockel und einfachen Fenstern im Raster */
function wallMaterial(): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const extent = attribute('extent', 'vec2') as unknown as V2;
  const tint = attribute('tint', 'vec3') as unknown as V3;
  const p = uv();
  const columns = floor(extent.x.div(2.9)).max(1);
  const cell = vec2(p.x.div(extent.x.max(0.1)).mul(columns), p.y.div(2.75));
  const inCell = vec2(fract(cell.x).sub(0.5).mul(extent.x.div(columns)), fract(cell.y).mul(2.75).sub(1.5));
  const storey = floor(cell.y);
  const allowed = step(2.4, extent.x).mul(step(1, extent.y)).mul(step(storey.add(1).mul(2.75).sub(0.45), extent.y.max(2.4)));
  const box = (w: number, h: number): F => step(inCell.x.abs(), w / 2).mul(step(inCell.y.abs(), h / 2)).mul(allowed) as unknown as F;
  const hole = box(1.26, 1.36);
  const pane = box(1.1, 1.2).mul(step(0.045, inCell.x.abs()));
  const base = step(p.y, 0.35) as unknown as F;
  const grain = fine(positionWorld.mul(55), 2).mul(0.5).add(0.5);
  const stains = fine(positionWorld.mul(vec3(0.9, 0.35, 0.9)), 4).mul(0.5).add(0.5);
  const wall = tint.mul(grain.mul(0.1).add(0.92)).mul(stains.mul(0.2).add(0.86));
  material.colorNode = mix(mix(mix(wall, srgb(0x6b655c), base), srgb(0xe9e7e2), hole), srgb(0x14181b), pane);
  material.roughnessNode = mix(float(0.93), float(0.06), pane);
  material.normalNode = bumpMap(grain.mul(0.002).mul(hole.oneMinus()).sub(hole.mul(0.03)) as unknown as F, float(4) as unknown as F) as unknown as V3;
  return material;
}

/** Ziegelreihen mit gewölbten Pfannen */
function roofMaterial(): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const tint = attribute('tint', 'vec3') as unknown as V3;
  const row = uv().y.div(0.34);
  const column = uv().x.div(0.3);
  const wave = column.mul(Math.PI * 2).sin().mul(0.5).add(0.5);
  const lap = fract(row);
  const tone = hash(floor(row).mul(131).add(floor(column)).add(5000)) as unknown as F;
  const moss = smoothstep(0.1, 0.6, fine(positionWorld.mul(1.3), 4)) as unknown as F;
  material.colorNode = mix(tint.mul(tone.mul(0.4).add(0.72)), srgb(0x5c5540), moss.mul(0.3)).mul(smoothstep(0, 0.12, lap).mul(0.45).add(0.55));
  material.roughness = 0.82;
  material.normalNode = bumpMap(wave.mul(0.03).add(lap.oneMinus().mul(0.02)) as unknown as F, float(3) as unknown as F) as unknown as V3;
  return material;
}

const leafShape = (): F => {
  const p = uv().sub(0.5).mul(2);
  return smoothstep(0.98, 0.9, p.x.abs().mul(1.9).add(p.y.abs().pow(1.7))) as unknown as F;
};

function leafMaterial(dark: number, light: number, thin: number): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.62 });
  const tone = varying(hash(instanceIndex) as unknown as F);
  const base = mix(srgb(dark), srgb(light), tone);
  material.colorNode = base;
  material.opacityNode = leafShape();
  material.alphaTest = 0.5;
  const crown = attribute('crownNormal', 'vec3') as unknown as V3;
  material.normalNode = varying(cameraViewMatrix.transformDirection(crown)).normalize() as unknown as V3;
  // Durchscheinende Blätter: ein Teil des Lichts kommt von der Rückseite.
  material.emissiveNode = base.mul(vec3(1.2, 1.25, 0.35)).mul(thin);
  return material;
}

/** Blätter in Büscheln auf der Kronenhülle, Normalen zeigen von der Kronenmitte weg. */
function foliage(items: { x: number; y: number; z: number; rx: number; ry: number; count: number; size: number; cone: boolean }[], material: THREE.Material, random: () => number): THREE.InstancedMesh {
  const leaf = new THREE.PlaneGeometry(1, 1);
  const total = items.reduce((sum, i) => sum + i.count, 0);
  const mesh = new THREE.InstancedMesh(leaf, material, total);
  const normals = new Float32Array(total * 3);
  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const at = new THREE.Vector3();
  const out = new THREE.Vector3();
  let n = 0;
  for (const item of items) {
    const clumps = Array.from({ length: Math.max(6, Math.round(item.count / 45)) }, () => {
      const v = random() * 2 - 1;
      const a = random() * Math.PI * 2;
      const f = Math.sqrt(1 - v * v) * (item.cone ? Math.max(0.08, (1 - v) / 2) : 1);
      const r = 0.55 + 0.42 * random();
      return new THREE.Vector3(Math.cos(a) * f * r, v * (item.cone ? 1 : r), Math.sin(a) * f * r);
    });
    for (let i = 0; i < item.count; i++) {
      const c = clumps[Math.floor(random() * clumps.length)]!;
      const spread = item.cone ? 0.13 : 0.24;
      out.set(c.x + (random() + random() - 1) * spread, c.y + (random() + random() - 1) * spread, c.z + (random() + random() - 1) * spread);
      at.set(item.x + out.x * item.rx, item.y + out.y * item.ry, item.z + out.z * item.rx);
      turn.set(random() - 0.5, random() - 0.5, random() - 0.5, random() - 0.5).normalize();
      const s = item.size * (0.7 + random() * 0.7);
      mesh.setMatrixAt(n, matrix.compose(at, turn, new THREE.Vector3(s, s * 1.3, s)));
      out.normalize().toArray(normals, n * 3);
      n++;
    }
  }
  leaf.setAttribute('crownNormal', new THREE.InstancedBufferAttribute(normals, 3));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

function grassMesh(loaded: Loaded[], heightAt: (x: number, z: number) => number, centers: [number, number][], random: () => number): THREE.InstancedMesh {
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.32, 0.55, 0.12, 0.32, 0.55, 0.12, 0, 1, 0.42], 3));
  blade.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  blade.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]);
  const spots: [number, number, number][] = [];
  for (const [cx, cz] of centers) {
    for (let x = cx - GRASS.radius; x < cx + GRASS.radius; x += GRASS.spacing) {
      for (let z = cz - GRASS.radius; z < cz + GRASS.radius; z += GRASS.spacing) {
        const [px, pz] = [x + random() * GRASS.spacing, z + random() * GRASS.spacing];
        const d = Math.hypot(px - cx, pz - cz);
        if (d > GRASS.radius || random() < (d / GRASS.radius) * 0.85) continue;
        const t = loaded.find((l) => l.ix === Math.floor(px / TILE_SIZE) && l.iz === Math.floor(pz / TILE_SIZE));
        if (!t) continue;
        const at = Math.floor((pz - t.iz * TILE_SIZE) * 4) * 1000 + Math.floor((px - t.ix * TILE_SIZE) * 4);
        const kind = t.classData[at * 4]!;
        const share = kind === 5 || kind === 6 ? 1 : kind === 3 || kind === 2 ? 0.05 * Number(Math.sin(px * 2.3) * Math.sin(pz * 1.9 + px) > 0.8) : 0;
        if (random() > share) continue;
        spots.push([px, pz, kind === 6 ? 1.9 : 1]);
      }
    }
  }
  const material = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.7 });
  const tone = varying(hash(instanceIndex) as unknown as F);
  const up = positionGeometry.y;
  const body = mix(srgb(0x4a5a1e), srgb(0x93a04a), up).mul(tone.mul(0.6).add(0.65));
  material.colorNode = mix(body, srgb(0xb3a263), step(0.93, tone));
  material.emissiveNode = body.mul(vec3(1.1, 1.2, 0.3)).mul(up.mul(0.5));
  const mesh = new THREE.InstancedMesh(blade, material, spots.length);
  const matrix = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const turn = new THREE.Quaternion();
  spots.forEach(([x, z, tall], i) => {
    turn.setFromEuler(euler.set((random() - 0.5) * 0.7, random() * Math.PI * 2, (random() - 0.5) * 0.7));
    const h = GRASS.height * tall * (0.45 + random() * 0.8);
    mesh.setMatrixAt(i, matrix.compose(new THREE.Vector3(x, heightAt(x, z) - 0.01, z), turn, new THREE.Vector3(0.011, h, h * 0.7)));
  });
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

export const probeWorld: SystemFactory = async (app) => {
  const index = (await (await fetch('/world/index.json')).json()) as WorldIndex;
  const wanted = new Map<string, [number, number]>();
  for (const { x, z, tiles } of [AROUND, EXTRA]) {
    for (let i = -tiles; i <= tiles; i++) {
      for (let j = -tiles; j <= tiles; j++) {
        const [ix, iz] = [Math.floor(x / TILE_SIZE) + i, Math.floor(z / TILE_SIZE) + j];
        if (index.tiles.some((t) => t.ix === ix && t.iz === iz)) wanted.set(`${ix}_${iz}`, [ix, iz]);
      }
    }
  }
  const loaded = await Promise.all([...wanted.values()].map(([ix, iz]) => load(index, ix, iz)));
  const heightAt = (x: number, z: number) => {
    const t = loaded.find((l) => l.ix === Math.floor(x / TILE_SIZE) && l.iz === Math.floor(z / TILE_SIZE));
    return t ? sampleTerrain(t.heights, t, x, z) : 0;
  };
  app.ground = { heightAt };

  let seed = 7;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const group = new THREE.Group();
  const walls: Facade = { position: [], uv: [], size: [], tint: [] };
  const roofs: Facade = { position: [], uv: [], size: [], tint: [] };
  const trees: Tree[] = [];
  const hedges: Hedge[] = [];
  for (const l of loaded) {
    const ground = new THREE.Mesh(terrainGeometry(l), groundMaterial(l));
    ground.position.set(l.ix * TILE_SIZE, 0, l.iz * TILE_SIZE);
    ground.receiveShadow = true;
    group.add(ground);
    for (const b of l.tile.buildings) addSurfaces(b, walls, roofs, random);
    trees.push(...l.tile.trees);
    hedges.push(...l.tile.hedges);
  }
  group.add(facadeMesh(walls, wallMaterial()), facadeMesh(roofs, roofMaterial()));

  const farness = (x: number, z: number) => Math.min(Math.hypot(x + 590, z + 515), Math.hypot(x + 645, z - 355) * 1.3);
  trees.sort((a, b) => farness(a.x, a.z) - farness(b.x, b.z));
  const crown = (t: Tree, i: number) => {
    const near = i < NEAR_TREES;
    const clear = t.type === 'shrub' ? 0.05 : t.type === 'conifer' ? 0.1 : 0.24;
    return {
      x: t.x, y: t.y + t.h * (clear + (1 - clear) / 2), z: t.z, rx: t.r, ry: (t.h * (1 - clear)) / 2,
      count: near ? Math.round(LEAVES.perTree * Math.min(3, 0.4 + (t.r * t.h) / 20)) : 90,
      size: near ? LEAVES.size : 1.1, cone: t.type === 'conifer',
    };
  };
  const ranked = trees.map((t, i) => ({ t, c: crown(t, i) })).filter(({ t }, i) => i < NEAR_TREES || t.h > 3);
  const leafy = leafMaterial(0x33451a, 0x6f8434, 0.55);
  const needles = leafMaterial(0x1f3018, 0x46592c, 0.25);
  group.add(foliage(ranked.filter(({ t }) => t.type !== 'conifer').map(({ c }) => c), leafy, random));
  group.add(foliage(ranked.filter(({ t }) => t.type === 'conifer').map(({ c }) => c), needles, random));
  const hedgeBits = hedges.flatMap(({ line, w, h }) => line.slice(1).flatMap(([x, y, z], i) => {
    const [px, , pz] = line[i]!;
    const n = Math.max(1, Math.round(Math.hypot(x - px, z - pz) / 0.7));
    if (farness(x, z) > 120) return [];
    return Array.from({ length: n }, (_, k) => {
      const f = (k + 0.5) / n;
      return { x: px + (x - px) * f, y: y + h / 2, z: pz + (z - pz) * f, rx: Math.min(w, 1.6) / 1.7, ry: h / 2, count: 260, size: 0.17, cone: false };
    });
  }));
  if (hedgeBits.length > 0) group.add(foliage(hedgeBits, leafy, random));

  const bark = new THREE.MeshStandardNodeMaterial({ roughness: 1 });
  bark.colorNode = mix(srgb(0x3d3428), srgb(0x6a5d4a), fine(positionWorld.mul(vec3(14, 3, 14)), 3).mul(0.5).add(0.5));
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.55, 1, 1, 9).translate(0, 0.5, 0), bark, ranked.length);
  ranked.forEach(({ t }, i) => trunks.setMatrixAt(i, new THREE.Matrix4().makeScale(t.h * 0.018, t.h * 0.7, t.h * 0.018).setPosition(t.x, t.y - 0.05, t.z)));
  trunks.castShadow = trunks.receiveShadow = true;
  trunks.frustumCulled = false;
  group.add(trunks);
  group.add(grassMesh(loaded, heightAt, [[-595, -515], [-558, -549], [-660, 345]], random));

  for (const child of group.children) if (child instanceof THREE.InstancedMesh) child.instanceMatrix.needsUpdate = true;
  app.scene.add(group);
  return {
    dispose() {
      app.scene.remove(group);
      group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        (o.geometry as THREE.BufferGeometry).dispose();
        (o.material as THREE.Material).dispose();
      });
      for (const l of loaded) for (const t of [l.aerial, l.classes]) t.dispose();
    },
  };
};
