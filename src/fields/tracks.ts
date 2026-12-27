import { COVER, COVER_HEIGHT } from '../ground/cover.ts';
import { KIND, type AerialSample } from '../ground/kinds.ts';
import { GROUND_PIXELS, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import type { Road } from '../world/schema.ts';
import { drift } from './scatter.ts';

/**
 * Feldwege: zwei Fahrspuren aus feinem Kies, dazwischen ein Grasstreifen, daneben Wiese.
 * Läuft im Worker des Bodens, nach den Bodenarten und nach dem Bewuchs.
 */

const N = GROUND_PIXELS;
const PER_METER = N / TILE_SIZE;
/** Maße quer zum Weg in Metern: halber Mittelstreifen, so weit prüft das Luftbild den Rand, Schutz neben anderen Straßen */
const TRACK = { middle: 0.34, reach: 14, keep: 0.8 };
/** Dunkler als so (0 bis 255) ist im Luftbild kein befahrener Schotter, sondern Bewuchs. */
const GROWN = 125;
/** So weit unter den ersten Halmen am Rand liegt noch Kies, in Metern */
const SOD = 0.3;

const PAVED = new Set(['asphalt', 'concrete', 'paving_stones']);
export const isTrack = ({ cls, surface }: Pick<Road, 'cls' | 'surface'>): boolean => cls === 'track' && !PAVED.has(surface ?? '');

/** Ruft `visit` für jedes Pixel bis `reach` Meter neben dem Weg auf, mit dem Abstand zur Mitte. Knicke kommen mehrfach. */
function along(road: Road, tile: TileIndex, reach: number, visit: (k: number, distance: number, x: number, z: number) => void): void {
  const [x0, z0] = [tile.ix * TILE_SIZE, tile.iz * TILE_SIZE];
  for (let i = 0; i + 1 < road.line.length; i++) {
    const [ax, , az] = road.line[i]!, [bx, , bz] = road.line[i + 1]!;
    const [ex, ez] = [bx - ax, bz - az];
    const long = ex * ex + ez * ez;
    if (long === 0) continue;
    const r0 = Math.max(Math.floor((Math.min(az, bz) - reach - z0) * PER_METER), 0), r1 = Math.min(Math.ceil((Math.max(az, bz) + reach - z0) * PER_METER), N - 1);
    const c0 = Math.max(Math.floor((Math.min(ax, bx) - reach - x0) * PER_METER), 0), c1 = Math.min(Math.ceil((Math.max(ax, bx) + reach - x0) * PER_METER), N - 1);
    for (let r = r0; r <= r1; r++) {
      const z = z0 + (r + 0.5) / PER_METER;
      for (let c = c0; c <= c1; c++) {
        const x = x0 + (c + 0.5) / PER_METER;
        const t = Math.min(Math.max(((x - ax) * ex + (z - az) * ez) / long, 0), 1);
        const distance = Math.hypot(ax + ex * t - x, az + ez * t - z);
        if (distance < reach) visit(r * N + c, distance, x, z);
      }
    }
  }
}

/** Abstand jedes Pixels zur Mitte des nächsten Feldwegs und dessen halbe Breite; `null`, wo keiner die Kachel berührt. */
function trackField(roads: readonly Road[], tile: TileIndex): { distance: Float32Array; half: Float32Array } | null {
  const tracks = roads.filter(isTrack);
  if (!tracks.length) return null;
  const distance = new Float32Array(N * N).fill(Infinity), half = new Float32Array(N * N);
  for (const road of tracks) {
    along(road, tile, TRACK.reach, (k, d) => {
      if (d < distance[k]!) [distance[k], half[k]] = [d, road.width / 2];
    });
  }
  // Andere Straßen gehen vor, auch an der Einmündung.
  for (const road of roads) {
    if (isTrack(road) || road.cls === 'path') continue;
    along(road, tile, road.width / 2 + TRACK.keep, (k) => void (distance[k] = Infinity));
  }
  return { distance, half };
}

/** Anteil des Mittelstreifens von 0 (blanker Kies) bis 1; manche Strecken sind kahl gefahren. */
const middleAt = (x: number, z: number, d: number): number => {
  const wide = TRACK.middle * (0.25 + 1.25 * drift(x, z, 11)) * (0.7 + 0.6 * drift(x + 40, z - 70, 1.7));
  return Math.min(Math.max((wide - d) / 0.16 + 0.5, 0), 1);
};
/** Wie dicht das Gras auf dem Weg steht, 0 bis 1 */
const patchAt = (x: number, z: number): number => drift(x + 300, z, 0.9) * 0.6 + drift(x, z + 300, 3.1) * 0.4;
/** Wo der Kies aufhört, ausgefranst */
const edgeAt = (x: number, z: number, half: number): number => half - 0.3 + 0.55 * drift(x - 90, z + 20, 2.3) + 0.3 * drift(x, z, 0.8);

export function applyTrackKinds(kinds: Uint8Array, tile: TileIndex, roads: readonly Road[], aerial: AerialSample | null): void {
  const field = trackField(roads, tile);
  if (!field) return;
  const [x0, z0] = [tile.ix * TILE_SIZE, tile.iz * TILE_SIZE];
  for (let k = 0; k < kinds.length; k++) {
    const d = field.distance[k]!;
    if (d === Infinity || kinds[k] === KIND.water) continue;
    const c = k % N, r = (k - c) / N;
    const x = x0 + (c + 0.5) / PER_METER, z = z0 + (r + 0.5) / PER_METER;
    const edge = edgeAt(x, z, field.half[k]!);
    if (d < edge + SOD) {
      // Grün wird der Boden erst dort, wo Halme dicht stehen, sonst lägen kahle grüne Flecken im Kies.
      // Um das Gras mischt sich dunkle Erde in den Kies. In der Spur selbst sähe sie aus wie Pfützen.
      const middle = middleAt(x, z, d);
      const grown = middle > 0.85 && patchAt(x, z) > 0.38;
      const earthy = middle > 0.35 || d > edge + 0.05;
      kinds[k] = grown ? KIND.lawn : earthy ? KIND['gravel-dark'] : KIND['gravel-fine'];
      continue;
    }
    // Der Datensatz führt neben Feldwegen oft Asphalt, wo das Luftbild Gras zeigt.
    if (kinds[k]! >= KIND.soil) continue;
    if (d < edge + 0.9 || !aerial) {
      if (d < edge + 0.9) kinds[k] = KIND.meadow;
      continue;
    }
    const { size, data } = aerial;
    const a = (Math.floor((r * size) / N) * size + Math.floor((c * size) / N)) * 4;
    if ((data[a]! + data[a + 1]! + data[a + 2]!) / 3 < GROWN) kinds[k] = KIND.meadow;
  }
}

/** Im Mittelstreifen steht niedriges, trockenes Gras, am Rand des Wegs läuft die Wiese licht aus. */
export function applyTrackCover(cover: Uint8Array, tile: TileIndex, roads: readonly Road[]): void {
  const field = trackField(roads, tile);
  if (!field) return;
  const [x0, z0] = [tile.ix * TILE_SIZE, tile.iz * TILE_SIZE];
  for (let k = 0; k < field.distance.length; k++) {
    const d = field.distance[k]!;
    if (d > field.half[k]! + 1.6) continue;
    const c = k % N, r = (k - c) / N, at = k * 4;
    const x = x0 + (c + 0.5) / PER_METER, z = z0 + (r + 0.5) / PER_METER;
    const edge = edgeAt(x, z, field.half[k]!);
    const patch = patchAt(x, z);
    if (d < edge) {
      const middle = middleAt(x, z, d);
      // Auch auf dem Kies hält sich zum Rand hin einzelnes Gras.
      const rim = Math.max(1 - (edge - d) / 0.35, 0) * 0.5;
      cover[at] = 255 * Math.min(Math.max(middle * (0.35 + 0.9 * patch), rim * patch), 1);
      cover[at + 1] = ((0.03 + 0.09 * patch * Math.max(middle, rim)) / COVER_HEIGHT) * 255;
      cover[at + 2] = COVER.lawn;
      cover[at + 3] = 178;
    } else if (d < edge + 0.9 && cover[at]! < 110) {
      // Wo vorher Asphalt lag, steht noch kein Halm.
      cover[at] = 130 + 100 * patch;
      cover[at + 1] = ((0.06 + 0.12 * patch) / COVER_HEIGHT) * 255;
      cover[at + 2] = COVER.meadow;
      cover[at + 3] = 110;
    } else if (cover[at + 2] === COVER.meadow) {
      const out = Math.min((d - edge) / 1.1, 1);
      cover[at] = cover[at]! * (0.75 + 0.25 * out);
      cover[at + 1] = Math.min(cover[at + 1]!, ((0.06 + 0.3 * out) / COVER_HEIGHT) * 255);
      cover[at + 3] = Math.max(cover[at + 3]!, 110 * (1 - out));
    }
  }
}
