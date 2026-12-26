import { expect, test } from 'vitest';
import * as THREE from 'three/webgpu';
import { emptyUnfilled } from '../src/core/warm-up.ts';

test('src/core/warm-up.ts und load-trace.ts kennen das Innere dieser Fassung von three.js', () => {
  // Bei einer neuen Fassung Pipelines.getForRender, isReady und createRenderPipeline dort nachlesen,
  // `npm run ride` muss danach weiter "Unterwegs 0 Shader" melden.
  expect(THREE.REVISION).toBe('188');
});

test('ungefüllte Listen zeichnet das Vorbereiten mit null Exemplaren, gefüllte bleiben', () => {
  const geometries = [Infinity, 5].map((count) => Object.assign(new THREE.InstancedBufferGeometry(), { instanceCount: count }));
  const scene = new THREE.Scene().add(new THREE.Group().add(...geometries.map((g) => new THREE.Mesh(g))));
  emptyUnfilled(scene);
  expect(geometries.map((g) => g.instanceCount)).toEqual([0, 5]);
});
