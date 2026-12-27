import { quality } from '../core/quality.ts';

/** Aufwand für Nacht und Wetter je Stufe der Grafik */
export const LEVEL = {
  mac: {
    /** Laternen mit Licht und Plätze je Rasterzelle, ein Vielfaches von 4 */
    lamps: 48, perCell: 4,
    /** Lampen neben Haustüren, die ihre Wand und den Boden erhellen */
    doors: 24,
    /** Regentropfen, Schneeflocken und Spritzer am Boden */
    drops: 9000, flakes: 14000, splashes: 160,
    /** Echte Schatten im Laternenlicht: Zahl und Größe der Karten, wie viele davon jedes Mal neu entstehen und nach wie vielen Bildern, Proben je Bildpunkt */
    maps: 1, mapSize: 1024, mapsLive: 1, mapEvery: 2, mapTaps: 8,
    /** Schritte durch den Nebel im Laternenlicht und in den Strahlen der Sonne, Schritte der Spiegelung in Pfützen */
    mist: 0, shafts: 16, mirror: 40,
  },
  hoch: { lamps: 96, perCell: 8, doors: 64, drops: 26000, flakes: 32000, splashes: 500, maps: 4, mapSize: 2048, mapsLive: 1, mapEvery: 1, mapTaps: 16, mist: 12, shafts: 32, mirror: 64 },
  max: { lamps: 128, perCell: 12, doors: 110, drops: 60000, flakes: 80000, splashes: 1200, maps: 9, mapSize: 2048, mapsLive: 2, mapEvery: 1, mapTaps: 24, mist: 24, shafts: 56, mirror: 96 },
}[quality.name];
