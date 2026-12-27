import * as THREE from 'three/webgpu';
import type { App } from '../core/app.ts';
import type { Crown } from '../world/spots.ts';
import type { Cosy } from './places.ts';

/** So weit wird Richtung Sonne nach Schatten gesucht (m). Die Kugeln überlappen sich: Wände sind innen hohl, zwischen zwei Kugeln bliebe eine unbemerkt. */
const SUN = { reach: 45, step: 0.22, radius: 0.13 };
/** Rücken der liegenden Katze über dem Boden (m) */
const BACK = 0.2;
/** Ab dieser Höhe über dem Gelände hat sie Überblick (m). */
const HIGH = 0.45;
/** Ein Dach liegt höchstens so hoch über ihr, aber nicht direkt auf ihr (m). */
const ROOF = { from: 0.35, to: 5 };
/** Die Krone eines Baums beginnt etwa bei diesem Anteil seiner Höhe. */
const CROWN_BASE = 0.25;

const at = new THREE.Vector3();

export interface Site extends Pick<App, 'ground' | 'colliders'> {
  /** Richtung zur Sonne, null bei bedecktem Himmel */
  sun: THREE.Vector3 | null;
  crowns(x: number, z: number, within: number): readonly Crown[];
}

type Point = { x: number; y: number; z: number };

export function inSun({ ground, colliders, crowns, sun }: Site, { x, y, z }: Point): boolean {
  if (!sun || sun.y <= 0) return false;
  const flat = Math.hypot(sun.x, sun.z);
  for (const crown of crowns(x, z, SUN.reach)) {
    // Stelle des Strahls, die der Mitte der Krone im Grundriss am nächsten kommt
    const t = flat > 1e-6 ? Math.max(0, ((crown.x - x) * sun.x + (crown.z - z) * sun.z) / (flat * flat)) : 0;
    const height = y + BACK + sun.y * t - ground.heightAt(crown.x, crown.z);
    if (Math.hypot(x + sun.x * t - crown.x, z + sun.z * t - crown.z) < crown.r * 0.9 && height > crown.h * CROWN_BASE && height < crown.h) return false;
  }
  for (let t = SUN.step; t < SUN.reach; t += SUN.step) {
    at.set(x + sun.x * t, y + BACK + sun.y * t, z + sun.z * t);
    if (at.y < ground.heightAt(at.x, at.z) || colliders.overlaps(at, SUN.radius)) return false;
  }
  return true;
}

/** Warum die Katze hier gern läge, null wenn es nur irgendeine Stelle ist */
export function cosyAt(site: Site, { x, y, z }: Point): Cosy | null {
  if (inSun(site, { x, y, z })) return 'sun';
  if (y - site.ground.heightAt(x, z) > HIGH) return 'high';
  return site.colliders.surfacesBelow(x, z, y + ROOF.to, y + ROOF.from).length > 0 ? 'roof' : null;
}
