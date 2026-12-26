import { buildPlant, FORMS, type PlantLevel } from './shape.ts';

/** Baut alle Formen einmal beim Start. */
const levels: PlantLevel[][] = FORMS.map(({ shape, seed }) => buildPlant(shape, seed));
const buffers = levels.flat().flatMap(({ leaves, wood }) => [leaves, ...(wood ? [wood] : [])])
  .flatMap((m) => [m.position.buffer, m.normal.buffer, m.uv.buffer, m.extra.buffer, m.index.buffer]);
self.postMessage(levels, { transfer: buffers });
