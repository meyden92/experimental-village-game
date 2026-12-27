/** public/traffic/lanes.json, erzeugt von tools/traffic/build.ts: Fahrspuren und Abbiegebögen der ganzen Gemeinde */

/** Vorfahrt: Wer die höhere Zahl hat, fährt zuerst. Bei gleicher gilt rechts vor links. */
export const RANKS = { side: 1, through: 2, main: 3, ring: 4 } as const;

/**
 * Punkte in Zentimetern (x, z, dann Unterschiede zum vorigen Punkt), Tempo in km/h, Vorfahrt, 1 für einen Bogen an einer
 * Kreuzung, Nummern der Spuren danach, der Bögen mit Vorrang und aller Bögen, die diesen kreuzen
 */
export type LaneRow = [points: number[], speed: number, rank: number, turn: 0 | 1, next: number[], yields: number[], crosses: number[]];

/** Engstelle: Spur, von, bis (m) und dasselbe für die Gegenspur. Nur eine Richtung fährt zugleich. */
export type NarrowRow = [lane: number, from: number, to: number, other: number, otherFrom: number, otherTo: number];

/** Brücke: Spur, von, bis (m), Höhe am Anfang und am Ende (cm). Der Boden darunter ist der Graben. */
export type DeckRow = [lane: number, from: number, to: number, start: number, end: number];

export interface LaneFile {
  version: 1;
  decks: DeckRow[];
  narrow: NarrowRow[];
  lanes: LaneRow[];
}
