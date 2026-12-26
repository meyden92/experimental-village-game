/** Bildrate über einen kurzen Zeitraum */
export interface FrameRate {
  fps: number;
  /** Mittlerer und längster Abstand zweier Bilder in ms. Am längsten erkennt man Ruckler. */
  frameMs: number;
  worstMs: number;
}

/** So lange (ms) sammelt der Zähler, bevor er einen neuen Wert meldet. */
const WINDOW = 500;

/** Zählt die wirklichen Abstände der Bilder, ohne die Bremse, die das Spiel nach Pausen anlegt. */
export class FrameCounter {
  private last: number | null = null;
  private frames = 0;
  private sum = 0;
  private worst = 0;

  /** Einmal pro Bild mit der Uhrzeit in ms. Liefert etwa zweimal pro Sekunde einen Wert. */
  add(now: number): FrameRate | null {
    const { last } = this;
    this.last = now;
    if (last === null) return null;
    const gap = now - last;
    this.frames++;
    this.sum += gap;
    this.worst = Math.max(this.worst, gap);
    if (this.sum < WINDOW) return null;
    const frameMs = this.sum / this.frames;
    const rate = { fps: 1000 / frameMs, frameMs, worstMs: this.worst };
    this.frames = this.sum = this.worst = 0;
    return rate;
  }

  /** Nach einer Pause, etwa im Hintergrund: Die Lücke ist kein Ruckler. */
  restart(): void {
    this.last = null;
    this.frames = this.sum = this.worst = 0;
  }
}

const decimal = (ms: number) => ms.toFixed(1).replace('.', ',');

export function frameRateText({ fps, frameMs, worstMs }: FrameRate): string {
  return `${Math.round(fps)} FPS   ${decimal(frameMs)} ms   längstes ${decimal(worstMs)} ms`;
}
