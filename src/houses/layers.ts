/** Texturebenen und Materialrollen der Häuser. Reihenfolge wie in tools/houses/textures.py. */

/** Kantenlänge einer Ebene in Metern [u, v]. */
export const LAYERS = {
  plain: [1, 1],
  renderCoarse: [1.2, 1.2],
  renderFine: [1.2, 1.2],
  renderOld: [1.2, 1.2],
  pantile: [2.4, 2.72],
  waveTile: [2.4, 2.72],
  beaver: [2.52, 2.24],
  boards: [1.6, 1.6],
  timber: [1, 1],
  trapezoid: [2, 2],
  brick: [1.4, 1.4],
  concrete: [2.4, 2.4],
  felt: [2, 2],
  solar: [1.012, 1.732],
} as const satisfies Record<string, readonly [number, number]>;

export type LayerName = keyof typeof LAYERS;
export const LAYER_NAMES = Object.keys(LAYERS) as LayerName[];
export const LAYER_COUNT = LAYER_NAMES.length;

/**
 * Art der Oberfläche; steuert den Zweig im Shader. painted: lackiertes Tor, aged: angelaufenes Blech,
 * tile: einzeln gebauter Dachziegel, plank: Holzschalung an der Wand, multiwall: lichtdurchlässige Stegplatte.
 */
export const KIND = { solid: 0, render: 1, roof: 2, glass: 3, frosted: 4, skylight: 5, lamp: 6, painted: 7, aged: 8, tile: 9, plank: 10, multiwall: 11 } as const;
export type Kind = (typeof KIND)[keyof typeof KIND];

/** Dachziegel je Ebene in u und v, für die Farbstreuung je Ziegel. */
export const TILES_PER_LAYER = 8;

export interface Surface {
  layer: number;
  /** sRGB, 0 bis 1 */
  color: readonly [number, number, number];
  /** Aufschlag auf die Rauheit der Textur, -1 bis 1 */
  rough: number;
  metal: number;
  kind: Kind;
}

const layerIndex = new Map(LAYER_NAMES.map((name, i) => [name, i]));

export function layerOf(name: LayerName): number {
  return layerIndex.get(name)!;
}

export function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function surface(layer: LayerName, hex: string, options: Partial<Pick<Surface, 'rough' | 'metal' | 'kind'>> = {}): Surface {
  return { layer: layerOf(layer), color: rgb(hex), rough: 0, metal: 0, kind: KIND.solid, ...options };
}
