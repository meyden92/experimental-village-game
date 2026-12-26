import { COVER, COVER_HEIGHT } from '../ground/cover.ts';
import { fillRing, KIND } from '../ground/kinds.ts';
import { GROUND_PIXELS, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import { fieldsIn } from './data.ts';

/** Trägt die Felder in Bodenarten und Bewuchs einer Kachel ein, läuft im Worker des Bodens. */

const N = GROUND_PIXELS;
const PER_METER = N / TILE_SIZE;
/** Breite des hohen Rains außerhalb der Saat und so weit ragt er hinein, in Metern */
const VERGE = { out: 1.7, in: 0.35 };

const around = ({ ix, iz }: TileIndex, reach = 0) =>
  fieldsIn(ix * TILE_SIZE - reach, iz * TILE_SIZE - reach, (ix + 1) * TILE_SIZE + reach, (iz + 1) * TILE_SIZE + reach);

function maskOf(tile: TileIndex): Uint8Array {
  const mask = new Uint8Array(N * N);
  for (const { rings, crop } of around(tile)) {
    const [outer, ...holes] = rings;
    const value = crop === 'potato' || crop === 'maize' ? 1 : 2;
    fillRing(outer!, tile.ix * TILE_SIZE, tile.iz * TILE_SIZE, PER_METER, N, (i) => void (mask[i] = value));
    for (const hole of holes) fillRing(hole, tile.ix * TILE_SIZE, tile.iz * TILE_SIZE, PER_METER, N, (i) => void (mask[i] = 0));
  }
  return mask;
}

/** Auf bestellter Fläche liegt offener Boden, was vom Acker übrig bleibt, ist Feldrain oder Brache. */
export function applyFieldKinds(kinds: Uint8Array, tile: TileIndex): void {
  const mask = maskOf(tile);
  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i];
    if (mask[i]) {
      if (kind === KIND.meadow || kind === KIND.crop || kind === KIND.peat || kind === KIND.soil || kind === KIND.lawn) kinds[i] = mask[i] === 1 ? KIND.peat : KIND.crop;
    } else if (kind === KIND.crop || kind === KIND.peat) kinds[i] = KIND.meadow;
  }
}

/** Am Feldrand mäht niemand: Das Gras steht hoch und läuft ungleich in den Acker aus. */
export function applyFieldCover(cover: Uint8Array, tile: TileIndex): void {
  const [x0, z0] = [tile.ix * TILE_SIZE, tile.iz * TILE_SIZE];
  const mask = maskOf(tile);
  for (const { rings } of around(tile, VERGE.out)) {
    for (const ring of rings) {
      ring.forEach(([ax, az], i) => {
        const [bx, bz] = ring[(i + 1) % ring.length]!;
        const [ex, ez] = [bx - ax, bz - az];
        const long = ex * ex + ez * ez || 1;
        const c0 = Math.max(Math.floor((Math.min(ax, bx) - VERGE.out - x0) * PER_METER), 0), c1 = Math.min(Math.ceil((Math.max(ax, bx) + VERGE.out - x0) * PER_METER), N - 1);
        const r0 = Math.max(Math.floor((Math.min(az, bz) - VERGE.out - z0) * PER_METER), 0), r1 = Math.min(Math.ceil((Math.max(az, bz) + VERGE.out - z0) * PER_METER), N - 1);
        // Lange schräge Kanten: je Zeile nur die Spalten nahe der Linie
        const reach = (VERGE.out * Math.sqrt(long)) / Math.max(Math.abs(ez), 1e-3);
        for (let r = r0; r <= r1; r++) {
          const z = z0 + (r + 0.5) / PER_METER;
          const middle = Math.abs(ez) < 1e-3 ? null : ax + ((z - az) / ez) * ex;
          const from = middle === null ? c0 : Math.max(c0, Math.floor((middle - reach - x0) * PER_METER));
          const to = middle === null ? c1 : Math.min(c1, Math.ceil((middle + reach - x0) * PER_METER));
          for (let c = from; c <= to; c++) {
            const x = x0 + (c + 0.5) / PER_METER;
            const t = Math.min(Math.max(((x - ax) * ex + (z - az) * ez) / long, 0), 1);
            const distance = Math.hypot(ax + ex * t - x, az + ez * t - z);
            const k = r * N + c, at = k * 4;
            // Die eigene Zufallswelle macht den Rand unregelmäßig
            const wave = 0.5 + 0.25 * Math.sin(x * 0.9 + z * 0.4) + 0.25 * Math.sin(z * 1.7 - x * 0.63);
            if (mask[k]) {
              if (distance > VERGE.in * (0.3 + 1.4 * wave)) continue;
              cover[at] = 150;
              cover[at + 2] = COVER.meadow;
            } else if (cover[at] === 0 || cover[at + 2] !== COVER.meadow || distance > VERGE.out) continue;
            const high = (0.2 + 0.26 * wave) * (1 - 0.6 * Math.max(distance / VERGE.out - 0.45, 0));
            cover[at + 1] = Math.max(cover[at + 1]!, (high / COVER_HEIGHT) * 255);
            cover[at + 3] = Math.max(cover[at + 3]!, 12 + 26 * wave);
          }
        }
      });
    }
  }
}
