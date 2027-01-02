import { BufferAttribute, BufferGeometry, Vector3 } from 'three/webgpu';
import { expect, test } from 'vitest';
import { buildPaws } from '../src/cat/model/paws.ts';

test('Pfoten sind geschlossen, nach außen gerichtet und breiter als das Bein', () => {
  const count = 7000;
  const geometry = new BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['tangent', 4], ['uv', 2], ['furLength', 2], ['skinIndex', 4], ['skinWeight', 4]] as const) {
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(count * size), size));
  }
  const joints = { arm: new Vector3(0.037, 0.2, 0.138), forearm: new Vector3(0.037, 0.142, 0.09), hand: new Vector3(0.032, 0.044, 0.111) };
  const bones = { arm: 0, forearm: 1, hand: 2 };
  const half = count / 2;
  const numbers = (from: number) => Array.from({ length: half }, (_, i) => from + i);
  buildPaws(geometry, joints, [{ side: 1, points: numbers(0), bones }, { side: -1, points: numbers(half), bones }]);
  const [position, normal, index] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.index!];
  const [a, b, c, n, m] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  let wrong = 0;
  let wide = 0;
  for (let f = 0; f < index.count; f += 3) {
    const corners = [index.getX(f), index.getX(f + 1), index.getX(f + 2)];
    a.fromBufferAttribute(position, corners[0]!);
    b.fromBufferAttribute(position, corners[1]!).sub(a);
    c.fromBufferAttribute(position, corners[2]!).sub(a);
    n.set(0, 0, 0);
    for (const corner of corners) n.add(m.fromBufferAttribute(normal, corner));
    if (b.cross(c).length() > 1e-9 && b.dot(n) < 0) wrong++;
    wide = Math.max(wide, Math.abs(Math.abs(a.x) - joints.hand.x));
    expect(Number.isFinite(a.x + a.y + a.z + n.x)).toBe(true);
  }
  expect(wrong / (index.count / 3)).toBeLessThan(0.01);
  expect(wide).toBeGreaterThan(0.027);
  expect(wide).toBeLessThan(0.04);
});
