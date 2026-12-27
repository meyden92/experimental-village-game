/**
 * Mischt die Fellfarbe aus den Karten in public/cat/muster.webp, geschrieben von tools/cat/modell/muster.py.
 * Läuft im Worker, siehe coat.worker.ts. Farben sind sRGB von 0 bis 1, wie in der gemalten Textur.
 */
import { isRedCoat, type CatLook, type CoatColor } from '../look.ts';

type Rgb = readonly [number, number, number];

/** Reihenfolge der Karten im Bild, muss `KARTEN` in muster.py entsprechen */
const MAPS = ['skin', 'pale', 'mackerel', 'classic', 'spotted', 'white', 'patches', 'points'] as const;
type MapName = (typeof MAPS)[number];

export interface CoatMaps {
  /** Kantenlänge der Felltextur. Die Karten sind halb so groß. */
  size: number;
  /** Gemalte rote Katze, RGBA */
  painted: Uint8ClampedArray;
  /** Helligkeit der Strähnen, 128 ist die Umgebung */
  detail: Uint8Array;
  masks: Record<MapName, Uint8Array>;
}

interface Palette {
  /** Fell zwischen den Streifen, in den Streifen, an Bauch und Kinn */
  ground: Rgb;
  mark: Rgb;
  pale: Rgb;
  /** Ganz ohne Muster */
  solid: Rgb;
}

