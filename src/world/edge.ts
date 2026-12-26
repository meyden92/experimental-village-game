import * as THREE from 'three/webgpu';
import { TILE_SIZE, tileId } from './grid.ts';
import type { CellPart, LayerFactory, Solid } from './layer.ts';

/** Unsichtbare Wand am Rand der Daten. Dahinter gibt es nur noch gemaltes Umland. */
const WALL = { height: 60, depth: 40, thickness: 1 };

export const worldEdge: LayerFactory = (_app, world) => {
  const known = new Set(world.index.tiles.map((t) => t.id));
  const geometry = new THREE.BoxGeometry(TILE_SIZE, WALL.height + WALL.depth, WALL.thickness);
  geometry.translate(0, (WALL.height - WALL.depth) / 2, 0);
  const half = TILE_SIZE / 2;
  return {
    id: 'rand',
    cellSize: TILE_SIZE,
    levels: [{ until: 60, needs: 'none' }],
    build({ entry, id }): CellPart | null {
      const solids: Solid[] = [];
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        if (known.has(tileId({ ix: entry.ix + dx, iz: entry.iz + dz }))) continue;
        const matrix = new THREE.Matrix4().makeRotationY(dx === 0 ? 0 : Math.PI / 2);
        matrix.setPosition(half + dx * half, 0, half + dz * half);
        solids.push({ id: `${id} ${dx} ${dz}`, geometry, matrix, blocksCamera: false });
      }
      return solids.length > 0 ? { solids, dispose() {} } : null;
    },
    dispose: () => geometry.dispose(),
  };
};
