import { quality } from '../core/quality.ts';

/** Aufwand für Nacht und Wetter je Stufe der Grafik */
export const LEVEL = {
  mac: {
    /** Laternen mit Licht und Plätze je Rasterzelle, ein Vielfaches von 4 */
    lamps: 48, perCell: 4,
    /** Regentropfen, Schneeflocken und Spritzer am Boden */
    drops: 6000, flakes: 9000, splashes: 160,
  },
  hoch: { lamps: 96, perCell: 8, drops: 22000, flakes: 32000, splashes: 500 },
  max: { lamps: 128, perCell: 8, drops: 50000, flakes: 80000, splashes: 1200 },
}[quality.name];
