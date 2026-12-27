/** Format von public/night/lamps.json und lamps.bin, erzeugt von tools/props/lamps.ts */

export const LAMP_KINDS = ['laterne', 'laterne-alt', 'laterne-pilz'] as const;
export type LampKind = (typeof LAMP_KINDS)[number];

/** Eine Laterne: Art, Fuß x, y, z, Drehung in Grad */
export type LampRow = [kind: number, x: number, y: number, z: number, yaw: number];

export interface LampFile {
  version: 1;
  lamps: LampRow[];
}

/** Leuchtkopf im Modell: Höhe, Abstand vom Mast und halbe Größe (Breite, Höhe, Tiefe) der leuchtenden Fläche in m */
export const HEADS: Record<LampKind, { height: number; ahead: number }> = {
  laterne: { height: 6.13, ahead: 0.78 },
  'laterne-alt': { height: 7, ahead: 1.55 },
  'laterne-pilz': { height: 3.9, ahead: 0 },
};

/**
 * Häuser rings um eine Laterne: je Himmelsrichtung Entfernung und Höhe der ersten Wand, zwei Bytes.
 * Richtung i steht für den Winkel (i + 0,5) / BINS · 2π − π von atan(z, x).
 */
export const SHADE = { bins: 128, reach: 40, distance: 40 / 254, height: 0.1 } as const;

/** Ort des Leuchtkopfs. Die Modelle zeigen mit +z zur Straße. */
export function headOf([kind, x, y, z, yaw]: LampRow): [number, number, number] {
  const { height, ahead } = HEADS[LAMP_KINDS[kind]!];
  const angle = (yaw * Math.PI) / 180;
  return [x + ahead * Math.sin(angle), y + height, z + ahead * Math.cos(angle)];
}

/** public/night/doors.json, erzeugt von tools/houses/doors.ts: Lampen neben Haustüren, Ort und Richtung von der Wand weg in Grad */
export type DoorRow = [x: number, y: number, z: number, yaw: number];

export interface DoorFile {
  version: 1;
  doors: DoorRow[];
}
