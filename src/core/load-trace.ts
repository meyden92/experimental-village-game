import type * as THREE from 'three/webgpu';
import type { App } from './app.ts';

/** Was beim Nachladen in einem Bild anfiel, zum Suchen von Rucklern. */
export interface LoadEvents {
  /** Neu übersetzte Shader: Name des Materials und Durchgang */
  pipelines: string[];
  /** Davon im Hintergrund übersetzt, ohne das Bild aufzuhalten */
  background: number;
  /** An die Grafikkarte geschickt, in MB */
  geometryMB: number;
  textureMB: number;
  /** Hauptthread am Stück länger als 50 ms, auch außerhalb des Zeichnens */
  longTasksMs: number;
}

interface RenderObject {
  material: THREE.Material;
  object: THREE.Object3D;
  context: { textures: readonly THREE.Texture[] | null };
}

/** Die Teile von three.js, an denen Shader und Daten zur Grafikkarte gehen. */
interface Backend {
  createRenderPipeline(object: RenderObject, promises: Promise<void>[] | null): void;
  createAttribute(attribute: THREE.BufferAttribute): void;
  createIndexAttribute(attribute: THREE.BufferAttribute): void;
  createStorageAttribute(attribute: THREE.BufferAttribute): void;
  updateAttribute(attribute: THREE.BufferAttribute): void;
  updateTexture(texture: THREE.Texture, options: unknown): void;
}

const MB = 2 ** 20;
const none = (): LoadEvents => ({ pipelines: [], background: 0, geometryMB: 0, textureMB: 0, longTasksMs: 0 });

/** Hört an der Grenze zur Grafikkarte mit. Nur beim Messen aktiv. */
export class LoadTrace {
  private events = none();
  private readonly undo: (() => void)[] = [];
  private readonly tasks: { start: number; end: number }[] = [];
  private readonly observer: PerformanceObserver;

  constructor(app: App) {
    const backend = app.renderer.backend as unknown as Backend;
    this.wrap(backend, 'createRenderPipeline', ({ material, object, context }, promises) => {
      const pass = context.textures && context.textures.length > 1 ? 'Bild' : (context.textures?.[0]?.name || 'Karte');
      this.events.pipelines.push(`${material.name || material.type} ${object.name || object.type} / ${pass}`);
      if (promises) this.events.background++;
    });
    for (const name of ['createAttribute', 'createIndexAttribute', 'createStorageAttribute', 'updateAttribute'] as const) {
      this.wrap(backend, name, (attribute) => {
        const { array, updateRanges } = attribute;
        if (!array) return;
        // Beim Auffrischen gehen nur die gemeldeten Bereiche hinüber.
        const partial = name === 'updateAttribute' && updateRanges?.length > 0;
        const bytes = partial ? updateRanges.reduce((sum, r) => sum + r.count, 0) * array.BYTES_PER_ELEMENT : array.byteLength;
        this.events.geometryMB += bytes / MB;
      });
    }
    this.wrap(backend, 'updateTexture', (texture) => {
      const { width = 0, height = 0, depth = 1 } = (texture.image ?? {}) as { width?: number; height?: number; depth?: number };
      const { mipmaps } = texture as { mipmaps?: { data: ArrayBufferView }[] };
      const stored = mipmaps?.reduce((sum, m) => sum + (m.data?.byteLength ?? 0), 0);
      this.events.textureMB += (stored || width * height * Math.max(1, depth) * 4) / MB;
    });
    this.observer = new PerformanceObserver((list) => this.collect(list.getEntries()));
    this.observer.observe({ type: 'longtask' });
  }

  /** Liefert, was seit dem letzten Aufruf anfiel. */
  take(): LoadEvents {
    const { events } = this;
    this.events = none();
    return events;
  }

  /** Längster Block des Hauptthreads in einem Zeitraum. Lange Aufgaben melden Browser erst danach. */
  longTask(from: number, to: number): number {
    this.collect(this.observer.takeRecords());
    return Math.max(0, ...this.tasks.filter((t) => t.start < to && t.end > from).map((t) => Math.min(t.end, to) - Math.max(t.start, from)));
  }

  dispose(): void {
    this.observer.disconnect();
    for (const undo of this.undo) undo();
  }

  private collect(entries: PerformanceEntryList): void {
    for (const { startTime, duration } of entries) this.tasks.push({ start: startTime, end: startTime + duration });
  }

  private wrap<K extends keyof Backend>(backend: Backend, name: K, listen: (...args: Parameters<Backend[K]>) => void): void {
    const original = backend[name] as (...args: unknown[]) => unknown;
    (backend as unknown as Record<string, unknown>)[name] = function (this: unknown, ...args: unknown[]) {
      listen(...(args as Parameters<Backend[K]>));
      return original.apply(this, args);
    };
    this.undo.push(() => delete (backend as unknown as Record<string, unknown>)[name]);
  }
}
