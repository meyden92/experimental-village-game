import { quality } from '../core/quality.ts';

/**
 * Menge je Grafikstufe. Auf hohen Stufen reicht der Staub weiter, dichter wird er nicht: Sonst sähe es nach
 * Schneetreiben aus.
 */
export const LIFE = {
  mac: { dust: 700, /** Breite des Kastens um die Kamera in m */ dustWide: 9, midges: 5, lamps: 9, /** Tiere je Schwarm */ each: 80, butterflies: 7, moths: 6 },
  hoch: { dust: 2100, dustWide: 14, midges: 9, lamps: 14, each: 130, butterflies: 14, moths: 12 },
  max: { dust: 5200, dustWide: 20, midges: 14, lamps: 20, each: 190, butterflies: 24, moths: 18 },
}[quality.name];
