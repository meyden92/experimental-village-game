import { renderGroup, sharedUniformGroup, uniform, uniformArray } from 'three/tsl';

/**
 * Values that are the same for everything in a picture: sun, wind, lamps, the cat's place. A plain `uniform()` belongs to the
 * single object in three.js, so one changed number sends the buffer of every object again, and a plain `uniformArray()` is sent
 * for every object in every frame even without a change. These here are sent once per render and shader.
 * Values that differ from object to object (`onObjectUpdate`) must stay plain uniforms.
 */
export const shared = ((value: never, type?: never) => (uniform(value, type) as unknown as { setGroup(group: unknown): unknown }).setGroup(renderGroup)) as unknown as typeof uniform;

export const sharedList = ((values: never, type?: never) => (uniformArray(values, type) as unknown as { setGroup(group: unknown): unknown }).setGroup(renderGroup)) as unknown as typeof uniformArray;

const quiet = sharedUniformGroup('quiet');

/**
 * Like `sharedList()`, for lists that seldom change: sent only when their content did. One change sends every quiet list again,
 * so what moves in every frame (cars, swarms) belongs in a `sharedList()`.
 */
export const quietList = ((values: never, type?: never) => {
  const node = uniformArray(values, type) as unknown as { value: Float32Array; updateBuffer(): void; setGroup(group: unknown): unknown };
  const { updateBuffer } = node;
  let last: Float32Array | undefined;
  node.updateBuffer = () => {
    updateBuffer.call(node);
    if (last?.every((v, i) => v === node.value[i])) return;
    last = node.value.slice();
    quiet.needsUpdate = true;
  };
  return node.setGroup(quiet);
}) as unknown as typeof uniformArray;
