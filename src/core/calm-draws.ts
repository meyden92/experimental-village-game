import * as THREE from 'three/webgpu';
import { materialEnvIntensity, materialEnvRotation, modelNormalMatrix, modelWorldMatrix, modelWorldMatrixInverse } from 'three/tsl';

/**
 * three.js r188 rechnet für jedes Material mit eigenen Knoten bei jedem Zeichenaufruf alle Werte neu aus und vergleicht jede Zahl
 * mit dem letzten Bild, auch bei Häusern und Zäunen. Hier wird vorher geprüft,
 * ob sich an einem Objekt etwas geändert haben kann. Wenn nicht, bekommt es nur noch die gemeinsamen Werte des Bildes.
 *
 * Es gilt nur für Shader, deren Werte alle bekannt sind (`plan`). Alles andere läuft wie bisher: ein `onObjectUpdate()`,
 * Skelette und eigene Werte, die keine Zahl sind. Die Datei greift in Interna von three.js, `tests/calm-draws.test.ts` prüft sie.
 */

/** Ein Wert, der sich am Objekt `of` ändern kann, oder am Material */
interface Watched { of: THREE.Material | null; path: readonly string[] }
interface Plan {
  scene: THREE.Scene;
  watched: readonly Watched[];
  /** Werte fester Objekte, etwa der Lichter. Sie gelten für alle mit diesem Shader, darum reicht ein Vergleich je Durchgang. */
  fixed: readonly { of: object; path: readonly string[]; last: unknown }[];
  /** zählt hoch, wenn sich an `fixed` etwas ändert */
  stamp: number;
  /** Zahlen ohne eigene Aktualisierung, die jemand von Hand ändern könnte */
  plain: readonly { value: number }[];
  /** In diesem Durchgang sind die gemeinsamen Werte schon gesetzt. */
  renderId: number;
  checkedId: number;
}

interface TextureBinding { isSampler?: boolean; textureNode?: { value: THREE.Texture }; texture: THREE.Texture; version: number }
interface UpdateNode {
  value?: unknown; node?: unknown; object?: object | null; material?: THREE.Material | null; property?: string;
  isReferenceNode?: boolean; isMaterialReferenceNode?: boolean; isVelocityNode?: boolean; isUniformGroup?: boolean;
  previousModelWorldMatrix?: unknown;
  getUpdateType(frame: unknown): string; updateReference(frame: unknown): unknown;
}
interface State {
  updateNodes: UpdateNode[]; updateBeforeNodes: { getUpdateBeforeType(frame: unknown): string }[]; updateAfterNodes: unknown[];
  bindings: { bindings: (TextureBinding & { groupNode?: { shared: boolean }; isUniformsGroup?: boolean; uniforms?: { nodeUniform?: { node: { value: unknown } } }[] })[] }[];
}
export interface RenderObject {
  object: THREE.Object3D; material: THREE.Material; scene: THREE.Scene; bundle: unknown;
  getNodeBuilderState(): State; getBindings(): { bindings: TextureBinding[] }[];
}
interface Internals {
  _nodes: { needsRefresh(object: RenderObject): number; getNodeFrameForRender(object: RenderObject): { renderId: number; frameId: number } };
  _geometries: { updateForRender(object: RenderObject): void };
  backend: { isWebGPUBackend?: boolean; updateBinding(binding: BufferBinding): void; get(key: object): { buffer?: unknown } };
}
interface BufferBinding { isUniformsGroup?: boolean; isNodeUniformBuffer?: boolean; buffer: Float32Array; updateRanges: unknown[]; clearUpdateRanges(): void }

interface Memory {
  state: State; material: THREE.Material; target: unknown; frameId: number;
  /** So viele Bilder steht es schon. Danach stimmt auch seine Lage im vorigen Bild, die das Hochskalieren braucht. */
  still: number;
  stamp: number;
  matrix: Float64Array; values: unknown[]; textures: TextureBinding[];
}

/** RenderObjectRefreshType in three.js */
const REFRESH = { none: 0, shared: 1, full: 2 } as const;
const STILL = 2;
const FIXED = new Set<unknown>([modelNormalMatrix, modelWorldMatrixInverse]);

/** Für ein `onObjectUpdate()`, das von Objekt zu Objekt anderes liefert, für dasselbe aber immer dasselbe */
export function constantPerObject<T extends THREE.Node>(node: T): T {
  FIXED.add(node);
  return node;
}

