import type { TileProps } from '../props/format.ts';
import { expandItem } from '../props/format.ts';
import { GROUND_PIXELS, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import type { Plot, Tree } from '../world/schema.ts';
import { inRing } from '../world/survey.ts';
import { fillRing, hash, KIND } from './kinds.ts';
import { drift, generator } from './drift.ts';
import { edgesAt, type RoadField } from './roads.ts';

/**
 * Beete im ganzen Ort. Beete aus Karte und Bestandsplan bleiben, wo sie sind. Dazu bekommt rund die
 * Hälfte der Gärten schmale Beete an der Hauswand, wo sonst Rasen bis an den Sockel liefe. Die sind erfunden:
 * Das Luftbild löst sie unter der Dachkante nicht auf. In erfassten Blöcken gilt nur der Plan.
 */

const N = GROUND_PIXELS;
const PER = N / TILE_SIZE;
export type Point = [number, number];
/** Umriss eines Gemüsebeets; die Reihen laufen an seiner längsten Kante entlang. */
export type Patch = Point[];
/** Tiefe der Beete an der Hauswand in Metern */
const DEPTH = 1.15;
/** Anteil der Grundstücke mit Beet am Haus */
const SHARE = 0.55;
/** So weit bleibt das Beet von Gegenständen weg, die an der Wand stehen. */
const CLEAR = 0.7;

/** Gegenstände und Bäume samt Abstand als Raster */
function occupied(props: TileProps | null, trees: Iterable<Tree>, x0: number, z0: number): Uint8Array {
  const taken = new Uint8Array(N * N);
  const block = (x: number, z: number, reach: number) => {
    const at = (value: number) => Math.min(Math.max(Math.floor(value * PER), 0), N - 1);
    if (x + reach < x0 || z + reach < z0 || x - reach > x0 + TILE_SIZE || z - reach > z0 + TILE_SIZE) return;
    for (let j = at(z - reach - z0); j <= at(z + reach - z0); j++) taken.fill(1, j * N + at(x - reach - x0), j * N + at(x + reach - x0) + 1);
  };
  for (const row of props?.items ?? []) {
    const { x, z } = expandItem(props!, row);
    block(x, z, CLEAR);
  }
  for (const { x, z, r } of trees) block(x, z, Math.max(r * 0.8, 0.6));
  return taken;
}

export function houseBeds(kinds: Uint8Array, classes: Uint8Array, building: number, plots: Iterable<Plot>, props: TileProps | null, { ix, iz }: TileIndex, surveyed: (x: number, z: number) => boolean): void {
  const [x0, z0] = [ix * TILE_SIZE, iz * TILE_SIZE];
  const taken = occupied(props, [], x0, z0);
  // Streifen um die Häuser: von jedem Randpixel des Hauses aus
  const deep = Math.ceil(DEPTH * PER);
  const near = new Uint8Array(N * N);
  for (let r = 1; r < N - 1; r++) {
    for (let c = 1; c < N - 1; c++) {
      const i = r * N + c;
      if (classes[i] !== building || (classes[i - 1] === building && classes[i + 1] === building && classes[i - N] === building && classes[i + N] === building)) continue;
      for (let j = Math.max(r - deep, 0); j <= Math.min(r + deep, N - 1); j++) {
        for (let k = Math.max(c - deep, 0); k <= Math.min(c + deep, N - 1); k++) if ((j - r) ** 2 + (k - c) ** 2 <= deep * deep) near[j * N + k] = 1;
      }
    }
  }
  for (const plot of plots) {
    if ((plot.use !== 'residential' && plot.use !== 'farm') || hash(`${plot.id}beet`) > SHARE) continue;
    fillRing(plot.ring, x0, z0, PER, N, (i) => {
      if (!near[i] || taken[i] || kinds[i] !== KIND.lawn) return;
      const x = x0 + ((i % N) + 0.5) / PER, z = z0 + (Math.floor(i / N) + 0.5) / PER;
      // Nicht um das ganze Haus: Stücke von einigen Metern
      if (drift(x, z, 5.5) >= 0.42 && !surveyed(x, z)) kinds[i] = KIND.bed;
    });
  }
}

/** Anteil der Wohngrundstücke mit Gemüsebeet, Versuche je Grundstück und Abstand der Prüfpunkte in Metern */
const VEGETABLES = { share: 0.34, tries: 14, step: 0.3 } as const;

/** Erfundene Gemüsebeete: wo hinter dem Haus auf dem Rasen genug Platz ist, längs zum Grundstück */
export function vegetablePatches(kinds: Uint8Array, field: RoadField | null, plots: Iterable<Plot>, props: TileProps | null, trees: Iterable<Tree>, tile: TileIndex, surveyed: (x: number, z: number) => boolean): Patch[] {
  const [x0, z0] = [tile.ix * TILE_SIZE, tile.iz * TILE_SIZE];
  let taken: Uint8Array | null = null;
  const found: Patch[] = [];
  const free = (x: number, z: number): boolean => {
    const c = Math.floor((x - x0) * PER), r = Math.floor((z - z0) * PER);
    return c >= 0 && r >= 0 && c < N && r < N && kinds[r * N + c] === KIND.lawn && !taken![r * N + c];
  };
  for (const plot of plots) {
    if ((plot.use !== 'residential' && plot.use !== 'farm') || hash(`${plot.id}gemuese`) > VEGETABLES.share) continue;
    const xs = plot.ring.map(([x]) => x), zs = plot.ring.map(([, z]) => z);
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    if (right < x0 || bottom < z0 || left > x0 + TILE_SIZE || top > z0 + TILE_SIZE) continue;
    taken ??= occupied(props, trees, x0, z0);
    const random = generator(Math.floor(hash(`${plot.id}platz`) * 2 ** 31));
    const [ux, uz] = longest(plot.ring);
    const long = 1.6 + random() * 1.3, wide = 0.8 + random() * 0.5;
    const at = (cx: number, cz: number, a: number, b: number): Point => [cx + ux * a - uz * b, cz + uz * a + ux * b];
    for (let t = 0; t < VEGETABLES.tries; t++) {
      const cx = left + random() * (right - left), cz = top + random() * (bottom - top);
      if (surveyed(cx, cz) || !inRing(cx, cz, plot.ring)) continue;
      // Nicht im Vorgarten
      if (field && edgesAt(field, tile, cx, cz).paved < 3.1) continue;
      let fits = true;
      for (let a = -long - 0.4; fits && a <= long + 0.4; a += VEGETABLES.step) for (let b = -wide - 0.4; fits && b <= wide + 0.4; b += VEGETABLES.step) {
        const p = at(cx, cz, a, b);
        fits = free(...p) && inRing(...p, plot.ring);
      }
      if (!fits) continue;
      const ring = [at(cx, cz, -long, -wide), at(cx, cz, long, -wide), at(cx, cz, long, wide), at(cx, cz, -long, wide)];
      fillRing(ring, x0, z0, PER, N, (i) => void (kinds[i] = KIND.soil));
      found.push(ring);
      break;
    }
  }
  return found;
}

/** Richtung der längsten Kante, Einheitslänge */
export function longest(ring: readonly (readonly number[])[]): Point {
  let best: Point = [1, 0], most = 0;
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(bx! - ax!, bz! - az!);
    if (length > most) [best, most] = [[(bx! - ax!) / length, (bz! - az!) / length], length];
  });
  return best;
}
