import type * as THREE from 'three/webgpu';
import type { Settings } from '../ui/settings.ts';

export type BusName = 'ambience' | 'cat' | 'voice';

const FADE = 0.15;
/** Im Menü tritt die Welt zurück. */
const MENU_LEVEL = 0.35;
/** Solange der Erzähler spricht, wird alles andere leiser. */
const DUCK_LEVEL = 0.45;

export interface PlayOptions {
  bus: BusName;
  gain?: number;
  /** Tempo und damit Tonhöhe, 1 ist unverändert */
  rate?: number;
  /** Ort in der Welt; ohne ihn klingt es überall gleich */
  at?: { x: number; y: number; z: number };
  /** Bis zu dieser Entfernung volle Lautstärke, danach fällt sie mit 1/Entfernung. */
  reach?: number;
  /** Tiefpass in Hz: Luft und Häuser schlucken bei fernen Klängen die Höhen. */
  lowpass?: number;
  /** Ausschnitt in Sekunden */
  offset?: number;
  duration?: number;
  fade?: number;
  delay?: number;
}

/** Mischpult: Katze und Umgebung laufen getrennt in einen gemeinsamen Ausgang mit Begrenzer. */
export class AudioEngine {
  readonly context = new AudioContext({ latencyHint: 'interactive' });
  /** Abgespielte Klänge seit dem Start, für npm run ui */
  readonly played: Record<BusName, number> = { ambience: 0, cat: 0, voice: 0 };
  private readonly master: GainNode;
  private readonly buses: Record<BusName, GainNode>;
  private readonly abort = new AbortController();
  private menu = false;
  private ducked = false;
  private settings: Readonly<Settings> | null = null;

  constructor() {
    const { context } = this;
    const limiter = new DynamicsCompressorNode(context, { threshold: -8, knee: 6, ratio: 12, attack: 0.003, release: 0.2 });
    this.master = new GainNode(context, { gain: 0 });
    this.master.connect(limiter).connect(context.destination);
    this.buses = { ambience: new GainNode(context), cat: new GainNode(context), voice: new GainNode(context) };
    for (const bus of Object.values(this.buses)) bus.connect(this.master);

    // Browser geben Ton erst nach einer Handlung des Spielers frei.
    const { signal } = this.abort;
    for (const type of ['pointerdown', 'keydown', 'click'] as const) {
      addEventListener(type, this.unlock, { signal, capture: true });
    }
    document.addEventListener('visibilitychange', () => (document.hidden ? void context.suspend() : this.unlock()), { signal });
  }

  readonly unlock = (): void => {
    if (this.context.state !== 'running' && this.context.state !== 'closed' && !document.hidden) {
      void this.context.resume().catch(() => {});
    }
  };

  get running(): boolean {
    return this.context.state === 'running';
  }

  bus(name: BusName): AudioNode {
    return this.buses[name];
  }

  apply(settings: Readonly<Settings>): void {
    this.settings = settings;
    this.mix();
  }

  inMenu(open: boolean): void {
    this.menu = open;
    this.mix();
  }

  duck(on: boolean): void {
    if (on === this.ducked) return;
    this.ducked = on;
    this.mix();
  }

  /** Das Ohr sitzt in der Kamera, sonst passten links und rechts nicht zum Bild. */
  listen(camera: THREE.Camera): void {
    const { listener } = this.context;
    const e = camera.matrixWorld.elements;
    const values = [e[12], e[13], e[14], -e[8]!, -e[9]!, -e[10]!, e[4], e[5], e[6]] as number[];
    if (!values.every(Number.isFinite)) return;
    if (listener.positionX) {
      const params = [
        listener.positionX, listener.positionY, listener.positionZ,
        listener.forwardX, listener.forwardY, listener.forwardZ,
        listener.upX, listener.upY, listener.upZ,
      ];
      params.forEach((param, i) => (param.value = values[i]!));
    } else {
      // Firefox kennt nur die alten Methoden.
      const [x, y, z, fx, fy, fz, ux, uy, uz] = values as [number, number, number, number, number, number, number, number, number];
      listener.setPosition(x, y, z);
      listener.setOrientation(fx, fy, fz, ux, uy, uz);
    }
  }

  play(buffer: AudioBuffer, options: PlayOptions): Playing {
    const { context } = this;
    const { bus, gain = 1, rate = 1, at, reach = 2, lowpass, offset = 0, duration = buffer.duration - offset, fade = 0, delay = 0 } = options;
    const source = new AudioBufferSourceNode(context, { buffer, playbackRate: rate });
    const level = new GainNode(context, { gain: fade ? 0 : gain });
    const start = context.currentTime + delay;
    const length = duration / rate;
    if (fade) {
      level.gain.setValueAtTime(0, start);
      level.gain.linearRampToValueAtTime(gain, start + fade);
      level.gain.setValueAtTime(gain, Math.max(start + fade, start + length - fade));
      level.gain.linearRampToValueAtTime(0, start + length);
    }
    const nodes: AudioNode[] = [source, level];
    if (lowpass) nodes.push(new BiquadFilterNode(context, { type: 'lowpass', frequency: lowpass, Q: 0.3 }));
    let panner: PannerNode | null = null;
    if (at) {
      panner = new PannerNode(context, {
        panningModel: 'HRTF',
        distanceModel: 'inverse',
        refDistance: reach,
        positionX: at.x,
        positionY: at.y,
        positionZ: at.z,
      });
      nodes.push(panner);
    }
    nodes.reduce((from, to) => from.connect(to));
    nodes.at(-1)!.connect(this.buses[bus]);
    source.onended = () => nodes.forEach((node) => node.disconnect());
    source.start(start, offset, duration);
    this.played[bus]++;
    return { source, panner, level: level.gain };
  }

  dispose(): void {
    this.abort.abort();
    void this.context.close();
  }

  private mix(): void {
    if (!this.settings) return;
    const { volume, ambience, cat, narrator } = this.settings;
    const back = this.ducked ? DUCK_LEVEL : 1;
    const now = this.context.currentTime;
    // Quadratisch, weil das Ohr Lautstärke nicht linear wahrnimmt.
    const curve = (percent: number) => (percent / 100) ** 2;
    this.master.gain.setTargetAtTime(curve(volume), now, FADE);
    this.buses.ambience.gain.setTargetAtTime(curve(ambience) * 2 * (this.menu ? MENU_LEVEL : 1) * back, now, FADE);
    this.buses.cat.gain.setTargetAtTime(curve(cat) * 1.5 * back, now, FADE);
    this.buses.voice.gain.setTargetAtTime(curve(narrator) * 1.6, now, FADE);
  }
}

export interface Playing {
  source: AudioBufferSourceNode;
  panner: PannerNode | null;
  level: AudioParam;
}