const read = (from: object, path: readonly string[]): unknown => path.reduce<unknown>((at, key) => (at as Record<string, unknown> | null | undefined)?.[key], from);

/** Hält einen Wert so fest, dass spätere Änderungen an ihm auffallen. `undefined` heißt: nicht möglich. */
function keep(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if ((value as THREE.Texture).isTexture) return value;
  if ('equals' in value && 'clone' in value) return (value as THREE.Color).clone();
  return undefined;
}

function same(value: unknown, kept: unknown): boolean {
  if (value === kept) return value === null || typeof value !== 'object' || (value as THREE.Texture).isTexture === true;
  return kept instanceof Object && value instanceof Object && 'equals' in kept && (kept as THREE.Color).equals(value as THREE.Color);
}

/** Sammelt alles, wovon ein Shader je Objekt abhängt. `null`: Etwas davon ist nicht zu überblicken. */
export function plan(state: State, frame: unknown, { material, scene }: Pick<RenderObject, 'material' | 'scene'>): Plan | null {
  if (state.updateAfterNodes.length > 0 || state.updateBeforeNodes.some((node) => node.getUpdateBeforeType(frame) === 'object')) return null;
  const known = new Set<unknown>();
  const watched: Watched[] = [];
  const fixed: { of: object; path: readonly string[]; last: unknown }[] = [];
  const matrices = new Set<unknown>();
  for (const group of state.bindings) for (const binding of group.bindings) if (binding.textureNode?.value) matrices.add(binding.textureNode.value.matrix);
  for (const node of state.updateNodes) {
    known.add(node);
    if (node.node) known.add(node.node);
    if (node.getUpdateType(frame) !== 'object' || FIXED.has(node) || node.isUniformGroup) continue;
    if (node === (modelWorldMatrix as unknown)) known.add((node as unknown as { uniformNode: unknown }).uniformNode);
    else if (node.previousModelWorldMatrix) known.add(node.previousModelWorldMatrix);
    else if (node === (materialEnvIntensity as unknown) || node === (materialEnvRotation as unknown)) {
      // Das Himmelslicht kommt hier immer aus der Szene. Ein eigenes am Material bleibt beim alten Weg.
      if ((material as THREE.MeshStandardMaterial).envMap || !(scene.environment || scene.environmentNode)) return null;
      for (const key of ['environmentIntensity', 'environmentRotation']) fixed.push({ of: scene, path: [key], last: undefined });
    } else if (node.isMaterialReferenceNode) watched.push({ of: node.material ?? null, path: node.property!.split('.') });
    else if (node.property !== undefined && node.object) fixed.push({ of: node.object, path: node.property.split('.'), last: undefined });
    // Die Verschiebung einer Textur und, nur in WebGL, ob sie auf dem Kopf steht: beides hängt nur an der Textur.
    else if (!(typeof node.value === 'boolean' || matrices.has(node.value))) return null;
  }
  const plain: { value: number }[] = [];
  for (const group of state.bindings) {
    for (const binding of group.bindings) {
      if (binding.groupNode?.shared) continue;
      if (binding.isUniformsGroup) {
        for (const { nodeUniform } of binding.uniforms!) {
          if (!nodeUniform || known.has(nodeUniform.node)) continue;
          if (typeof nodeUniform.node.value !== 'number') return null;
          plain.push(nodeUniform.node as { value: number });
        }
      } else if (!binding.isSampler) return null;
    }
  }
  return { scene, watched, fixed, stamp: 0, plain, renderId: -1, checkedId: -1 };
}

/** Der Vergleich mit dem letzten Mal. Er muss für jedes stehende Objekt in jedem Bild schnell gehen. */
function unchanged(memory: Memory, { watched, stamp, plain }: Plan, drawn: RenderObject): boolean {
  const { object, material } = drawn;
  const { matrix, values, textures } = memory;
  if (memory.stamp !== stamp) return false;
  const { elements } = object.matrixWorld;
  for (let i = 0; i < 16; i++) if (matrix[i] !== elements[i]) return false;
  let at = 0;
  for (const { of, path } of watched) {
    const from = (of ?? material) as unknown as Record<string, unknown>;
    const value = path.length === 1 ? from[path[0]!] : read(from, path);
    const kept = values[at++];
    // Meist sind es Zahlen und Farben, dafür geht es ohne Umweg.
    if (typeof value === 'number') {
      if (value !== kept) return false;
    } else if (value instanceof THREE.Color && kept instanceof THREE.Color) {
      if (value.r !== kept.r || value.g !== kept.g || value.b !== kept.b) return false;
    } else if (!same(value, kept)) return false;
  }
  for (const node of plain) if (node.value !== values[at++]) return false;
  for (const binding of textures) {
    const { texture } = binding;
    if (binding.textureNode!.value !== texture || texture.version !== binding.version) return false;
  }
  return true;
}

