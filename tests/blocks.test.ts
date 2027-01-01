import { expect, test } from 'vitest';
import start from '../data/start.json';
import { blockAt, BLOCKS, STATUS } from '../src/ui/blocks.ts';

const area = (ring: number[][]) =>
  Math.abs(ring.reduce((sum, [x, z], i) => sum + x! * ring[(i + 1) % ring.length]![1]! - ring[(i + 1) % ring.length]![0]! * z!, 0)) / 2;

test('Blöcke sind durchnummeriert und vollständig beschrieben', () => {
  expect(BLOCKS.map((b) => b.nr)).toEqual(BLOCKS.map((_, i) => i + 1));
  for (const { status, name, done, open, ring } of BLOCKS) {
    expect(STATUS).toHaveProperty(status);
    expect(name && done).toBeTruthy();
    if (status !== 'done') expect(open).toBeTruthy();
    expect(ring.length).toBeGreaterThan(3);
  }
});

test('Zusammen decken sie die Gemeinde ab (29,2 km²), ohne sich zu überlappen', () => {
  const total = BLOCKS.reduce((sum, { ring }) => sum + area(ring), 0);
  expect(total / 1e6).toBeCloseTo(29.17, 1);
  let doubled = 0;
  for (let x = -3500; x < 4000; x += 37) {
    for (let z = -3000; z < 3400; z += 37) if (BLOCKS.filter((b) => blockAt(x, z, [b])).length > 1) doubled++;
  }
  expect(doubled).toBe(0);
}, 20_000);

test('Der feste Platz der Werkzeuge liegt in Block 1, die Nummern stehen in ihrem Block', () => {
  expect(blockAt(start.position[0]!, start.position[2]!)?.nr).toBe(1);
  for (const { nr, label } of BLOCKS) expect(blockAt(label[0]!, label[1]!)?.nr).toBe(nr);
});
