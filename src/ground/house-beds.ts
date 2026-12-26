import type { TileProps } from '../props/format.ts';
import { expandItem } from '../props/format.ts';
import { GROUND_PIXELS, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import type { Plot } from '../world/schema.ts';
import { fillRing, hash, KIND } from './kinds.ts';
import { drift } from './drift.ts';

/**
 * Staudenbeete im ganzen Ort. Beete aus Karte und Bestandsplan bleiben, wo sie sind. Dazu bekommt rund die
 * Hälfte der Gärten schmale Beete an der Hauswand, wo sonst Rasen bis an den Sockel liefe. Die sind erfunden:
 * Das Luftbild löst sie unter der Dachkante nicht auf. In erfassten Blöcken gilt nur der Plan.
 */

const N = GROUND_PIXELS;
const PER = N / TILE_SIZE;
/** Tiefe der Beete an der Hauswand in Metern */
const DEPTH = 1.15;
/** Anteil der Grundstücke mit Beet am Haus */
const SHARE = 0.55;
/** So weit bleibt das Beet von Gegenständen weg, die an der Wand stehen. */
const CLEAR = 0.7;

export function houseBeds(kinds: Uint8Array, classes: Uint8Array, building: number, plots: Iterable<Plot>, props: TileProps | null, { ix, iz }: TileIndex, surveyed: (x: number, z: number) => boolean): void {
  const [x0, z0] = [ix * TILE_SIZE, iz * TILE_SIZE];
  const taken = new Uint8Array(N * N);
  for (const row of props?.items ?? []) {
    const { x, z } = expandItem(props!, row);
    const reach = Math.ceil(CLEAR * PER), [c, r] = [Math.floor((x - x0) * PER), Math.floor((z - z0) * PER)];
    for (let j = Math.max(r - reach, 0); j <= Math.min(r + reach, N - 1); j++) for (let i = Math.max(c - reach, 0); i <= Math.min(c + reach, N - 1); i++) taken[j * N + i] = 1;
  }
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
