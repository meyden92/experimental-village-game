import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import type { Kit, KitPart } from '../src/props/kit.ts';
import { PropPool } from '../src/props/pool.ts';

/** Netz aus n einzelnen Dreiecken, die sich an ihrer Lage erkennen lassen */
function triangles(n: number, offset: number): KitPart {
  const geometry = new THREE.BufferGeometry();
  const corners = n * 3;
  const fill = (size: number, value: number) => new THREE.BufferAttribute(new Float32Array(corners * size).fill(value), size);
  geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: corners * 3 }, (_, i) => offset + Math.floor(i / 3)), 3));
  geometry.setAttribute('normal', fill(3, 0.5));
  geometry.setAttribute('uv', fill(2, 0.25));
  geometry.setAttribute('color', fill(3, 0.25));
  geometry.setAttribute('_mat', new THREE.BufferAttribute(new Uint8Array(corners * 4).fill(255 / 17), 4, true));
  geometry.setIndex([...Array(corners).keys()]);
  return { part: 'kit', geometry };
}

describe('PropPool', () => {
  const [near, middle, far] = [[triangles(5, 1)], [triangles(70, 1000)], [triangles(3, 5000)]];
  const kit: Kit = new Map([['ding', [near, middle, far, far]]]);
  const pool = new PropPool(kit);

  it('zerlegt jede Stufe ab der zweiten in Päckchen zu 32 Dreiecken', () => {
    expect(pool.rangesOf(middle)).toEqual([{ part: 'kit', first: 0, count: 3 }]);
    expect(pool.rangesOf(far)).toEqual([{ part: 'kit', first: 3, count: 1 }]);
    expect(pool.rangesOf(near)).toBeUndefined();
  });

  it('schreibt alle Ecken an die Stelle, die der Shader ausrechnet, und lässt den Rest leer', () => {
    const data = pool.texture.image.data as Float32Array;
    const x = (cluster: number, corner: number) => data[(cluster * 96 + corner) * 8];
    expect(x(0, 0)).toBe(1000);
    expect(x(2, 17)).toBe(1000 + 209);
    expect(x(2, 18)).toBe(0);
    expect(x(3, 8)).toBe(5008);
    expect(x(3, 9)).toBe(0);
  });

  it('packt die Oberfläche in eine ganze Zahl unter 2^24', () => {
    const packed = (pool.texture.image.data as Float32Array)[7]!;
    expect(Number.isInteger(packed) && packed < 2 ** 24).toBe(true);
    expect(Math.floor(packed / 2 ** 19)).toBe(15);
  });
});
