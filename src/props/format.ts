import catalogData from './catalog.json' with { type: 'json' };
import trinkets from './kram.json' with { type: 'json' };

/** Dateiformat der Ausstattung und was sich daraus ableitet. Beschreibung: docs/ausstattung.md */

/** Kollisionsquader: Mitte x, y, z, Breite, Höhe, Tiefe, Drehung in Grad, kletterbar */
export type SolidBox = readonly [number, number, number, number, number, number, number, number];

export interface Model {
  /** Breite, Höhe, Tiefe in m */
  size: readonly [number, number, number];
  triangles: readonly number[];
  boxes: readonly SolidBox[];
}

/** Ausstattung aus tools/props/models und Kleinkram aus tools/mischief/models.py */
export const catalog = { ...catalogData, ...trinkets } as unknown as Record<string, Model>;

/** Ein Gegenstand: Modell, x, z, Drehung in Grad, Farbe (-1: keine), Maßstab */
export type ItemRow = [model: number, x: number, z: number, yaw: number, color?: number, scale?: number];
/** Ein gerades Stück Zaun oder Mauer: Feld, Pfosten (-1: keiner), Anfang, Ende, Endpfosten 0 oder 1 */
export type FenceRow = [panel: number, post: number, x1: number, z1: number, x2: number, z2: number, endPost: number];
/** Ein beschriftetes Schild: Art, x, z, Drehung in Grad, Text */
export type SignRow = [kind: 'strasse' | 'ort', x: number, z: number, yaw: number, text: string];

/** Eine Leitung von Mast zu Mast: Anfang, Ende */
export type WireRow = [x1: number, z1: number, x2: number, z2: number];

/** Inhalt von public/props/<Kachel>.json */
export interface TileProps {
  version: 1;
  models: string[];
  colors: string[];
  items: ItemRow[];
  fences: FenceRow[];
  signs: SignRow[];
  /** fehlt, wo keine Masten stehen */
  wires?: WireRow[];
}

/** So lang ist ein Zaunfeld im Modell. In der Welt wird es auf die passende Länge gezogen. */
export const PANEL = 2.5;

/** Ein aufgestelltes Modell. Zaunfelder beginnen bei x, z und laufen in Richtung yaw. */
export interface Placed {
  model: string;
  x: number;
  z: number;
  /** Bogenmaß, um y, gegen den Uhrzeigersinn von oben */
  yaw: number;
  /** Streckung in Längsrichtung, nur bei Zaunfeldern ungleich `scale` */
  length: number;
  scale: number;
  color: string | null;
  /** Länge in m, über die ein Zaunfeld dem Gelände folgt; 0 bei allem, was gerade steht */
  span: number;
  /** Steht auf einem Tisch: Fußpunkt des Tischs und Höhe der Platte darüber in m */
  on?: { x: number; z: number; y: number };
}

/** Zerlegt ein Zaunstück in Felder und Pfosten. */
export function expandFence(props: TileProps, [panel, post, x1, z1, x2, z2, endPost]: FenceRow): Placed[] {
  const length = Math.hypot(x2 - x1, z2 - z1);
  const count = Math.max(1, Math.ceil(length / PANEL - 0.04));
  const yaw = Math.atan2(-(z2 - z1), x2 - x1);
  const span = length / count;
  const placed: Placed[] = [];
  for (let i = 0; i <= count; i++) {
    const x = x1 + ((x2 - x1) * i) / count;
    const z = z1 + ((z2 - z1) * i) / count;
    const common = { x, z, yaw, scale: 1, color: null };
    if (i < count) placed.push({ ...common, model: props.models[panel]!, length: span / PANEL, span });
    if (post >= 0 && (i < count || endPost)) placed.push({ ...common, model: props.models[post]!, length: 1, span: 0 });
  }
  return placed;
}

export const WIRE = 'leitung';

/** Eine Leitung ist ein einziges, lang gezogenes Teil, das an beiden Masten auf gleicher Höhe hängt. */
export function expandWire([x1, z1, x2, z2]: WireRow): Placed {
  const span = Math.hypot(x2 - x1, z2 - z1);
  return { model: WIRE, x: x1, z: z1, yaw: Math.atan2(-(z2 - z1), x2 - x1), length: span / PANEL, scale: 1, color: null, span };
}

/** Mitte einer Leitung; sie entscheidet, zu welcher Kachel und Zelle sie gehört. */
export function wireCenter([x1, z1, x2, z2]: WireRow): [number, number] {
  return [(x1 + x2) / 2, (z1 + z2) / 2];
}

export function expandItem(props: TileProps, [model, x, z, yaw, color = -1, scale = 1]: ItemRow): Placed {
  return {
    model: props.models[model]!,
    x,
    z,
    yaw: (yaw * Math.PI) / 180,
    length: scale,
    scale,
    color: props.colors[color] ?? null,
    span: 0,
  };
}

/** Mitte eines Zaunstücks; sie entscheidet, zu welcher Kachel und Zelle es gehört. */
export function fenceCenter([, , x1, z1, x2, z2]: FenceRow): [number, number] {
  return [(x1 + x2) / 2, (z1 + z2) / 2];
}

/** Inhalt von public/props/index.json */
export interface PropIndex {
  tiles: string[];
  /** Beschriftungen als `<Art>:<Text>` */
  texts: string[];
}

/** So viel Luft (m) unter einem Zaunfeld fällt nicht auf. */
const FENCE_AIR = 0.03;
const FENCE_STEP = 0.4;

/**
 * Höhe am Ursprung und Steigung nach +x. Zaunfelder sind gerade: Sinkt das Gelände zwischen ihren Enden ab,
 * rutscht das Feld so weit nach unten, dass es an der tiefsten Stelle aufsitzt. Leitungen hängen frei.
 */
export function groundLine({ model, x, z, yaw, span, on }: Placed, heightAt: (x: number, z: number) => number): { y: number; slope: number } {
  if (on) return { y: heightAt(on.x, on.z) + on.y, slope: 0 };
  const y = heightAt(x, z);
  if (span <= 0) return { y, slope: 0 };
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  const slope = (heightAt(x + c * span, z - s * span) - y) / span;
  if (model === WIRE) return { y, slope };
  const count = Math.ceil(span / FENCE_STEP);
  let air = 0;
  for (let i = 1; i < count; i++) {
    const at = (span * i) / count;
    air = Math.max(air, y + slope * at - heightAt(x + c * at, z - s * at));
  }
  return { y: y - Math.max(0, air - FENCE_AIR), slope };
}
