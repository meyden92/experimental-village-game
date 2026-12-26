import * as THREE from 'three/webgpu';
import type { Solid } from '../world/layer.ts';
import { catalog, type Placed } from './format.ts';

/** Dünner als das (m) hält keine Kamera auf. */
const THIN = 0.2;
/** Durch Gitter, Latten und Stäbe sieht man hindurch, die Kamera darf es auch. */
const SEE_THROUGH = /^(chain|zink|matte|latten|jaeger|stab|weide|welle|lamelle|tor-|gelaender)/;

type Group = 'fest' | 'kletterbar' | 'duenn' | 'duenn-kletterbar';

/** Fasst die Kollisionsquader einer Zelle zu höchstens vier Körpern zusammen. */
export function propSolids(id: string, placed: readonly Placed[], x0: number, z0: number, heightAt: (x: number, z: number) => number): Solid[] {
  const groups = new Map<Group, number[]>();
  for (const { model, x, z, yaw, length, scale, span } of placed) {
    const boxes = catalog[model]!.boxes;
    if (boxes.length === 0) continue;
    const y = heightAt(x, z);
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const slope = span > 0 ? (heightAt(x + c * span, z - s * span) - y) / span : 0;
    const open = SEE_THROUGH.test(model);
    for (const [cx, cy, cz, w, h, d, turn, climb] of boxes) {
      const thin = open || Math.min(w, d) < THIN;
      const group: Group = climb ? (thin ? 'duenn-kletterbar' : 'kletterbar') : thin ? 'duenn' : 'fest';
      let corners = groups.get(group);
      if (!corners) groups.set(group, (corners = []));
      const a = (turn * Math.PI) / 180;
      const [bc, bs] = [Math.cos(a), Math.sin(a)];
      for (let i = 0; i < 8; i++) {
        const u = ((i & 1 ? 1 : -1) * w) / 2;
        const v = ((i & 4 ? 1 : -1) * d) / 2;
        const lx = (cx + u * bc + v * bs) * length;
        const lz = (cz - u * bs + v * bc) * scale;
        const ly = (cy + ((i & 2 ? 1 : -1) * h) / 2) * scale + lx * slope;
        corners.push(x + lx * c + lz * s - x0, y + ly, z - lx * s + lz * c - z0);
      }
    }
  }
  return [...groups].map(([group, corners]) => ({
    id: `${id} ${group}`,
    geometry: boxGeometry(corners),
    climbable: group.endsWith('kletterbar'),
    blocksCamera: !group.startsWith('duenn'),
  }));
}

/** Ecken 0 bis 7: Bit 0 für x, Bit 1 für y, Bit 2 für z; Flächen zeigen nach außen. */
const FACES = [0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6];

function boxGeometry(corners: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  const index: number[] = [];
  for (let at = 0; at < corners.length / 3; at += 8) for (const f of FACES) index.push(at + f);
  geometry.setIndex(index);
  return geometry;
}
