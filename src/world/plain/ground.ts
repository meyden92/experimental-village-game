import * as THREE from 'three/webgpu';
import { materialReference, mix, texture, uv, vec2, float } from 'three/tsl';
import { GROUND_PIXELS, TILE_SIZE } from '../grid.ts';
import type { CellPart, LayerFactory, TileData } from '../layer.ts';
import { sampleTerrain } from '../terrain.ts';
import type { TileMaps } from '../tile-source.ts';

/** Schlichtes Gelände mit Luftbild, bis das Paket „Boden und Pflanzen“ seines liefert. */
const CELL = 125;
/** Unterteilungen je Zellenkante. Die erste Stufe trifft jeden Messpunkt, wie sampleTerrain. */
const LEVELS = [
  { until: 60, segments: 125 },
  { until: 200, segments: 62 },
  { until: 700, segments: 25 },
];
/** Schürze am Rand, verdeckt Spalten zwischen verschieden feinen Nachbarn. */
const SKIRT = 0.6;
/** Kräftigere Farbe je Bodenart, über das aus der Nähe unscharfe Luftbild gelegt. */
const TINT = 0.45;
const CLASS_COLORS: Record<string, number> = {
  building: 0x8d857a,
  asphalt: 0x6d6d6e,
  paving: 0x9a948b,
  gravel: 0xa79d8b,
  soil: 0x6e5a43,
  lawn: 0x6b8a3c,
  meadow: 0x7c9148,
  field: 0x8a8a4e,
  forest: 0x40572c,
  water: 0x3c5358,
  bed: 0x6b6a3c,
};

type GroundMaterial = THREE.MeshStandardNodeMaterial & { aerial: THREE.Texture | null; classes: THREE.Texture | null };

export const plainGround: LayerFactory = (_app, world) => {
  const palette = paletteTexture(world.index.groundClasses);
  const grids = LEVELS.map(({ segments }) => gridIndex(segments));
  const template = createMaterial(palette);
  const materials = new Map<string, { users: number; material: Promise<GroundMaterial> }>();

  async function acquire(data: TileData): Promise<GroundMaterial> {
    const { id } = data.entry;
    let entry = materials.get(id);
    if (!entry) {
      const material = world.maps.acquire(data).then((maps) => tileMaterial(template, maps));
      materials.set(id, (entry = { users: 0, material }));
    }
    entry.users++;
    return entry.material;
  }

  function release(id: string): void {
    const entry = materials.get(id)!;
    if (--entry.users > 0) return;
    materials.delete(id);
    entry.material.then((m) => m.dispose(), () => {});
    world.maps.release(id);
  }

  return {
    id: 'boden',
    cellSize: CELL,
    levels: LEVELS,
    async build(cell, level): Promise<CellPart> {
      const data = world.tile(cell.entry);
      const geometry = terrainGeometry(data, cell.x, cell.z, LEVELS[level]!.segments, grids[level]!);
      let material: GroundMaterial;
      try {
        material = await acquire(data);
      } catch (error) {
        release(cell.entry.id);
        geometry.dispose();
        throw error;
      }
      const mesh = new THREE.Mesh(geometry, material);
      mesh.receiveShadow = true;
      return {
        object: mesh,
        dispose() {
          geometry.dispose();
          release(cell.entry.id);
        },
      };
    },
    dispose() {
      template.dispose();
      palette.dispose();
    },
  };
};

