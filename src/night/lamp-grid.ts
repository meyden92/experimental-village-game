/** Welche Laternen in der Nähe leuchten und welche davon ein Bildpunkt überhaupt ansehen muss. */

export interface Lamp {
  position: readonly [number, number, number];
  color: readonly [number, number, number];
  /** Zeile in lamps.bin */
  row: number;
  /** Lampe an einer Haustür: Richtung von der Wand weg (x, z) */
  door?: readonly [number, number];
}

/** Kantenlänge einer Zelle in m und Zahl der Zellen je Achse */
export const CELL = 10;
export const CELLS = 48;
/** So weit (m) reicht das Licht einer Laterne. */
export const LAMP_REACH = 32;
/** So weit (m) reicht eine Lampe neben einer Haustür. */
export const DOOR_REACH = 9;
/** Kein Eintrag */
export const NONE = 255;

export interface Choice {
  /** Nummern der gewählten Lampen: Laternen, dann Haustüren, jeweils die nächste zuerst */
  chosen: number[];
  /** Südwestliche Ecke des Rasters in m */
  origin: [number, number];
  /** Je Zelle `perCell` Plätze in `chosen`, NONE für leer */
  cells: Uint8Array;
}

/** Wählt die nächsten `most` Laternen und `mostDoors` Lampen an Haustüren und verteilt sie auf das Raster um die Kamera. */
export function chooseLamps(lamps: readonly Lamp[], x: number, z: number, most: number, perCell: number, mostDoors = 0): Choice {
  const half = (CELL * CELLS) / 2;
  const origin: [number, number] = [Math.round(x / CELL) * CELL - half, Math.round(z / CELL) * CELL - half];
  const [near, nearDoors]: [number, number][][] = [[], []];
  lamps.forEach(({ position: [lx, , lz], door }, i) => {
    const d = Math.hypot(lx - x, lz - z);
    if (d < half + LAMP_REACH) (door ? nearDoors : near)!.push([d, i]);
  });
  const nearest = (list: [number, number][], count: number): number[] => list.sort((a, b) => a[0] - b[0]).slice(0, count).map(([, i]) => i);
  const chosen = [...nearest(near!, most), ...nearest(nearDoors!, mostDoors)].slice(0, NONE);
  const cells = new Uint8Array(CELLS * CELLS * perCell).fill(NONE);
  const best = new Float32Array(cells.length).fill(Infinity);
  chosen.forEach((index, slot) => {
    const { position: [lx, , lz], door } = lamps[index]!;
    const [u, v] = [(lx - origin[0]) / CELL, (lz - origin[1]) / CELL];
    const reach = (door ? DOOR_REACH : LAMP_REACH) / CELL;
    for (let cz = Math.max(0, Math.floor(v - reach)); cz <= Math.min(CELLS - 1, Math.floor(v + reach)); cz++) {
      for (let cx = Math.max(0, Math.floor(u - reach)); cx <= Math.min(CELLS - 1, Math.floor(u + reach)); cx++) {
        // Nächster Punkt der Zelle
        const d = Math.hypot(Math.max(cx - u, 0, u - cx - 1), Math.max(cz - v, 0, v - cz - 1));
        if (d > reach) continue;
        // Volle Zellen behalten die nächsten.
        let at = (cz * CELLS + cx) * perCell;
        const end = at + perCell;
        while (at < end && best[at]! <= d) at++;
        if (at === end) continue;
        best.copyWithin(at + 1, at, end - 1);
        cells.copyWithin(at + 1, at, end - 1);
        best[at] = d;
        cells[at] = slot;
      }
    }
  });
  return { chosen, origin, cells };
}

/** Zufallswert 0 bis 1, für jede Laterne fest */
export const lampHash = (row: number): number => {
  const x = Math.sin(row * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Laternen gehen in der Dämmerung nacheinander an und flackern dabei kurz. `dark` von 0 bis 1 */
export function lampPower(dark: number, row: number, seconds: number): number {
  const p = Math.min(1, Math.max(0, (dark - LAMP_ON.from - LAMP_ON.spread * lampHash(row)) / LAMP_ON.warm));
  if (p <= 0 || p >= 1) return p;
  return p * (Math.sin(seconds * 31 + row) * Math.sin(seconds * 17.3 + row * 2.1) > p * 1.4 - 0.7 ? 0.25 : 1);
}
export const LAMP_ON = { from: 0.3, spread: 0.26, warm: 0.03 } as const;
