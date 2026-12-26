/**
 * Koordinaten und Kachelraster. Einzige Stelle im Code, an der diese Zahlen stehen.
 *
 * Quelle: ETRS89/UTM32 (EPSG:25832), Höhen DHHN2016.
 * Spiel:  x = Ost, y = oben, z = Süd, in Metern.
 */
export const ORIGIN = { e: 668700, n: 5394300, h: 376 } as const;

/** Kantenlänge einer Kachel in Metern. */
export const TILE_SIZE = 250;

/** Höhenwerte pro Kachelkante: 1 m Abstand, beide Ränder enthalten. */
export const TERRAIN_SAMPLES = 251;

/** Bodenart-Pixel pro Kachelkante: 0,25 m je Pixel. */
export const GROUND_PIXELS = 1000;

export interface TileIndex {
  ix: number;
  iz: number;
}

export function utmToGame(e: number, n: number, h: number): [x: number, y: number, z: number] {
  // 0 - … statt -(…) vermeidet -0.
  return [e - ORIGIN.e, h - ORIGIN.h, 0 - (n - ORIGIN.n)];
}

export function gameToUtm(x: number, y: number, z: number): [e: number, n: number, h: number] {
  return [x + ORIGIN.e, ORIGIN.n - z, y + ORIGIN.h];
}

/** Kachel, in der ein Punkt liegt. Die Nordwestecke gehört dazu, Ost- und Südkante nicht. */
export function tileAt(x: number, z: number): TileIndex {
  return { ix: Math.floor(x / TILE_SIZE), iz: Math.floor(z / TILE_SIZE) };
}

export function tileId({ ix, iz }: TileIndex): string {
  return `${ix}_${iz}`;
}
