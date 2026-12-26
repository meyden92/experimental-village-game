import { expect, test } from 'vitest';
import { REVISION } from 'three/webgpu';

test('src/core/warm-up.ts und load-trace.ts kennen das Innere dieser Fassung von three.js', () => {
  // Bei einer neuen Fassung Pipelines.getForRender, isReady und createRenderPipeline dort nachlesen,
  // `npm run ride` muss danach weiter "Unterwegs 0 Shader" melden.
  expect(REVISION).toBe('188');
});
