import * as THREE from 'three/webgpu';
import type { Tile } from '../world/schema.ts';
import type { Ground } from '../world/terrain.ts';
import { groundNormal, type Colliders } from './collision.ts';

/** Eine Stelle, an der die Katze frei steht und loslaufen kann */
export interface Landing {
  x: number;
  z: number;
}

export interface Site {
  readonly ground: Ground;
  readonly colliders: Colliders;
  /** Geladene Kachel an einer Stelle, sonst null */
  tileAt(x: number, z: number): { tile: Pick<Tile, 'hedges' | 'trees' | 'waters'> } | null;
}

/** So weit (m) wird gesucht. Weiter weg sind feste Körper noch nicht sicher geladen. */
export const LANDING_REACH = 50;
/** Freier Raum um die Katze: Radius und Höhe der Kugel in m */
const ROOM = { radius: 0.3, height: 0.36 };
/** Darüber darf bis zu dieser Höhe (m) nichts liegen, sonst wäre es drinnen oder unter einem Dach. */
const SKY = 60;
/** Abstand in m zum Rand von Hecken und Gewässern */
const MARGIN = 0.4;
/** Steiler als 30° ist kein Platz zum Ankommen. */
const FLAT = Math.cos(THREE.MathUtils.degToRad(30));

/** Neben einem Hindernis geht es so weit (m) davon weg, wie der Weg frei ist: Sonst zeigt das erste Bild nur eine Wand. */
const STEP_BACK = 3;
/** So weit (m) hinter der Katze soll kein Laub sein, denn dort steht die Kamera. */
const CAMERA = [1.5, 2.5];
/** Größter Kronenradius in m, der noch zählt */
const CROWN = 5;

const center = new THREE.Vector3();
const normal = new THREE.Vector3();

/** Freier, begehbarer Boden unter offenem Himmel bei x, z oder so nah wie möglich daran. Die Umgebung muss geladen sein. */
export function findLanding(site: Site, x: number, z: number): Landing | null {
  for (let radius = 0; radius <= LANDING_REACH; radius += radius < 5 ? 0.5 : 1) {
    const count = Math.max(1, Math.ceil(radius * 6));
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const at = { x: x + Math.sin(angle) * radius, z: z + Math.cos(angle) * radius };
      if (isFree(site, at.x, at.z)) return radius > 1 ? stepBack(site, at, angle) : at;
    }
  }
  return null;
}

function stepBack(site: Site, from: Landing, angle: number): Landing {
  let at = from;
  for (let step = 0.25; step <= STEP_BACK; step += 0.25) {
    const next = { x: from.x + Math.sin(angle) * step, z: from.z + Math.cos(angle) * step };
    if (!isFree(site, next.x, next.z)) break;
    const clear = CAMERA.every((d) => !inFoliage(site, next.x + Math.sin(angle) * d, next.z + Math.cos(angle) * d));
    if (clear) at = next;
  }
  return at;
}

/** Hecken, Sträucher und Nadelbäume haben Laub bis zum Boden, aber keine Kollisionskörper dafür. */
export function inFoliage({ tileAt }: Pick<Site, 'tileAt'>, x: number, z: number): boolean {
  // Laub ragt auch aus der Nachbarkachel herüber.
  const tiles = new Set([-1, 1].flatMap((i) => [-1, 1].map((j) => tileAt(x + i * CROWN, z + j * CROWN)?.tile)));
  for (const tile of tiles) {
    if (tile?.hedges.some(({ line, w }) => distanceTo(line, x, z) < w / 2 + MARGIN)) return true;
    if (tile?.trees.some((tree) => (tree.type === 'shrub' || tree.type === 'conifer' || tree.h < 4) && Math.hypot(tree.x - x, tree.z - z) < tree.r + MARGIN)) return true;
  }
  return false;
}

function isFree({ ground, colliders, tileAt }: Site, x: number, z: number): boolean {
  const data = tileAt(x, z);
  if (!data || ground.footingAt?.(x, z) === 'water') return false;
  if (inFoliage({ tileAt }, x, z)) return false;
  const { waters } = data.tile;
  if (waters.some((water) => (water.kind === 'line' ? distanceTo(water.line, x, z) < water.width / 2 + MARGIN : inside(water, x, z)))) return false;
  if (groundNormal(ground, x, z, normal).y < FLAT) return false;
  const y = ground.heightAt(x, z);
  center.set(x, y + ROOM.height, z);
  return !colliders.overlaps(center, ROOM.radius) && colliders.surfacesBelow(x, z, y + SKY, y - 0.5).length === 0;
}

type Points = readonly (readonly number[])[];

function distanceTo(line: Points, x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, , az] = line[i] as [number, number, number];
    const [bx, , bz] = line[i + 1] as [number, number, number];
    const [dx, dz] = [bx - ax, bz - az];
    const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}

function inside({ ring, holes = [] }: { ring: Points; holes?: readonly Points[] }, x: number, z: number): boolean {
  return inRing(ring, x, z) && !holes.some((hole) => inRing(hole, x, z));
}

function inRing(ring: Points, x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, , az] = ring[i] as [number, number, number];
    const [bx, , bz] = ring[j] as [number, number, number];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}
