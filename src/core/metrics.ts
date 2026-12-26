import { GPUTimer } from 'three/webgpu';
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
