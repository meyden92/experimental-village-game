import * as THREE from 'three/webgpu';
import { materialReference, modelWorldMatrix, uniform } from 'three/tsl';
import { describe, expect, test } from 'vitest';
import { calmDraws, constantPerObject } from '../src/core/calm-draws.ts';

const [NONE, SHARED, FULL] = [0, 1, 2];

/** Ein Zeichenaufruf ohne Grafikkarte: three.js verlangt dafür immer die volle Prüfung. */
function stage(extraNodes: unknown[] = [], plain: { value: unknown }[] = []) {
  const frame = { frameId: 0, renderId: 0 };
  const sent: unknown[] = [];
  const nodes = { needsRefresh: () => FULL, getNodeFrameForRender: () => frame };
  const backend = { isWebGPUBackend: true, updateBinding: (b: unknown) => void sent.push(b), get: () => ({ buffer: 1 }) };
  let uploads = 0;
  calmDraws({ _nodes: nodes, _geometries: { updateForRender: () => void uploads++ }, backend, getRenderTarget: () => null } as unknown as THREE.WebGPURenderer);
  const texture = new THREE.Texture();
  const binding = { isSampler: true, texture, version: texture.version, textureNode: { value: texture } };
  const uniforms = { isUniformsGroup: true, uniforms: plain.map((node) => ({ nodeUniform: { node } })) };
  const state = { updateNodes: [modelWorldMatrix, materialReference('opacity', 'float'), ...extraNodes], updateBeforeNodes: [], updateAfterNodes: [], bindings: [{ bindings: [binding, uniforms] }] };
  const mesh = new THREE.Mesh();
  const scene = new THREE.Scene();
  const drawn = { object: mesh, material: mesh.material, scene, bundle: null, getNodeBuilderState: () => state, getBindings: () => state.bindings };
  const draw = (): number => (frame.frameId++, frame.renderId++, (nodes.needsRefresh as unknown as (d: unknown) => number)(drawn));
  const settle = (): number => [1, 2, 3, 4].map(draw).at(-1)!;
  return { draw, settle, again: () => (nodes.needsRefresh as unknown as (d: unknown) => number)(drawn), mesh, texture, binding, backend, sent, uploads: () => uploads };
}

describe('Stehendes wird nicht jedes Mal neu durchgerechnet', () => {
  test('nach wenigen Bildern reichen die gemeinsamen Werte, einmal je Durchgang', () => {
    const { draw, settle, again, uploads } = stage();
    expect(draw()).toBe(FULL);
    expect(settle()).toBe(SHARED);
    expect(again()).toBe(NONE);
    expect(uploads()).toBeGreaterThan(0);
  });

  test('wer sich bewegt, wird voll geprüft, auch noch im Bild danach für die Bewegungsunschärfe', () => {
    const { draw, settle, mesh } = stage();
    settle();
    mesh.matrixWorld.setPosition(1, 0, 0);
    expect([draw(), draw()]).toEqual([FULL, FULL]);
    expect(settle()).toBe(SHARED);
  });

  test('geänderte Werte am Material, neue Texturen und eigene Zahlen fallen auf', () => {
    const own = { value: 3 };
    const { draw, settle, mesh, texture, binding } = stage([], [own]);
    for (const change of [() => ((mesh.material as THREE.Material).opacity = 0.5), () => (texture.needsUpdate = true), () => (own.value = 4)]) {
      expect(settle()).toBe(SHARED);
      change();
      expect(draw()).toBe(FULL);
      binding.version = texture.version;
    }
  });

  test('ein unbekanntes onObjectUpdate() bleibt beim vollen Weg, ein gleichbleibendes nicht', () => {
    const node = () => uniform(new THREE.Vector4()).onObjectUpdate(() => new THREE.Vector4());
    expect(stage([node()]).settle()).toBe(FULL);
    expect(stage([constantPerObject(node())]).settle()).toBe(SHARED);
    expect(stage([], [{ value: new THREE.Vector4() }]).settle()).toBe(FULL);
  });

  test('unveränderte Listen gehen nicht noch einmal zur Grafikkarte, Gruppen nur als Ganzes', () => {
    const { backend, sent } = stage();
    const list = { isNodeUniformBuffer: true, buffer: new Float32Array([1, 2]), updateRanges: [] as unknown[], clearUpdateRanges: () => {} };
    backend.updateBinding(list);
    backend.updateBinding(list);
    expect(sent).toHaveLength(1);
    list.buffer[1] = 3;
    backend.updateBinding(list);
    expect(sent).toHaveLength(2);
    const group = { isUniformsGroup: true, updateRanges: [1, 2], clearUpdateRanges: () => void (group.updateRanges = []) };
    backend.updateBinding(group);
    expect(group.updateRanges).toHaveLength(0);
  });

  test('three.js hat noch die Stellen, an denen das eingreift', () => {
    const renderer = new THREE.WebGPURenderer({ canvas: { addEventListener() {}, style: {} } as unknown as HTMLCanvasElement });
    expect((renderer.backend as unknown as { updateBinding: unknown }).updateBinding).toBeTypeOf('function');
    expect(THREE.REVISION).toBe('188');
  });
});
