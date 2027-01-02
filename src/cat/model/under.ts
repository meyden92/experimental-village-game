import type { App } from '../../core/app.ts';
import { WALKABLE_NY } from '../collision.ts';

/** So weit über und unter einer Pfote wird nach Boden gesucht. */
const FEEL = { up: 0.22, down: 0.24 };

/** Bodenhöhe unter einer Pfote: Gelände, Stufen und Dächer */
export function groundUnder({ ground, colliders }: Pick<App, 'ground' | 'colliders'>, x: number, z: number, y: number): number {
  const solid = colliders.surfacesBelow(x, z, y + FEEL.up, y - FEEL.down).find((s) => s.normal.y >= WALKABLE_NY);
  const terrain = ground.heightAt(x, z);
  const best = Math.max(solid?.y ?? -Infinity, terrain);
  // Über einer Kante bleibt die Pfote auf Höhe des Körpers.
  return best < y - FEEL.down ? y : best;
}
