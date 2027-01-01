import { quality } from '../core/quality.ts';

/** Aufwand für Rauch und tropfende Rinnen je Grafikstufe */
export const ROOFS = {
  mac: { /** rauchende Schornsteine, Schwaden je Schornstein, Sichtweite in m */ plumes: 14, puffs: 40, sight: 170, /** Tropfen und Spritzer zugleich, Umkreis in m */ drops: 110, near: 13 },
  hoch: { plumes: 32, puffs: 60, sight: 320, drops: 260, near: 20 },
}[quality.name];
