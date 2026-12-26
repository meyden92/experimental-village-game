import { GPUTimer } from 'three/webgpu';
import type * as THREE from 'three/webgpu';
import type { App } from './app.ts';

export interface Summary {
  median: number;
  p95: number;
  max: number;
}

export interface Measurement {
  frames: number;
  /** Abstand zwischen zwei Bildern in ms, durch die Bildschirmfrequenz begrenzt */
  frameMs: Summary;
  /** Rechenzeit des Hauptthreads pro Bild in ms */
  cpuMs: Summary;
  /** Zeit der Grafikkarte pro Bild in ms, null ohne Unterstützung */
  gpuMs: Summary | null;
  drawCalls: number;
  triangles: number;
  gpuMemoryMB: number;
}

export function summarize(values: readonly number[]): Summary {
  if (values.length === 0) throw new Error('Keine Messwerte');
  const sorted = values.toSorted((a, b) => a - b);
  const at = (q: number) => sorted[Math.ceil(q * sorted.length) - 1]!;
  return { median: at(0.5), p95: at(0.95), max: at(1) };
}

export interface PassCost {
  /** Reihenfolge im Bild, ab 1 */
  order: number;
  name: string;
  /** Läufe je Bild; unter 1 heißt, dass der Durchgang nicht in jedem Bild vorkommt. */
  perFrame: number;
  /** Um so viel später wird das Bild durch diesen Durchgang fertig, in ms je Bild. Die Summe ist die Zeit des Bildes. */
  gpuMs: number;
}

type PassTime = { start: number | null; end: number | null } | null;

/** Was die Messung von three.js' Backend braucht. Die Typen kennen diese Methoden nicht. */
interface TimedBackend {
  beginTimer(): unknown;
  endTimer(timer: unknown): Promise<PassTime>;
  beginRender(context: { textures: THREE.Texture[] | null; depthTexture: THREE.Texture | null; width: number; height: number }): void;
  beginCompute(group: unknown): void;
}

/**
 * GPU-Zeit jedes einzelnen Durchgangs: Schattenkarten, Szene, Bildeffekte. Apple-Grafikkarten rechnen
 * die Ecken eines Durchgangs schon, während der vorige noch Bildpunkte füllt. Deshalb zählt hier nur,
 * wie lange nach dem Ende aller früheren Durchgänge einer fertig wird.
 */
export async function timePasses(app: App, run: () => Promise<number>): Promise<PassCost[]> {
  const backend = app.renderer.backend as unknown as TimedBackend;
  const { beginRender, beginCompute } = backend;
  const found = new Map<string, Promise<PassTime>[]>();
  const timed = (name: string, begin: () => void) => {
    const timer = backend.beginTimer();
    begin();
    const list = found.get(name) ?? [];
    list.push(backend.endTimer(timer));
    found.set(name, list);
  };
  backend.beginRender = (context) => {
    const target = context.textures?.[0] ?? context.depthTexture;
    timed(`${target?.name || (target ? 'ohne Namen' : 'Bildschirm')} ${context.width}x${context.height}`, () => beginRender.call(backend, context));
  };
  backend.beginCompute = (group) => timed('Compute', () => beginCompute.call(backend, group));
  let frames: number;
  try {
    frames = await run();
  } finally {
    Object.assign(backend, { beginRender, beginCompute });
  }
  const costs = [...found].map(([name, runs], i): PassCost => ({ order: i + 1, name, perFrame: runs.length / frames, gpuMs: 0 }));
  const times = await Promise.all([...found.values()].flatMap((runs, i) => runs.map(async (run) => ({ cost: costs[i]!, time: await run }))));
  const ended = times.flatMap(({ cost, time }) => (time?.start != null && time.end != null ? [{ cost, start: time.start, end: time.end }] : []));
  let done = -Infinity;
  for (const { cost, start, end } of ended.sort((a, b) => a.end - b.end)) {
    cost.gpuMs += Math.max(0, end - Math.max(start, done)) / frames;
    done = Math.max(done, end);
  }
  return costs.sort((a, b) => b.gpuMs - a.gpuMs);
}

/** Sammelt die Werte einzelner Bilder. */
export class FrameMeter {
  private readonly app: App;
  private readonly timer: GPUTimer;
  private readonly frame: number[] = [];
  private readonly cpu: number[] = [];
  private readonly gpu: Promise<{ delta: number } | null>[] = [];
  private last: number | null = null;

  constructor(app: App) {
    this.app = app;
    this.timer = new GPUTimer(app.renderer);
  }

  /** Führt ein Bild aus und misst es. */
  record(now: number, run: () => void): void {
    if (this.last !== null) this.frame.push(now - this.last);
    this.last = now;
    this.timer.begin();
    const start = performance.now();
    run();
    this.cpu.push(performance.now() - start);
    this.gpu.push(this.timer.end());
  }

  async finish(): Promise<Measurement> {
    const { info } = this.app.renderer;
    const { drawCalls, triangles } = info.render;
    const gpuMemoryMB = info.memory.total / 2 ** 20;
    const gpu = (await Promise.all(this.gpu)).flatMap((r) => (r ? [r.delta] : []));
    return {
      frames: this.cpu.length,
      frameMs: summarize(this.frame),
      cpuMs: summarize(this.cpu),
      gpuMs: gpu.length > 0 ? summarize(gpu) : null,
      drawCalls,
      triangles,
      gpuMemoryMB,
    };
  }
}