function createMaterial(palette: THREE.Texture): GroundMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 }) as GroundMaterial;
  const aerial = materialReference('aerial', 'texture') as unknown as THREE.TextureNode;
  const classes = materialReference('classes', 'texture') as unknown as THREE.TextureNode;
  const at = uv();
  // Klassennummern lassen sich nicht filtern, deshalb werden die Farben der vier Nachbarn gemischt.
  const pixel = at.mul(GROUND_PIXELS).sub(0.5);
  const part = pixel.fract();
  const colorAt = (du: number, dv: number) => {
    const kind = classes.sample(pixel.floor().add(vec2(du + 0.5, dv + 0.5)).div(GROUND_PIXELS)).r;
    return texture(palette, vec2(kind.mul(255).add(0.5).div(256), 0.5));
  };
  const tint = mix(mix(colorAt(0, 0), colorAt(1, 0), part.x), mix(colorAt(0, 1), colorAt(1, 1), part.x), part.y);
  material.colorNode = mix(aerial.sample(at), tint, float(TINT));
  return material;
}

function tileMaterial(template: GroundMaterial, { aerial, classes }: TileMaps): GroundMaterial {
  return Object.assign(template.clone() as GroundMaterial, { aerial, classes });
}

function paletteTexture(classes: readonly string[]): THREE.DataTexture {
  const data = new Uint8Array(256 * 4);
  classes.forEach((name, i) => {
    const color = CLASS_COLORS[name] ?? 0xff00ff;
    data.set([color >> 16, (color >> 8) & 255, color & 255, 255], i * 4);
  });
  const map = new THREE.DataTexture(data, 256, 1);
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  return map;
}

/** Raster aus (n+1)² Punkten, dahinter ein Rand aus 4n abgesenkten Punkten. */
function gridIndex(n: number): THREE.BufferAttribute {
  const index: number[] = [];
  const row = n + 1;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const a = r * row + c;
      // Teilung von Nordost nach Südwest wie in sampleTerrain.
      index.push(a, a + row, a + 1, a + row, a + row + 1, a + 1);
    }
  }
  const rim = rimIndices(n);
  const base = row * row;
  rim.forEach((a, i) => {
    const next = (i + 1) % rim.length;
    const b = rim[next]!;
    index.push(a, b, base + i, b, base + next, base + i);
  });
  return new THREE.BufferAttribute(new Uint16Array(index), 1);
}

/** Randpunkte im Uhrzeigersinn, von oben gesehen ab der Nordwestecke. */
function rimIndices(n: number): number[] {
  const row = n + 1;
  const steps = Array.from({ length: n }, (_, i) => i);
  return [
    ...steps.map((i) => i),
    ...steps.map((i) => i * row + n),
    ...steps.map((i) => n * row + n - i),
    ...steps.map((i) => (n - i) * row),
  ];
}

export function terrainGeometry(
  { entry, heights }: TileData,
  x0: number,
  z0: number,
  n: number,
  index: THREE.BufferAttribute,
): THREE.BufferGeometry {
  const row = n + 1;
  const step = CELL / n;
  const rim = rimIndices(n);
  const count = row * row + rim.length;
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const coords = new Float32Array(count * 2);
  const at = (x: number, z: number) => sampleTerrain(heights, entry, x, z);
  const left = entry.ix * TILE_SIZE;
  const top = entry.iz * TILE_SIZE;
  for (let r = 0; r < row; r++) {
    for (let c = 0; c < row; c++) {
      const i = r * row + c;
      const [x, z] = [x0 + c * step, z0 + r * step];
      position.set([c * step, at(x, z), r * step], i * 3);
      const [nx, nz] = [at(x - 1, z) - at(x + 1, z), at(x, z - 1) - at(x, z + 1)];
      const length = Math.hypot(nx, 2, nz);
      normal.set([nx / length, 2 / length, nz / length], i * 3);
      coords.set([(x - left) / TILE_SIZE, (z - top) / TILE_SIZE], i * 2);
    }
  }
  rim.forEach((from, k) => {
    const to = row * row + k;
    position.copyWithin(to * 3, from * 3, from * 3 + 3);
    position[to * 3 + 1]! -= SKIRT;
    normal.copyWithin(to * 3, from * 3, from * 3 + 3);
    coords.copyWithin(to * 2, from * 2, from * 2 + 2);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(coords, 2));
  geometry.setIndex(index);
  return geometry;
}
