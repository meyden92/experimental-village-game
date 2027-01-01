import * as THREE from 'three/webgpu';
import type { App } from './app.ts';

/**
 * Hält das Übersetzen von Shadern vom laufenden Spiel fern. three.js übersetzt einen Shader sonst
 * in dem Bild, in dem ein Material zum ersten Mal zu sehen ist, und so lange steht das Bild.
 *
 * `warmUp` zeichnet beim Laden alles einmal, auch was gerade verborgen ist, und wartet auf die
 * Shader. Was danach noch neu dazukommt, wird im Hintergrund übersetzt und erscheint erst dann.
 */

interface Counted {
  usedTimes: number;
}
interface Pipeline extends Counted {
  vertexProgram: Counted;
  fragmentProgram: Counted;
}
interface RenderObject {
  camera: THREE.Camera;
  material: THREE.Material & { isShadowPassMaterial?: boolean };
  getNodeBuilderState(): Counted;
}

/** Mehr zugleich bringt nichts und kostet Speicher, wie `compileAsync` von three.js. */
const AT_ONCE = 16;
/**
 * So lange darf ein Bild beim Vorbereiten dauern, in ms. Jedes Bild kostet auch ohne neue Shader
 * Zeit. Deshalb kommen mehrere Gruppen zusammen ins Bild, solange es schnell genug geht.
 */
const PER_FRAME = 120;
const MOST_GROUPS = 32;

/** Innenleben von three.js r188, siehe Pipelines.js und Renderer.js. Bei einer neuen Fassung prüfen. */
interface Internals {
  _pipelines: {
    getForRender(object: RenderObject, promises?: Promise<void>[] | null): Pipeline;
  };
}

class Background {
  private readonly app: App;
  private readonly kept = new WeakSet<Counted>();
  private readonly running = new Set<Promise<void>>();
  /** Alles im Hintergrund, auch Bildeffekte. Nur solange niemand das Bild sieht. */
  private hidden = false;

  constructor(app: App) {
    this.app = app;
    const { _pipelines: pipelines } = app.renderer as unknown as Internals;
    const original = pipelines.getForRender.bind(pipelines);
    pipelines.getForRender = (object, promises = null) => {
      const jobs: Promise<void>[] = promises ?? [];
      const pipeline = original(object, promises ?? (this.mayWait(object) ? jobs : null));
      if (!promises) for (const job of jobs) this.follow(job);
      for (const thing of [pipeline, pipeline.vertexProgram, pipeline.fragmentProgram, object.getNodeBuilderState()]) this.keep(thing);
      return pipeline;
    };
  }

  /**
   * Die Netze kommen nach Material gruppenweise ins Bild. So bleibt die Seite ansprechbar, und
   * die Shader entstehen nebenher. Dabei gehen auch Netze und Texturen zur Grafikkarte.
   */
  async warmUp(onProgress: (share: number) => void): Promise<void> {
    const { app } = this;
    const groups = new Map<string, THREE.Object3D[]>();
    const before = new Map<THREE.Object3D, Pick<THREE.Object3D, 'visible' | 'frustumCulled'>>();
    const collect = () => app.scene.traverse((o) => {
      if (before.has(o)) return;
      const { visible, frustumCulled } = o;
      before.set(o, { visible, frustumCulled });
      const { material, isMesh } = o as THREE.Mesh;
      // Gruppen müssen an sein, damit ihre Netze gezeichnet werden.
      if (!isMesh) return void (o.visible ||= (o as Partial<THREE.Light>).isLight !== true);
      const key = [material].flat().map((m) => m.id).join();
      groups.set(key, [...(groups.get(key) ?? []), o]);
      o.frustumCulled = false;
    });
    let shown = new Set<THREE.Object3D>();
    // Läuft als Letztes vor dem Zeichnen: Schichten schalten ihre Netze dort selbst ein und aus.
    const choose = () => {
      collect();
      for (const o of before.keys()) if ((o as THREE.Mesh).isMesh) o.visible = shown.has(o);
      emptyUnfilled(app.scene);
    };
    app.beforeDraw.add(choose);
    try {
      // Das erste Bild ist leer bis auf die Bildeffekte. Danach steht fest, welche Schattenkarten es gibt.
      await this.inFrame(() => this.drawHidden());
      app.createHidden();
      collect();
      const all = [...groups.values()];
      for (let done = 0, size = 1; done < all.length; ) {
        // Ein Netz kann unter einem anderen hängen.
        shown = new Set(all.slice(done, done + size).flat().flatMap((o) => [o, ...ancestors(o)]));
        done += size;
        let took = 0;
        await this.inFrame(() => {
          const start = performance.now();
          this.drawHidden();
          took = performance.now() - start;
        });
        size = took > PER_FRAME ? Math.max(1, size >> 1) : Math.min(MOST_GROUPS, size * 2);
        while (this.running.size >= AT_ONCE) await Promise.race(this.running);
        onProgress((0.8 * Math.min(done, all.length)) / all.length);
      }
    } finally {
      app.beforeDraw.delete(choose);
      for (const [o, state] of before) Object.assign(o, state);
    }
    // Zum Schluss das ganze Bild: Bildeffekte lesen Ergebnisse anderer Durchgänge.
    await this.inFrame(() => this.drawHidden());
    const total = this.running.size;
    while (this.running.size > 0) {
      onProgress(0.8 + 0.2 * (1 - this.running.size / total));
      await Promise.race(this.running);
    }
    app.changed();
  }

