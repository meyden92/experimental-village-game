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

/** Am Rand der Kachel fehlt die Umgebung nebenan. Dort gilt die eigene Farbe, nur Schatten und weiße Autos werden begrenzt, sonst sähe man die Kachelgrenze im Hof. */
const SEAM = { dark: 140, bright: 200 };

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

export function yardTone(kinds: Uint8Array, aerial: AerialSample): Uint8Array<ArrayBuffer> {
  const n = TONE_SIZE;
  const per = GROUND_PIXELS / n;
  const scale = aerial.size / n;
  const color = new Float32Array(n * n * 3);
  const light = new Float32Array(n * n).fill(-1);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      const a = (Math.floor((r + 0.5) * scale) * aerial.size + Math.floor((c + 0.5) * scale)) * 4;
      const [red, green, blue] = [aerial.data[a]!, aerial.data[a + 1]!, aerial.data[a + 2]!];
      color.set([red, green, blue], i * 3);
      // Nur Punkte ganz auf dem Belag und ohne Baumkrone darüber zählen.
      if (green > Math.max(red, blue) * 1.05) continue;
      let hard = 0;
      for (const y of [0.15, 0.5, 0.85]) for (const x of [0.15, 0.5, 0.85]) {
        if (kinds[Math.floor((r + y) * per) * GROUND_PIXELS + Math.floor((c + x) * per)]! < KIND['gravel-dark']) hard++;
      }
      if (hard >= 8) light[i] = red * 0.3 + green * 0.55 + blue * 0.15;
    }
  }

  const tone = new Uint8Array(n * n * 4);
  const around: number[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      around.length = 0;
      for (let y = Math.max(r - REACH, 0); y <= Math.min(r + REACH, n - 1); y++) {
        for (let x = Math.max(c - REACH, 0); x <= Math.min(c + REACH, n - 1); x++) {
          if (light[y * n + x]! >= 0 && (x - c) ** 2 + (y - r) ** 2 <= REACH * REACH) around.push(y * n + x);
        }
      }
      const at = i * 4;
      tone[at + 3] = 255;
      if (around.length < 3) {
        tone.set(color.subarray(i * 3, i * 3 + 3), at);
        continue;
      }
      around.sort((a, b) => light[a]! - light[b]!);
      const middle = Math.floor(around.length * SUNLIT);
      const mean = [0, 0, 0];
      const from = Math.max(middle - Math.ceil(around.length * 0.08), 0), to = Math.min(middle + Math.ceil(around.length * 0.08), around.length - 1);
      for (let k = from; k <= to; k++) for (let j = 0; j < 3; j++) mean[j]! += color[around[k]! * 3 + j]! / (to - from + 1);
      const sun = mean[0]! * 0.3 + mean[1]! * 0.55 + mean[2]! * 0.15;
      const lift = Math.max(DARKEST / Math.max(sun, 1), 1);
      const ratio = light[i]! < 0 ? 0 : light[i]! / sun;
      const own = lift > 1 ? 0 : smooth(OWN.none, OWN.from, ratio) * (1 - smooth(OWN.to, OWN.gone, ratio));
      const inside = smooth(0, REACH, Math.min(c, r, n - 1 - c, n - 1 - r));
      const seen = Math.max(color[i * 3]! * 0.3 + color[i * 3 + 1]! * 0.55 + color[i * 3 + 2]! * 0.15, 1);
      const limit = Math.min(Math.max(seen, SEAM.dark), SEAM.bright) / seen;
      for (let j = 0; j < 3; j++) {
        const clean = mean[j]! * lift * (1 - own) + color[i * 3 + j]! * own;
        tone[at + j] = Math.min(clean * inside + color[i * 3 + j]! * limit * (1 - inside), 255);
      }
    }
  }
  return tone;
}
