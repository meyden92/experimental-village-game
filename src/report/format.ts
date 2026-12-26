import type { CameraPoint } from '../world/schema.ts';

/** Eine Meldung aus dem Spiel, wie sie in welt/meldungen/<id>/meldung.json steht. Anleitung: docs/meldungen.md */

export type Vector = [x: number, y: number, z: number];

/** Etwas, das am Pin liegt oder dicht daneben, das nächste zuerst */
export interface Nearby {
  kind: 'building' | 'prop' | 'fence' | 'sign' | 'tree' | 'hedge' | 'road' | 'plot' | 'water' | 'yard-plant' | 'cat';
  /** ALKIS- oder OSM-Kennung, Name des Modells oder Art der Pflanze */
  id: string;
  /** Wie es im Spiel genannt wird */
  label: string;
  /** Meter bis zum Rand, 0 mitten darin */
  distance: number;
  /** Wo der Eintrag steht, etwa `public/props/-3_-3.json items[12]` */
  source?: string;
  /** Lage und Maße aus der Quelle */
  data?: Record<string, unknown>;
}

export interface Pin {
  /** Was der Pin nach Ansicht des Spiels trifft, null beim Himmel */
  label: string | null;
  /** Bild, auf dem er gesetzt wurde, Index in `views` */
  view: number;
  /** Stelle im Bild, 0 bis 1 von links oben */
  screen: [number, number];
  /** Weltmeter, null beim Himmel */
  position: Vector | null;
  normal: Vector | null;
  /** ETRS89 / UTM 32 und Höhe, für den Vergleich mit Luftbild und Flurkarte */
  utm: Vector | null;
  heightAboveGround: number | null;
  tile: string | null;
  /** Bodenart aus ground.png unter dem Pin */
  ground: string | null;
  /** Kennung des nächsten Kollisionskörpers bis 25 cm */
  collider: string | null;
  /** Netze der Szene, die der Blick dort trifft: Namen vom Netz nach oben, zuletzt das Material */
  meshes: string[];
  nearby: Nearby[];
}

export interface View {
  image: string;
  /** Dasselbe Bild mit eingezeichneten Pins, wenn es welche gibt */
  marked?: string;
  /** Wie in data/cameras.json: Höhen über Boden */
  camera: Pick<CameraPoint, 'position' | 'target' | 'fov'>;
  /** Fertig für `npm run shot -- --at` */
  at: string;
  /** Fenster in CSS-Pixeln */
  size: [number, number];
}

export interface Game {
  /** Stand von main, mit dem die Seite geladen wurde */
  commit: string;
  mood: string;
  backend: string;
  /** Schalter der Adresszeile */
  query: string;
  cat: { position: Vector; yaw: number; mode: string };
  street: string | null;
}

export interface Draft {
  note: string;
  game: Game;
  views: View[];
  pins: Pin[];
}

export interface Report extends Draft {
  version: 1;
  id: string;
  /** ISO 8601 */
  createdAt: string;
  status: 'open' | 'fixed';
  /** Antwort von Claude, steht im Spiel bei der Meldung */
  answer?: string;
  /** Nummer des Pull Requests mit der Behebung */
  pr?: number;
  changedAt?: string;
}

/** Was das Spiel an den Entwicklungsserver schickt. Bilder als data:-Adressen, gleiche Reihenfolge wie `views`. */
export interface Upload {
  draft: Draft;
  images: { plain: string; marked?: string }[];
}

export const ENDPOINT = '/__meldungen';

/** Text für `npm run shot -- --at`, ohne den Namen davor */
export const viewText = ({ position, target, fov }: View['camera']): string => [...position, ...target, fov].join(',');
