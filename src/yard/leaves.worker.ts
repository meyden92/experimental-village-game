import * as THREE from 'three/webgpu';
import { leavesFromCards, type LeafAnswer, type LeafJob } from './leaves.ts';

self.onmessage = ({ data: { id, index, attributes, plan, form } }: MessageEvent<LeafJob>) => {
  const cards = new THREE.BufferGeometry();
  cards.setIndex(new THREE.BufferAttribute(index, 1));
  for (const [name, { values, size }] of Object.entries(attributes)) cards.setAttribute(name, new THREE.BufferAttribute(values, size));
  const leaves = leavesFromCards(cards, plan, form);
  leaves.computeBoundingSphere();
  const { center, radius } = leaves.boundingSphere!;
  const answer = {
    id,
    index: leaves.getIndex()!.array as LeafAnswer['index'],
    attributes: Object.fromEntries(Object.entries(leaves.attributes as Record<string, THREE.BufferAttribute>).map(([name, { array, itemSize, normalized }]) => [name, { values: array as LeafAnswer['attributes'][string]['values'], size: itemSize, normalized }])),
    sphere: [center.x, center.y, center.z, radius],
  } satisfies LeafAnswer;
  self.postMessage(answer, { transfer: [answer.index.buffer, ...Object.values(answer.attributes).map(({ values }) => values.buffer)] });
};