  /** Durchgänge zeichnet three.js einmal je Bild der Animationsschleife, außerhalb gar nicht. */
  private inFrame(run: () => void): Promise<void> {
    const { renderer } = this.app;
    return new Promise((resolve, reject) => {
      void renderer.setAnimationLoop(() => {
        void renderer.setAnimationLoop(null);
        try {
          resolve(run());
        } catch (error) {
          reject(error);
        }
      });
    });
  }

  private drawHidden(): void {
    this.app.changed();
    this.hidden = true;
    try {
      this.app.draw();
    } finally {
      this.hidden = false;
    }
  }

  /** Einmalige Berechnungen wie das Himmelslicht brauchen ihren Shader sofort, sonst bleiben sie leer. */
  private mayWait({ camera, material }: RenderObject): boolean {
    return this.hidden || camera === this.app.camera || this.app.background.has(camera) || material.isShadowPassMaterial === true;
  }

  private follow(job: Promise<void>): void {
    this.running.add(job);
    void job.then(() => {
      this.running.delete(job);
      // Karten, die nicht jedes Bild neu entstehen, zeigen sonst eine Lücke.
      if (this.running.size === 0) this.app.changed();
    });
  }

  /** three.js vergisst einen Shader mit seinem letzten Nutzer. Ein gezählter Nutzer mehr hält ihn fest. */
  private keep(thing: Counted): void {
    if (this.kept.has(thing)) return;
    this.kept.add(thing);
    thing.usedTimes++;
  }
}

/**
 * Listen, die noch niemand gefüllt hat, stehen in three.js auf unendlich viele Exemplare. WebGPU
 * bricht dabei ab, WebGL zeichnet still nichts. Wer die Liste füllt, setzt die Zahl danach selbst.
 */
export function emptyUnfilled(scene: THREE.Object3D): void {
  scene.traverse((o) => {
    const { geometry } = o as Partial<THREE.Mesh>;
    if (geometry instanceof THREE.InstancedBufferGeometry && !Number.isFinite(geometry.instanceCount)) geometry.instanceCount = 0;
  });
}

function ancestors(o: THREE.Object3D): THREE.Object3D[] {
  const found: THREE.Object3D[] = [];
  o.traverseAncestors((a) => found.push(a));
  return found;
}

const active = new WeakMap<App, Background>();

/** Übersetzt alle Shader der Szene und stellt danach auf Hintergrundbetrieb um. */
export async function warmUp(app: App, onProgress: (share: number) => void = () => {}): Promise<void> {
  let background = active.get(app);
  if (!background) active.set(app, (background = new Background(app)));
  await background.warmUp(onProgress);
}
