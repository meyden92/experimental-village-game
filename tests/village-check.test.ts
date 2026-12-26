import { MeshBVH } from 'three-mesh-bvh';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { plantHedges, STRIDE } from '../src/ground/plants/stock.ts';
import type { Hedge } from '../src/world/schema.ts';
import { unseen } from '../tools/lib/village-check.ts';

const box = (w: number, h: number, d: number, x = 0) => new THREE.BoxGeometry(w, h, d).translate(x, h / 2, 0);

describe('Prüfung auf unsichtbare Wände', () => {
  it('findet einen festen Körper neben dem sichtbaren', () => {
    const seen = new MeshBVH(box(4, 3, 4));
    expect(unseen(box(4, 3, 4), seen, () => 0)).toBeNull();
    const worst = unseen(box(1, 1, 1, 5), seen, () => 0);
    expect(worst!.distance).toBeCloseTo(3.5);
  });

  it('übergeht, was im Boden oder im Inneren steckt', () => {
    const seen = new MeshBVH(box(4, 3, 4));
    expect(unseen(box(1, 1, 1, 5), seen, () => 2)).toBeNull();
    expect(unseen(box(0.5, 1, 0.5), seen, () => 0)).toBeNull();
  });
});

describe('Hecken', () => {
  it('folgen einer Senke zwischen zwei Punkten', () => {
    const ground = (x: number) => -Math.max(0, 2 - Math.abs(x - 5)) * 0.3;
    const out: number[] = [];
    plantHedges([{ line: [[0, 0, 0], [10, 0, 0]], w: 0.7, h: 0.8 } as Hedge], out, ground);
    expect(out.length).toBeGreaterThan(8 * STRIDE);
    for (let i = 0; i < out.length; i += STRIDE) expect(out[i + 1]! - ground(out[i]!)).toBeLessThan(0);
  });
});
