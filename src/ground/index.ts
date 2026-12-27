import * as THREE from 'three/webgpu';
import { GROUND_PIXELS, TILE_SIZE } from '../world/grid.ts';
import type { CellPart, LayerFactory, TileData } from '../world/layer.ts';
import type { World } from '../world/world.ts';
import type { MeshData } from './ground-mesh.ts';
import { GARDEN_BEDS } from './garden-beds.ts';
import { GroundTiles } from './ground-tiles.ts';
import { createGroundMaterial, createPavedMaterial, type GroundMaterial } from './materials.ts';
import { HEDGE_FEET } from './hedge-foot.ts';
import { groundTextures } from './textures.ts';
import { createStreetScatter } from './street-scatter.ts';
import { createYard } from './yard.ts';
import { TONE_SIZE } from './yard-tone.ts';

/** Boden mit Straßen. Vereinfacht sich mit der Entfernung, hinter der letzten Stufe übernimmt die Fernsicht. */
const CELL = 125;
const LEVELS = [
  { until: 45, needs: 'neighbors' },
  { until: 260, needs: 'neighbors' },
  { until: 700, needs: 'neighbors' },
] as const;

const stores = new WeakMap<World, GroundTiles>();

/** Straßenfelder und Bodenmaterialien der geladenen Kacheln, auch für Gras und Pflanzen. */
export function groundTiles(world: World): GroundTiles {
  let tiles = stores.get(world);
  if (!tiles) stores.set(world, (tiles = new GroundTiles(world)));
  return tiles;
}

export const ground: LayerFactory = async (app, world) => {
  const textures = await groundTextures();
  const tiles = groundTiles(world);
  const template = createGroundMaterial(textures);
  const paved = createPavedMaterial(textures);
  const materials = new Map<string, { users: number; material: Promise<GroundMaterial> }>();
  const yard = await createYard(app, textures);
  const streets = createStreetScatter(app, world, tiles, yard.pieces);
  const beds = createStreetScatter(app, world, tiles, yard.pieces, GARDEN_BEDS);
  const hedges = createStreetScatter(app, world, tiles, yard.pieces, HEDGE_FEET);
  await app.add(() => ({
    update() {
      yard.update();
      streets.update();
      beds.update();
      hedges.update();
    },
  }));

  async function materialFor(data: TileData): Promise<GroundMaterial> {
    const [{ aerial }, { kinds, tone: colors }] = await Promise.all([world.maps.acquire(data), tiles.acquire(data)]);
    const map = new THREE.DataTexture(kinds, GROUND_PIXELS, GROUND_PIXELS, THREE.RedFormat);
    map.unpackAlignment = 1;
    map.needsUpdate = true;
    const tone = new THREE.DataTexture(colors ?? new Uint8Array(TONE_SIZE * TONE_SIZE * 4).fill(150), TONE_SIZE, TONE_SIZE);
    tone.colorSpace = THREE.SRGBColorSpace;
    tone.magFilter = tone.minFilter = THREE.LinearFilter;
    tone.needsUpdate = true;
    return Object.assign(template.clone() as GroundMaterial, { aerial, kinds: map, tone });
  }

  function acquire(data: TileData): Promise<GroundMaterial> {
    let item = materials.get(data.entry.id);
    if (!item) materials.set(data.entry.id, (item = { users: 0, material: materialFor(data) }));
    item.users++;
    return item.material;
  }

  function release(id: string): void {
    const item = materials.get(id)!;
    if (--item.users > 0) return;
    materials.delete(id);
    item.material.then((m) => (m.kinds!.dispose(), m.tone!.dispose(), m.dispose()), () => {});
    world.maps.release(id);
    tiles.release(id);
  }

  return {
    id: 'boden',
    replaces: 'ground',
    cellSize: CELL,
    levels: LEVELS,
    async build(cell, level): Promise<CellPart> {
      const { entry } = cell;
      const data = world.tile(entry);
      try {
        const material = await acquire(data);
        const column = cell.x - entry.ix * TILE_SIZE;
        const row = cell.z - entry.iz * TILE_SIZE;
        const mesh = await tiles.mesh({ tile: entry.id, column, row, size: CELL, level });
        const object = new THREE.Group();
        const land = new THREE.Mesh(geometryOf(mesh.terrain), material);
        const position = mesh.terrain.position;
        const uv = new Float32Array((position.length / 3) * 2);
        for (let i = 0; i < uv.length / 2; i++) {
          uv[i * 2] = (position[i * 3]! + column) / TILE_SIZE;
          uv[i * 2 + 1] = (position[i * 3 + 2]! + row) / TILE_SIZE;
        }
        land.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        object.add(land);
        if (mesh.paved) {
          const roads = new THREE.Mesh(geometryOf(mesh.paved), paved);
          roads.geometry.setAttribute('part', new THREE.BufferAttribute(mesh.paved.part, 4));
          roads.geometry.setAttribute('tone', new THREE.BufferAttribute(mesh.paved.tone, 1));
          object.add(roads);
        }
        for (const child of object.children) child.receiveShadow = true;
        return {
          object,
          dispose() {
            for (const child of object.children) (child as THREE.Mesh).geometry.dispose();
            release(entry.id);
          },
        };
      } catch (error) {
        release(entry.id);
        throw error;
      }
    },
    dispose() {
      streets.dispose();
      beds.dispose();
      hedges.dispose();
      yard.dispose();
      template.dispose();
      paved.dispose();
      tiles.dispose();
    },
  };
};

function geometryOf({ position, normal, index }: MeshData): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}
