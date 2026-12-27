/**
 * Datenformate der Welt. Dieses Schema ist die verbindliche Fassung;
 * docs/datenformate.md erklärt sie. Das Spiel importiert hieraus nur Typen,
 * geprüft wird mit `npm run world:check`.
 */
import { z } from 'zod';
import { ORIGIN, TILE_SIZE } from './grid.ts';

export const FORMAT_VERSION = 1;

const meters = z.number();
/** [x, z] in Weltmetern */
const point2 = z.tuple([meters, meters]);
/** [x, y, z] in Weltmetern */
const point3 = z.tuple([meters, meters, meters]);
/** Offener Ring: Der erste Punkt wird am Ende nicht wiederholt. */
const ring2 = z.array(point2).min(3);
const ring3 = z.array(point3).min(3);
const line3 = z.array(point3).min(2);
const id = z.string().min(1);
const hexColor = z.string().regex(/^#[0-9a-f]{6}$/);

export const buildingSchema = z.strictObject({
  id,
  /** structure: Überdachungen, Carports und andere Bauwerke (ALKIS 51009) */
  kind: z.enum(['building', 'structure']),
  /** ALKIS-Schlüssel, z. B. 31001_1000 für Wohnhaus */
  use: z.string(),
  street: z.string().nullable(),
  number: z.string().nullable(),
  roof: z.enum(['flat', 'shed', 'gable', 'hip', 'other']),
  baseY: meters,
  eaveY: meters,
  ridgeY: meters,
  storeys: z.int().min(1),
  footprint: ring2,
  holes: z.array(ring2).optional(),
  /** Flächen aus LoD2, von außen gesehen gegen den Uhrzeigersinn. */
  surfaces: z.array(
    z.strictObject({
      t: z.enum(['roof', 'wall', 'ground']),
      ring: ring3,
      holes: z.array(ring3).optional(),
    }),
  ),
  roofColor: hexColor.nullable(),
  solar: z.array(ring3),
  /** Gelände rings um das Haus, [x, y, z]; steht nicht in der Datei, src/world/settle.ts misst es beim Laden. */
  ground: z.array(z.tuple([meters, meters, meters])).optional(),
});

export const roadSchema = z.strictObject({
  id,
  /** OSM-Klasse, z. B. residential, service, track, footway */
  cls: z.string(),
  name: z.string().nullable(),
  width: z.number().positive(),
  /** OSM-Belag, null wenn unbekannt */
  surface: z.string().nullable(),
  /** [links, rechts] in Linienrichtung: befestigte Breite neben der Fahrbahn */
  sidewalk: z.tuple([z.number().min(0), z.number().min(0)]).optional(),
  /** Die Straße folgt hier ihrer Linie und nicht dem Gelände. */
  bridge: z.boolean().optional(),
  line: line3,
});

export const plotSchema = z.strictObject({
  id,
  /** Nutzung laut ALKIS */
  use: z
    .enum([
      'residential',
      'farm',
      'commercial',
      'public',
      'sport',
      'road',
      'path',
      'field',
      'meadow',
      'forest',
      'water',
      'other',
    ])
    .optional(),
  ring: ring2,
  holes: z.array(ring2).optional(),
});

export const treeSchema = z.strictObject({
  x: meters,
  /** Boden am Stamm */
  y: meters,
  z: meters,
  /** Höhe */
  h: z.number().positive(),
  /** Kronenradius */
  r: z.number().positive(),
  /** shrub: Strauch unter etwa 2,5 m, der zu keiner Hecke gehört */
  type: z.enum(['deciduous', 'conifer', 'shrub', 'unknown']),
});

export const hedgeSchema = z.strictObject({
  line: line3,
  w: z.number().positive(),
  h: z.number().positive(),
});

export const waterSchema = z.discriminatedUnion('kind', [
  z.strictObject({ id, kind: z.literal('line'), width: z.number().positive(), line: line3 }),
  z.strictObject({ id, kind: z.literal('area'), ring: ring3, holes: z.array(ring3).optional() }),
]);

/** public/world/tiles/<ix>_<iz>/tile.json */
export const tileSchema = z.strictObject({
  buildings: z.array(buildingSchema),
  roads: z.array(roadSchema),
  plots: z.array(plotSchema),
  trees: z.array(treeSchema),
  hedges: z.array(hedgeSchema),
  waters: z.array(waterSchema),
});

export const tileEntrySchema = z.strictObject({
  id: z.string().regex(/^-?\d+_-?\d+$/),
  ix: z.int(),
  iz: z.int(),
  /** Tiefster und höchster Punkt von Gelände, Gebäuden und Bäumen */
  minY: meters,
  maxY: meters,
  /** enthält mindestens ein Gebäude */
  built: z.boolean(),
  /** berührt das Gemeindegebiet */
  inside: z.boolean(),
  counts: z.strictObject({
    buildings: z.int().min(0),
    roads: z.int().min(0),
    plots: z.int().min(0),
    trees: z.int().min(0),
    hedges: z.int().min(0),
    waters: z.int().min(0),
  }),
});

/** public/world/index.json */
export const worldIndexSchema = z.strictObject({
  version: z.literal(FORMAT_VERSION),
  origin: z.strictObject({
    e: z.literal(ORIGIN.e),
    n: z.literal(ORIGIN.n),
    h: z.literal(ORIGIN.h),
  }),
  tileSize: z.literal(TILE_SIZE),
  /** y = heightMin + heightStep * Rohwert aus terrain.bin */
  heightMin: meters,
  heightStep: z.number().positive(),
  attribution: z.array(z.string()).min(1),
  /** Der Pixelwert in ground.png ist der Index in dieser Liste. */
  groundClasses: z.array(z.string()).min(1).max(256),
  /** Gemeindegrenze */
  boundary: z.array(ring2),
  tiles: z.array(tileEntrySchema),
});

/** data/cameras.json */
export const camerasSchema = z.array(
  z.strictObject({
    id: z.string().regex(/^[a-z0-9-]+$/),
    name: z.string(),
    /** [x, Höhe über Boden, z] */
    position: point3,
    /** [x, Höhe über Boden, z] */
    target: point3,
    fov: z.number().min(10).max(120),
  }),
);

export type Building = z.infer<typeof buildingSchema>;
export type Road = z.infer<typeof roadSchema>;
export type Plot = z.infer<typeof plotSchema>;
export type Tree = z.infer<typeof treeSchema> & { leaf?: 'evergreen' | 'cushion' | 'birch' | 'linden' };
/** `leaf` steht nur an Hecken und Bäumen aus einer Bestandsliste, sonst wählt die Lage die Art. */
export type Hedge = z.infer<typeof hedgeSchema> & { leaf?: 'privet' | 'thuja' };
export type Water = z.infer<typeof waterSchema>;
export type Tile = z.infer<typeof tileSchema>;
export type TileEntry = z.infer<typeof tileEntrySchema>;
export type WorldIndex = z.infer<typeof worldIndexSchema>;
export type CameraPoint = z.infer<typeof camerasSchema>[number];
