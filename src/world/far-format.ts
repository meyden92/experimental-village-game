/**
 * Fernsicht der ganzen Gemeinde: public/far/, erzeugt von tools/world/far.ts.
 * far.bin enthält hintereinander Gelände, Häuser und Bäume, je Kachel in der
 * Reihenfolge von far.json. Alle Zahlen Little Endian.
 */
export const FAR_VERSION = 1;

/** Höhen je Kachelkante im Abstand von 25 m, Ränder enthalten, Int16 in cm */
export const FAR_SAMPLES = 11;

/** Hausecke, drei je Dreieck: Int16 x, y, z in 1/64 m ab der Kachelecke, dann Farbe als RGB565 */
export const HOUSE_VERTEX = { bytes: 8, scale: 1 / 64 };

/** Baum: Uint16 x, z in 1/128 m ab der Kachelecke, Int16 y in cm, Uint8 Höhe in 1/6 m, Uint8 Radius in 1/16 m; Bit 15 von x: Nadelbaum */
export const FAR_TREE = { bytes: 8, position: 1 / 128, y: 0.01, height: 1 / 6, radius: 1 / 16 };

/** Pixel des Übersichtsbilds je Kachel */
export const OVERVIEW_PIXELS = 64;

export interface FarTile {
  ix: number;
  iz: number;
  built: boolean;
  /** Hausecken in far.bin */
  corners: number;
  trees: number;
}

export interface FarIndex {
  version: typeof FAR_VERSION;
  /** Kleinste Kachel und Größe des Rasters in overview.webp */
  grid: { ix: number; iz: number; columns: number; rows: number };
  tiles: FarTile[];
}