function remember(memory: Memory, { watched, stamp, plain }: Plan, drawn: RenderObject): void {
  memory.stamp = stamp;
  const { object, material } = drawn;
  object.matrixWorld.toArray(memory.matrix);
  memory.values = [
    ...watched.map(({ of, path }) => keep(read(of ?? material, path))),
    ...plain.map((node) => node.value),
  ];
}

/**
 * three.js schickt in WebGPU jeden geänderten Wert einzeln, oft sechs je Shader, und jede Liste (`uniformArray`) in jedem Durchgang
 * und für jeden Shader, auch unverändert. Zusammen waren das rund 1500 Sendungen je Bild, so sind es rund 350.
 */
function fewerWrites(backend: Internals['backend']): void {
  const sent = new WeakMap<object, { buffer: unknown; values: Float32Array }>();
  const { updateBinding } = backend;
  backend.updateBinding = (binding) => {
    if (binding.isUniformsGroup) {
      // Die ganze Gruppe ist kaum 1 kB, einmal geht schneller.
      if (binding.updateRanges.length > 1) binding.clearUpdateRanges();
    } else if (binding.isNodeUniformBuffer && binding.updateRanges.length === 0) {
      const { buffer } = backend.get(binding);
      const values = binding.buffer;
      const last = sent.get(binding);
      if (last && last.buffer === buffer && last.values.length === values.length) {
        if (last.values.every((value, i) => value === values[i])) return;
        last.values.set(values);
      } else {
        sent.set(binding, { buffer, values: values.slice() });
      }
    }
    updateBinding.call(backend, binding);
  };
}

/** Stehendes wird beim Zeichnen nicht mehr jedes Mal durchgerechnet. Einmal nach `renderer.init()` aufrufen. */
export function calmDraws(renderer: THREE.WebGPURenderer): void {
  const { _nodes: nodes, _geometries: geometries, backend } = renderer as unknown as Internals;
  if (backend.isWebGPUBackend) fewerWrites(backend);
  const plans = new WeakMap<State, Plan | { none: true }>();
  const memories = new WeakMap<RenderObject, Memory>();
  const needsRefresh = nodes.needsRefresh;
  nodes.needsRefresh = (drawn) => {
    const type = needsRefresh.call(nodes, drawn);
    if (type !== REFRESH.full || drawn.bundle !== null) return type;
    const { object } = drawn;
    if ((object as THREE.SkinnedMesh).isSkinnedMesh || (object as THREE.BatchedMesh).isBatchedMesh || (object as THREE.Mesh).morphTargetInfluences) return type;
    const state = drawn.getNodeBuilderState();
    const frame = nodes.getNodeFrameForRender(drawn);
    let known = plans.get(state);
    if (!known) plans.set(state, (known = plan(state, frame, drawn) ?? { none: true }));
    if ('none' in known || known.scene !== drawn.scene) return type;
    if (known.checkedId !== frame.renderId) {
      known.checkedId = frame.renderId;
      for (const entry of known.fixed) {
        const value = read(entry.of, entry.path);
        if (same(value, entry.last)) continue;
        entry.last = keep(value);
        known.stamp++;
      }
    }

    const target = renderer.getRenderTarget();
    let memory = memories.get(drawn);
    if (!memory || memory.state !== state || memory.material !== drawn.material || memory.target !== target) {
      memory = {
        state, material: drawn.material, target, frameId: frame.frameId, still: 0, stamp: 0, matrix: new Float64Array(16), values: [],
        textures: drawn.getBindings().flatMap(({ bindings }) => bindings.filter((b) => b.isSampler && b.textureNode)),
      };
      memories.set(drawn, memory);
      remember(memory, known, drawn);
      return type;
    }
    if (!unchanged(memory, known, drawn)) {
      memory.still = 0;
      memory.frameId = frame.frameId;
      remember(memory, known, drawn);
      return type;
    }
    if (memory.still < STILL) {
      if (memory.frameId !== frame.frameId) memory.still++;
      memory.frameId = frame.frameId;
      return type;
    }
    geometries.updateForRender(drawn);
    if (known.renderId === frame.renderId) return REFRESH.none;
    known.renderId = frame.renderId;
    return REFRESH.shared;
  };
}
