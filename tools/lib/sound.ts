/** Gemeinsames der Tonwerkzeuge: ffmpeg rufen und Lautstärke messen */
import { execFileSync } from 'node:child_process';

export const RATE = 44100;

export function ffmpeg(args: string[], input?: Buffer): Buffer {
  return execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { input, maxBuffer: 1 << 28 });
}

/** Ausschnitt einer Datei als Zahlenreihe, einkanalig mit `RATE`. Die Filter laufen über die ganze Datei, damit sie am Schnitt schon eingeschwungen sind. */
export function cut(file: string, from: number, to: number, [rise, fall]: readonly [number, number], clean: { highpass?: number; lowpass?: number; denoise?: number }): Float32Array {
  const filters = [
    clean.highpass && `highpass=f=${clean.highpass}`,
    clean.highpass && `highpass=f=${clean.highpass}`,
    clean.lowpass && `lowpass=f=${clean.lowpass}`,
    clean.denoise && `afftdn=nr=${clean.denoise}:tn=1`,
    `atrim=${from}:${to}`,
    'asetpts=PTS-STARTPTS',
    `afade=t=in:d=${rise}`,
    `afade=t=out:st=${to - from - fall}:d=${fall}`,
  ].filter(Boolean);
  const pcm = ffmpeg(['-i', file, '-ac', '1', '-ar', `${RATE}`, '-af', filters.join(','), '-f', 'f32le', '-']);
  return new Float32Array(new Uint8Array(pcm).buffer);
}

export function writeMp3(file: string, data: Float32Array, kbps = 96): void {
  ffmpeg(
    ['-f', 'f32le', '-ar', `${RATE}`, '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', `${kbps}k`, '-map_metadata', '-1', '-y', file],
    Buffer.from(data.buffer, data.byteOffset, data.byteLength),
  );
}

export const peak = (data: Float32Array): number => data.reduce((max, v) => Math.max(max, Math.abs(v)), 0);

/** Lautester Abschnitt dieser Länge in Sekunden (RMS) */
export function loudest(data: Float32Array, span: number): number {
  const size = Math.min(data.length, Math.round(RATE * span));
  let best = 0;
  for (let at = 0; at + size <= data.length; at += size >> 1) {
    let sum = 0;
    for (let i = at; i < at + size; i++) sum += data[i]! ** 2;
    best = Math.max(best, Math.sqrt(sum / size));
  }
  return best;
}
