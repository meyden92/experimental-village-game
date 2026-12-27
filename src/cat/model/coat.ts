import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { isRedCoat, type CatLook } from '../look.ts';
import type { CoatJob, CoatResult } from './coat.worker.ts';

/** Fellfarbe einer Katze. Haut, Schalen und Deckhaare teilen sie sich. */
export class Coat {
  /** Bleibt immer dieselbe Textur, nur ihr Bild wechselt. So muss kein Shader neu entstehen. */
  readonly map: THREE.Texture;
  /** 0 bis 1: So dunkel ist die Katze. Die Kontraste für die Ferne sind auf helleres Fell abgestimmt, siehe `coatColor`. */
  readonly dark = uniform(0);
  private readonly painted: unknown;
  private readonly path: string;
  private worker: Worker | null = null;
  private busy: { look: CatLook; done: () => void } | null = null;
  private next: { look: CatLook; done: () => void } | null = null;
  private job = 0;
  private mixed: ImageBitmap | null = null;

  constructor(map: THREE.Texture, path: string) {
    this.map = map;
    this.painted = map.image;
    this.path = path;
  }

  /** Fertig, sobald dieses oder ein neueres Fell auf der Katze liegt. */
  wear(look: CatLook): Promise<void> {
    return new Promise((done) => {
      this.next?.done();
      this.next = null;
      if (isRedCoat(look)) {
        this.job++;
        this.busy?.done();
        this.busy = null;
        if (this.mixed) this.show(this.painted, null);
        return done();
      }
      const order = { look, done };
      if (this.busy) this.next = order;
      else this.start(order);
    });
  }

  /** Gibt die Karten wieder frei. Beim nächsten Mal laden sie aus dem Zwischenspeicher des Browsers. */
  rest(): void {
    if (this.busy) return;
    this.worker?.terminate();
    this.worker = null;
  }

  dispose(): void {
    this.worker?.terminate();
    this.map.dispose();
    this.mixed?.close();
  }

  private start(order: { look: CatLook; done: () => void }): void {
    this.busy = order;
    if (!this.worker) {
      this.worker = new Worker(new URL('./coat.worker.ts', import.meta.url), { type: 'module' });
      this.worker.addEventListener('message', (e: MessageEvent<CoatResult>) => this.finish(e.data));
      this.worker.addEventListener('error', (e) => this.finish({ id: this.job, error: e.message }));
    }
    this.worker.postMessage({ id: ++this.job, path: new URL(this.path, location.href).href, look: order.look } satisfies CoatJob);
  }

  private finish(result: CoatResult): void {
    // Inzwischen will der Spieler wieder die gemalte Katze.
    if (result.id !== this.job || !this.busy) {
      if ('image' in result) result.image.close();
      return;
    }
    if ('image' in result) this.show(result.image, result.image);
    else console.error('Fell nicht gemischt:', result.error);
    const { done } = this.busy;
    this.busy = null;
    done();
    const { next } = this;
    this.next = null;
    if (next) this.start(next);
  }

  private show(image: unknown, mixed: ImageBitmap | null): void {
    const old = this.mixed;
    this.mixed = mixed;
    this.map.image = image;
    this.map.needsUpdate = true;
    // Das alte Bild ist längst auf der Grafikkarte.
    old?.close();
  }
}
