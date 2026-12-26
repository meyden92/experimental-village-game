import type { SystemFactory } from '../core/app.ts';
import { createYardPlants } from './plants.ts';

/** Der von Hand gebaute Hof der Neuburger Straße 19a. Den Boden lädt src/ground/yard.ts. */
export const yard: SystemFactory = (app) => createYardPlants(app);
