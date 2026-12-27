import type { SystemFactory } from '../core/app.ts';
import { emptyWorld } from './empty-world.ts';
import { worldEdge } from './edge.ts';
import { FarView } from './far-view.ts';
import { canopy } from '../fields/canopy.ts';
import { propLayer, propSolidLayer } from '../props/index.ts';
import type { LayerFactory } from './layer.ts';
import { ground } from '../ground/index.ts';
import { plants, plantSolids } from '../ground/plants/index.ts';
import { reeds } from '../ground/reeds.ts';
import { houses, houseSolids } from '../houses/index.ts';
import { loadIndex } from './tile-source.ts';
import { World } from './world.ts';

/**
 * Alles, was in der Welt steht. Ein Paket ersetzt hier seinen schlichten Vorläufer
 * oder hängt seine Schichten an.
 */
const LAYERS: readonly LayerFactory[] = [
  worldEdge,
  ground,
  canopy,
  houseSolids,
  houses,
  plants,
  plantSolids,
  reeds,
  propLayer,
  propSolidLayer,
];

export const streamedWorld: SystemFactory = async (app) => {
  const index = await loadIndex();
  if (index) return World.create(app, index, await FarView.load(), LAYERS);
  console.warn('Keine Kacheln unter public/world/, zeige die leere Welt. Siehe docs/entwicklung.md');
  return emptyWorld(app);
};