const hex = (value: number): Rgb => [(value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
const palette = (ground: number, mark: number, pale: number, solid: number): Palette => ({ ground: hex(ground), mark: hex(mark), pale: hex(pale), solid: hex(solid) });

export const PALETTES: Record<CoatColor, Palette> = {
  red: palette(0xcd9156, 0x8a4a22, 0xe6c79c, 0xc27f45),
  cream: palette(0xe3c7a0, 0xc79b6c, 0xf0dfc6, 0xdfc19a),
  black: palette(0x51473e, 0x1c1715, 0x857767, 0x2a2523),
  grey: palette(0x9a9a9b, 0x595c63, 0xc2c0bc, 0x71757d),
  brown: palette(0x9b7f5f, 0x33271d, 0xcdb594, 0x59402e),
  cinnamon: palette(0xc79a68, 0x5e3a22, 0xe2c8a2, 0x9c6741),
  silver: palette(0xc3c1bc, 0x3b3a3a, 0xe2e0da, 0xa7a7a6),
  white: palette(0xe6e0d6, 0xd9cfc0, 0xebe6dd, 0xe6e0d6),
};
const WHITE: Rgb = [0.905, 0.88, 0.84];
/** Körperfarbe einer Siamkatze */
const POINT_BODY: Rgb = hex(0xdccbb2);
/** Wie Farbstoff im Haar: Rot verliert in den Schatten zwischen den Strähnen weniger als Blau. */
const STRANDS: Rgb = [0.85, 1.05, 1.2];
/** Breite des Übergangs von Weiß zur Farbe, als Anteil des Reglers */
const EDGE = 0.022;
/** So weit ist Schildpatt rot, der Rest dunkel. */
const TORTIE = 0.42;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (value: number, from: number, to: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const luminance = ([r, g, b]: Rgb) => 0.3 * r + 0.59 * g + 0.11 * b;

/** Die dunkle und die rote Hälfte einer Schildpattkatze. Verdünnte Farben haben auch ein verdünntes Rot. */
function tortie(color: CoatColor): [Palette, Palette] {
  const diluted = color === 'grey' || color === 'cream' || color === 'silver' || color === 'white';
  const dark = color === 'red' ? 'black' : color === 'cream' || color === 'white' ? 'grey' : color;
  return [PALETTES[dark], PALETTES[diluted ? 'cream' : 'red']];
}

/** Farbton der ganzen Katze, für Lider, Ohrhaare und den Kontrast aus der Ferne */
export function tones(look: CatLook): { lid: Rgb; lidDeep: Rgb; tuft: Rgb; dark: number } {
  const own = PALETTES[look.color];
  const face = look.white >= 85 ? WHITE : look.pattern === 'solid' ? own.solid : look.pattern === 'points' ? mixed(POINT_BODY, own.mark, 0.8) : look.pattern === 'tortie' ? mixed(tortie(look.color)[0].solid, tortie(look.color)[1].ground, 0.35) : own.ground;
  return {
    lid: mixed(face, WHITE, 0.12), lidDeep: mixed(face, [0, 0, 0], 0.22), tuft: mixed(face, WHITE, look.pattern === 'solid' ? 0.35 : 0.6),
    dark: 1 - smooth(luminance(look.pattern === 'solid' ? own.solid : own.ground), 0.2, 0.55),
  };
}
const mixed = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Zerlegt das Graustufenbild. `pixels` ist RGBA, 2048 breit und dreimal so hoch. */
export function readMaps(painted: Uint8ClampedArray, pixels: Uint8ClampedArray, size: number): CoatMaps {
  const half = size / 2;
  const detail = new Uint8Array(size * size);
  for (let i = 0; i < detail.length; i++) detail[i] = pixels[i * 4]!;
  const masks = Object.fromEntries(MAPS.map((name, at) => {
    const out = new Uint8Array(half * half);
    const [left, top] = [(at % 2) * half, size + (at >> 1) * half];
    for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) out[y * half + x] = pixels[((top + y) * size + left + x) * 4]!;
    return [name, out];
  })) as unknown as CoatMaps['masks'];
  return { size, painted, detail, masks };
}

/** Schreibt die Fellfarbe als RGBA nach `out`. */
export function mixCoat(maps: CoatMaps, look: CatLook, out: Uint8ClampedArray): void {
  const { size, painted, detail, masks } = maps;
  if (isRedCoat(look)) return out.set(painted);
  const own = PALETTES[look.color];
  const { pattern } = look;
  const redTabby = look.color === 'red' && pattern === 'mackerel';
  const [dark, red] = tortie(look.color);
  const pointed = mixed(own.mark, own.solid, 0.5);
  // Unter dunklem Fell sind Nase und Ohren dunkel, unter hellem rosa.
  const nose = pattern === 'points' || pattern === 'solid' ? smooth(luminance(pattern === 'points' ? pointed : own.solid), 0.6, 0.15) : smooth(luminance(own.ground), 0.6, 0.3) * 0.45;
  const white = look.white / 100;
  const marks = masks[pattern === 'classic' || pattern === 'spotted' ? pattern : 'mackerel'];
  const half = size / 2;
  const color = [0, 0, 0];
  const set = (from: Rgb) => ((color[0] = from[0]), (color[1] = from[1]), (color[2] = from[2]));
  const blend = (to: Rgb, t: number) => {
    for (let k = 0; k < 3; k++) color[k] = lerp(color[k]!, to[k]!, t);
  };

  for (let y = 0; y < size; y++) {
    // Karten halber Größe weich vergrößern, sonst werden die Ränder treppig.
    const v = Math.min(half - 1.001, Math.max(0, (y - 0.5) / 2));
    const row = Math.floor(v);
    const down = v - row;
    for (let x = 0; x < size; x++) {
      const u = Math.min(half - 1.001, Math.max(0, (x - 0.5) / 2));
      const column = Math.floor(u);
      const right = u - column;
      const at = row * half + column;
      const read = (mask: Uint8Array) =>
        ((mask[at]! * (1 - right) + mask[at + 1]! * right) * (1 - down) + (mask[at + half]! * (1 - right) + mask[at + half + 1]! * right) * down) / 255;

      const i = y * size + x;
      const to = i * 4;
      const order = read(masks.white);
      const strand = (detail[i]! - 127.5) / 255;
      let relief = 1;
      if (redTabby && order > 0.25) {
        // Das gemalte Rot trägt schon alle Strähnen und Streifen.
        color[0] = painted[to]! / 255;
        color[1] = painted[to + 1]! / 255;
        color[2] = painted[to + 2]! / 255;
        relief = 0;
      } else if (pattern === 'solid') {
        set(own.solid);
        blend(own.pale, read(masks.pale) * 0.08);
      } else if (pattern === 'points') {
        set(POINT_BODY);
        blend(pointed, read(masks.points) * 0.94);
      } else if (pattern === 'tortie') {
        const share = smooth(read(masks.patches), TORTIE + 0.02, TORTIE - 0.02);
        set(red.ground);
        blend(red.mark, read(marks) * 0.7);
        blend(dark.solid, 1 - share);
      } else {
        set(own.ground);
        blend(own.pale, read(masks.pale) * 0.85);
        blend(own.mark, read(marks) * 0.94);
      }
      const bright = white <= 0 ? 0 : white >= 1 ? 1 : smooth(order, white + EDGE, white - EDGE);
      if (bright > 0) {
        blend(WHITE, bright);
        // Weißes Fell mit vollem Schatten zwischen den Strähnen sähe schmutzig aus.
        relief = lerp(relief, 0.55, bright);
      }
      const skin = read(masks.skin);
      for (let k = 0; k < 3; k++) {
        const fur = color[k]! * (1 + strand * STRANDS[k]! * relief);
        const bare = (painted[to + k]! / 255) * (1 - nose * (0.55 + 0.1 * (k === 0 ? 1 : 0)));
        out[to + k] = lerp(fur, bare, skin) * 255;
      }
      out[to + 3] = 255;
    }
  }
}
