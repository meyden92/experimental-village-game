import type { TileIndex } from './grid.ts';
import type { Building, Tile } from './schema.ts';
import { sampleTerrain } from './terrain.ts';

/**
 * Hebt den Hausfuß auf das Gelände. Die amtliche Grundhöhe ist der tiefste Punkt am Umriss,
 * oft der einer Grube oder Böschung: Sockel, Türen und Fenster säßen sonst zu tief im Boden.
 */

/** So weit vor der Wand wird das Gelände gemessen. */
const BESIDE = 0.8;
const STEP = 1.5;
/** Darunter lohnt sich nichts. */
const LEAST = 0.12;
/** So tief reichen Wände unter den Hausfuß, siehe GROUND in src/houses/house.ts; etwas Reserve bleibt. */
const FOOT = 0.42;
/** So hoch muss die Traufe über dem Hausfuß bleiben. */
const EAVE = 2.2;

export function settled(building: Building, heightAt: (x: number, z: number) => number): Building {
  const { footprint, baseY, eaveY } = building;
  const area = footprint.reduce((sum, [x, z], i) => {
    const [bx, bz] = footprint[(i + 1) % footprint.length]!;
    return sum + x * bz - bx * z;
  }, 0);
  const ground: [number, number, number][] = [];
  footprint.forEach(([ax, az], i) => {
    const [bx, bz] = footprint[(i + 1) % footprint.length]!;
    const long = Math.hypot(bx - ax, bz - az);
    if (long < 0.3) return;
    const side = Math.sign(area) * BESIDE / long;
    const count = Math.max(1, Math.round(long / STEP));
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count;
      const [x, z] = [ax + (bx - ax) * t + (bz - az) * side, az + (bz - az) * t - (bx - ax) * side];
      ground.push([x, heightAt(x, z), z]);
    }
  });
  if (!ground.length) return building;
  const heights = ground.map(([, y]) => y).sort((a, b) => a - b);
  const foot = Math.min(heights[heights.length >> 1]!, heights[0]! + FOOT, eaveY - EAVE);
  return foot - baseY < LEAST ? building : { ...building, ground, baseY: Math.round(foot * 1000) / 1000 };
}

/** Gebäude mit eigenem Modell bringen ihre Höhe mit und bleiben, wie sie sind. */
export function withSettled(tile: Tile, heights: Float32Array, entry: TileIndex, own: ReadonlySet<string>): Tile {
  const at = (x: number, z: number) => sampleTerrain(heights, entry, x, z);
  return { ...tile, buildings: tile.buildings.map((b) => (b.kind === 'structure' || own.has(b.id) ? b : settled(b, at))) };
}
