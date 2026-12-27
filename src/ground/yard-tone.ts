import { GROUND_PIXELS } from '../world/grid.ts';
import { KIND, type AerialSample } from './kinds.ts';

/**
 * Farbton befestigter Flächen aus dem Luftbild, ohne Autos und Schatten: Was deutlich dunkler oder
 * heller ist als der sonnige Belag ringsum, bekommt dessen Ton.
 */
export const TONE_SIZE = 125;
/** Umkreis in Rasterpunkten zu 2 m. Größer als ein Kronenschatten, kleiner als ein Nachbarhof. */
const REACH = 7;
/** So viel vom Belag ringsum ist dunkler als der gesuchte Ton. Höher träfe weiße Autos. */
const SUNLIT = 0.72;
/** Dunkler ist selbst alter Asphalt in der Sonne nicht (sRGB, 0 bis 255): Hof liegt ganz im Schatten */
const DARKEST = 98;
/** Verhältnis zum Ton ringsum, in dem die eigene Farbe gilt; dazwischen weicher Übergang */
const OWN = { none: 0.74, from: 0.88, to: 1.12, gone: 1.25 };

/** Ein Belag in der Sonne ist hell und kaum bunt. Daran erkennt man ihn auch nebenan, wo die Bodenarten hier nicht bekannt sind. */
const PLAIN = { dark: 100, colorful: 0.3 };

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/**
 * `beside` sind die Luftbilder der acht Nachbarn, zeilenweise von Nordwest nach Südost, mit der eigenen Kachel in der Mitte.
 * Zum Rand hin zählt die Umgebung über die Kachelgrenze hinweg und allein nach der Farbe. Beide Kacheln rechnen dort
 * dasselbe, sonst sähe man die Grenze im Hof.
 */
export function yardTone(kinds: Uint8Array, aerial: AerialSample, beside: readonly (AerialSample | null)[] = []): Uint8Array<ArrayBuffer> {
  const n = TONE_SIZE;
  const per = GROUND_PIXELS / n;
  /** Raster mit einem Rand von REACH Punkten aus den Nachbarn */
  const wide = n + 2 * REACH;
  const color = new Float32Array(wide * wide * 3);
  /** Helligkeit des Belags nach den Bodenarten und nach der Farbe, sonst -1 */
  const light = new Float32Array(wide * wide).fill(-1);
  const plain = new Float32Array(wide * wide).fill(-1);
  for (let r = -REACH; r < n + REACH; r++) {
    for (let c = -REACH; c < n + REACH; c++) {
      const [tileX, tileZ] = [Math.floor(c / n), Math.floor(r / n)];
      const own = tileX === 0 && tileZ === 0;
      const from = own ? aerial : beside[(tileZ + 1) * 3 + tileX + 1];
      if (!from) continue;
      const i = (r + REACH) * wide + c + REACH;
      const scale = from.size / n;
      const a = (Math.floor((r - tileZ * n + 0.5) * scale) * from.size + Math.floor((c - tileX * n + 0.5) * scale)) * 4;
      const [red, green, blue] = [from.data[a]!, from.data[a + 1]!, from.data[a + 2]!];
      color.set([red, green, blue], i * 3);
      // Nur Punkte ganz auf dem Belag und ohne Baumkrone darüber zählen.
      if (green > Math.max(red, blue) * 1.05) continue;
      const bright = red * 0.3 + green * 0.55 + blue * 0.15;
      const most = Math.max(red, green, blue);
      if (bright > PLAIN.dark && most - Math.min(red, green, blue) < most * PLAIN.colorful) plain[i] = bright;
      if (!own) continue;
      let hard = 0;
      for (const y of [0.15, 0.5, 0.85]) for (const x of [0.15, 0.5, 0.85]) {
        if (kinds[Math.floor((r + y) * per) * GROUND_PIXELS + Math.floor((c + x) * per)]! < KIND['gravel-dark']) hard++;
      }
      if (hard >= 8) light[i] = bright;
    }
  }

  const around: number[] = [];
  /** Ton an einem Punkt aus dem sonnigen Belag ringsum, null ohne genug Belag */
  const toneAt = (i: number, paved: Float32Array): [number, number, number] | null => {
    around.length = 0;
    for (let y = -REACH; y <= REACH; y++) {
      for (let x = -REACH; x <= REACH; x++) {
        const k = i + y * wide + x;
        if (x * x + y * y <= REACH * REACH && paved[k]! >= 0) around.push(k);
      }
    }
    if (around.length < 3) return null;
    around.sort((a, b) => paved[a]! - paved[b]!);
    const middle = Math.floor(around.length * SUNLIT);
    const mean: [number, number, number] = [0, 0, 0];
    const from = Math.max(middle - Math.ceil(around.length * 0.08), 0), to = Math.min(middle + Math.ceil(around.length * 0.08), around.length - 1);
    for (let k = from; k <= to; k++) for (let j = 0; j < 3; j++) mean[j]! += color[around[k]! * 3 + j]! / (to - from + 1);
    const sun = mean[0] * 0.3 + mean[1] * 0.55 + mean[2] * 0.15;
    const lift = Math.max(DARKEST / Math.max(sun, 1), 1);
    const ratio = paved[i]! < 0 ? 0 : paved[i]! / sun;
    const own = lift > 1 ? 0 : smooth(OWN.none, OWN.from, ratio) * (1 - smooth(OWN.to, OWN.gone, ratio));
    return mean.map((v, j) => v * lift * (1 - own) + color[i * 3 + j]! * own) as [number, number, number];
  };

  const tone = new Uint8Array(n * n * 4);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = (r + REACH) * wide + c + REACH;
      const seen = [color[i * 3]!, color[i * 3 + 1]!, color[i * 3 + 2]!] as const;
      const inside = smooth(0, REACH, Math.min(c, r, n - 1 - c, n - 1 - r));
      const own = inside > 0 ? (toneAt(i, light) ?? seen) : seen;
      const shared = inside < 1 ? (toneAt(i, plain) ?? seen) : seen;
      const at = (r * n + c) * 4;
      for (let j = 0; j < 3; j++) tone[at + j] = Math.min(own[j]! * inside + shared[j]! * (1 - inside), 255);
      tone[at + 3] = 255;
    }
  }
  return tone;
}
