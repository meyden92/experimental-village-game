/**
 * Alle größeren Texturen des Spiels an einer Stelle. `npm run textures` macht aus jeder eine Datei, die die
 * Grafikkarte gepackt behält (ein Viertel des Speichers). Ohne diese Dateien lädt das Spiel die Bilder selbst.
 * Reine Daten ohne three.js: Diese Datei liest auch Node.
 */

/** Bilder in public/ground/, Reihenfolge = Ebene in den Texturstapeln. */
export const GROUND_LAYERS = [
  'asphalt',
  'asphalt-fine',
  'slabs',
  'pavers',
  'pavers-bone',
  'gravel',
  'gravel-fine',
  'soil',
  'peat',
  'lawn',
  'meadow',
  'leaves',
  'cobbles',
  'concrete',
  'limestone',
  'pebbles',
  'slab-grey',
  'slab-red',
  'moss',
] as const;
/** Bilder in public/ground/leaves/ und public/ground/bark/ */
export const LEAVES = ['linden', 'birch', 'fruit', 'oak', 'ash', 'spruce', 'pine', 'thuja', 'privet', 'laurel'] as const;
export const BARKS = ['oak', 'pine', 'birch', 'willow'] as const;
/** Wie `sheets` in public/yard/scatter.json */
const SCATTER = ['bermuda', 'tuft', 'dry', 'moss', 'dandelion', 'dock', 'nettle', 'celandine', 'periwinkle'] as const;
/** Bögen der Gartenpflanzen, Reihenfolge wie PAGES in tools/yard/ground/garden.py */
export const GARDEN = ['border', 'vegetable', 'blossom'] as const;
/** Rinden je Art in public/yard/plants/ */
const YARD_PLANTS = { lime: ['wood0'], bush: ['wood0'], spruce: ['wood0'], shrub: ['wood0'] } as const;

export interface TextureSet {
  /** Bilder unter public/, je Ebene eines. Bei `sheet` ein einziges, das die Ebenen nebeneinander und untereinander trägt. */
  readonly images: readonly string[];
  /** Graue Bilder, die zur Deckung werden */
  readonly alpha?: readonly string[];
  /** Kante einer Ebene in Bildpunkten */
  readonly size: number;
  /** Kante, wenn die Bilder ungepackt laden müssen. In voller Größe wäre der Speicher sonst zu knapp. */
  readonly looseSize?: number;
  /** Farbe; sonst Messwerte wie Relief, Rauheit oder Masken */
  readonly srgb: boolean;
  readonly sheet?: { readonly columns: number; readonly rows: number };
  /** Eine einzelne Textur statt eines Stapels */
  readonly single?: true;
}

const stack = (folder: string, names: readonly string[], kind: string) => names.map((name) => `${folder}/${name}_${kind}.webp`);
const props = (name: string, size: number, rows: number) => {
  const sheet = { columns: 4, rows };
  return {
    [`${name}color`]: { images: [`textures/props/${name}color.webp`], alpha: [`textures/props/${name}alpha.webp`], size, srgb: true, sheet },
    [`${name}normal`]: { images: [`textures/props/${name}normal.webp`], size, srgb: false, sheet },
  };
};

const single = (image: string, size: number, srgb: boolean): TextureSet => ({ images: [image], size, srgb, single: true });
const yardPlants = Object.entries(YARD_PLANTS).flatMap(([species, woods]) => ['leaf', ...woods].flatMap((part) => {
  const image = (kind: string) => `yard/plants/${species}_${part}_${kind}.webp`;
  return [
    [`${species}-${part}-color`, single(image('c'), part === 'leaf' ? 2048 : 1024, true)],
    [`${species}-${part}-normal`, single(image('n'), 1024, false)],
  ] as const;
}));

export const TEXTURE_SETS: Readonly<Record<string, TextureSet>> = {
  'ground-color': { images: stack('ground', GROUND_LAYERS, 'c'), size: 2048, looseSize: 1024, srgb: true },
  'ground-normal': { images: stack('ground', GROUND_LAYERS, 'n'), size: 2048, looseSize: 1024, srgb: false },
  'leaves-color': { images: stack('ground/leaves', LEAVES, 'c'), alpha: stack('ground/leaves', LEAVES, 'a'), size: 1024, srgb: true },
  'leaves-normal': { images: stack('ground/leaves', LEAVES, 'n'), size: 1024, srgb: false },
  'bark-color': { images: stack('ground/bark', BARKS, 'c'), size: 512, srgb: true },
  'bark-normal': { images: stack('ground/bark', BARKS, 'n'), size: 512, srgb: false },
  scatter: { images: stack('yard/scatter', SCATTER, 'c'), alpha: stack('yard/scatter', SCATTER, 'a'), size: 1024, srgb: true },
  garden: { images: stack('yard/scatter', GARDEN, 'c'), alpha: stack('yard/scatter', GARDEN, 'a'), size: 2048, looseSize: 1024, srgb: true },
  'yard-mask': { images: ['yard/ground-mask.webp'], alpha: ['yard/ground-gravel.webp'], size: 4096, srgb: false, single: true },
  'house-mask': single('yard/house-mask.webp', 4096, false),
  'house-19-mask': single('yard/house-19-mask.webp', 4096, false),
  'houses-albedo': { images: ['houses/albedo.webp'], size: 2048, looseSize: 1024, srgb: true, sheet: { columns: 2, rows: 7 } },
  'houses-surface': { images: ['houses/surface.jpg'], size: 2048, looseSize: 1024, srgb: false, sheet: { columns: 2, rows: 7 } },
  'houses-wear': { images: ['houses/wear.webp'], size: 1024, srgb: false, sheet: { columns: 1, rows: 2 } },
  ...Object.fromEntries(yardPlants),
  ...props('', 512, 5),
  ...props('scan-', 1024, 11),
};

/** Ordner unter public/ mit den gepackten Dateien, nicht in Git */
export const TEXTURE_FOLDER = 'packed';
/** Inhalt von index.json: Name der Textur, Datei. Unter `startKey` steht dazu die kleine Fassung für den Start. */
export type TextureIndex = Record<string, string>;
export const startKey = (id: string): string => `${id}/start`;
/** Mit einem Viertel der Kante beginnt das Spiel, das sind 6 % der Daten. Was kleiner ist als `SMALLEST_SHRUNK`, lädt gleich ganz. */
export const START_STEPS = 2;
export const SMALLEST_SHRUNK = 512;
