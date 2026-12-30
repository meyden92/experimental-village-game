import * as THREE from 'three/webgpu';
import plants from '../../tools/yard/plants/layout.json' with { type: 'json' };
import { inFoliage } from '../cat/landing.ts';
import type { App } from '../core/app.ts';
import { groundTiles } from '../ground/ground-tiles.ts';
import { KIND } from '../ground/kinds.ts';
import { GROUND_PIXELS, TILE_SIZE, tileAt, tileId } from './grid.ts';

/** Kleinere Büsche verbergen keinen Vogel. */
const TREE = 1.7;
/** Sträucher und Fichten im Hof, deren Zweige bis zum Boden reichen. Sie haben keine Kollision. */
const BUSHES = plants.filter(({ species }) => species !== 'lime').map(({ x, z, h, wide = 1 }) => ({ x, z, reach: (h * wide) / 2 }));
const CROWNS: readonly Crown[] = plants.filter(({ h }) => h > TREE).map(({ x, z, h, wide = 1 }) => ({ x, z, h, r: Math.min(h * 0.4, (h * wide) / 2) }));
/** Bis so hoch über dem Boden (m) darf nichts über der Stelle liegen, sonst ist sie im Haus, unter einem Dach oder in einer Hecke. */
const OPEN_SKY = 14;
const HARD: readonly number[] = [KIND.pavers, KIND['pavers-red'], KIND['pavers-bone'], KIND.slabs, KIND['pavers-herring'], KIND['pavers-mixed'], KIND.gravel, KIND['gravel-fine'], KIND['gravel-dark'], KIND['gravel-white'], KIND.sand, KIND.tartan, KIND.clay];
const at = new THREE.Vector3();

export type SpotKind = 'lawn' | 'field' | 'hard';
export type Green = 'lawn' | 'meadow' | 'bed';
const GREEN: Readonly<Record<number, Green>> = { [KIND.lawn]: 'lawn', [KIND.pitch]: 'lawn', [KIND.meadow]: 'meadow', [KIND.bed]: 'bed' };

/** Baum oder großer Strauch: Mitte, Höhe und Kronenradius */
export interface Crown {
  x: number;
  z: number;
  h: number;
  r: number;
}

/** Freie Stellen am Boden, auf denen man kleine Tiere sieht */
export interface Spots {
  /** Kurzer Rasen, offener Acker oder Hof. null: Beet, Getreide, hohes Gras, Straße, Wasser oder noch nicht geladen */
  kind(x: number, z: number): SpotKind | null;
  /** Was hier blühen kann: Rasen, Wiese oder Beet, sonst null */
  green(x: number, z: number): Green | null;
  dry(x: number, z: number): boolean;
  flat(x: number, z: number, steep: number): boolean;
  /** Steht im Umkreis nichts, auch kein Laub und nichts darüber? */
  clear(x: number, z: number, radius: number): boolean;
  /** Hecke oder Strauch mit Laub bis zum Boden */
  overgrown(x: number, z: number): boolean;
  /** Bäume und große Sträucher im Umkreis */
  crowns(x: number, z: number, within: number): Crown[];
}

export function spotsOf(app: Pick<App, 'ground' | 'colliders'> & Partial<Pick<App, 'world'>>): Spots {
  const { ground, colliders } = app;
  const overgrown = (x: number, z: number, margin = 0) => {
    const { world } = app;
    return (world ? inFoliage({ tileAt: (u, v) => world.tileAt(u, v) }, x, z) : false) || BUSHES.some((b) => Math.hypot(b.x - x, b.z - z) < b.reach + margin);
  };
  /** Bodenart aus dem Raster des Dorfs, undefined solange die Kachel fehlt */
  const kindAt = (x: number, z: number): number | undefined => {
    const { ix, iz } = tileAt(x, z);
    const pixel = (value: number, corner: number) => Math.min(GROUND_PIXELS - 1, Math.floor((value / TILE_SIZE - corner) * GROUND_PIXELS));
    return app.world ? groundTiles(app.world).peek(tileId({ ix, iz }))?.kinds[pixel(z, iz) * GROUND_PIXELS + pixel(x, ix)] : undefined;
  };
  return {
    kind(x, z) {
      const footing = ground.footingAt?.(x, z);
      if (!app.world) return footing === 'grass' ? 'lawn' : footing === 'stone' || footing === 'gravel' ? 'hard' : null;
      const kind = kindAt(x, z);
      if (kind === undefined) return null;
      if (kind === KIND.lawn || kind === KIND.pitch) return 'lawn';
      if (kind === KIND.peat) return 'field';
      // Die Beete im Hof der 19a zählen dort als Kies, im Raster des Dorfs nicht.
      return HARD.includes(kind) && (footing === 'stone' || footing === 'gravel') ? 'hard' : null;
    },
    green: (x, z) => (app.world ? GREEN[kindAt(x, z) ?? -1] ?? null : ground.footingAt?.(x, z) === 'grass' ? 'lawn' : null),
    dry: (x, z) => !ground.swimsAt?.(x, z) && ground.footingAt?.(x, z) !== 'water',
    flat(x, z, steep) {
      const y = ground.heightAt(x, z);
      return Math.abs(ground.heightAt(x + 0.3, z) - y) < steep * 0.3 && Math.abs(ground.heightAt(x, z + 0.3) - y) < steep * 0.3;
    },
    overgrown: (x, z) => overgrown(x, z),
    crowns(x, z, within) {
      const near = (t: { x: number; z: number }) => Math.hypot(t.x - x, t.z - z) < within;
      const wild = app.world?.tileAt(x, z)?.tile.trees.filter((t) => t.h > TREE && near(t)) ?? [];
      return app.world ? [...wild, ...CROWNS.filter(near)] : wild;
    },
    clear(x, z, radius) {
      if (overgrown(x, z, radius)) return false;
      const y = ground.heightAt(x, z);
      // Eine Hecke ist innen hohl, deshalb zählt auch, was darüber liegt.
      return !colliders.overlaps(at.set(x, y + radius + 0.01, z), radius) && colliders.surfacesBelow(x, z, y + OPEN_SKY, y + 0.08).length === 0;
    },
  };
}
