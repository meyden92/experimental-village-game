import { buildPlant, SPECIES, SPECIES_NAMES, type PlantLevel } from './shape.ts';

/** Baut alle Arten einmal beim Start. */
const levels: PlantLevel[][] = SPECIES_NAMES.map((name, i) => buildPlant(SPECIES[name], 101 + i * 37));
const buffers = levels.flat().flatMap(({ leaves, wood }) => [leaves, ...(wood ? [wood] : [])])
  .flatMap((m) => [m.position.buffer, m.normal.buffer, m.uv.buffer, m.extra.buffer, m.index.buffer]);
self.postMessage(levels, { transfer: buffers });
