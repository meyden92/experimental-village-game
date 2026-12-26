/**
 * Grundfarbe je Bodenart, über das dunkle Luftbild gelegt. Nahes Gelände und Fernsicht nutzen
 * dieselben Werte; nach einer Änderung `npm run world:far` ausführen.
 */
export const GROUND_TINT = 0.45;
export const GROUND_COLORS: Record<string, number> = {
  building: 0x8d857a,
  asphalt: 0x6d6d6e,
  paving: 0x9a948b,
  gravel: 0xa79d8b,
  soil: 0x6e5a43,
  lawn: 0x6b8a3c,
  meadow: 0x7c9148,
  field: 0x8a8a4e,
  forest: 0x40572c,
  water: 0x3c5358,
  bed: 0x6b6a3c,
};
