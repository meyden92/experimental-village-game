import type { SystemFactory } from '../core/app.ts';
import { createYardPlants } from './plants.ts';

/** Gehölze am Hof der 19a. Den Boden lädt src/ground/yard.ts, das Haus setzt src/houses ein. */
export const yard: SystemFactory = (app) => createYardPlants(app);
