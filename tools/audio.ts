/**
 * Schneidet die Aufnahmen für das Spiel: npm run audio -- [Ordner mit den Rohdateien], Vorgabe welt/ton
 * Schnittliste: tools/audio/schnitte.json. Ergebnis: src/audio/samples/*.mp3 und src/audio/samples.json. Braucht ffmpeg.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

interface Cut {
  /** Ausschnitt in Sekunden */
  from: number;
  to: number;
  /** Ein- und Ausblenden in Sekunden */
  fade?: [number, number];
}

interface Recording {
  raw: string;
  sound: string;
  /** Dateiname auf Wikimedia Commons */
  commons: string;
  title: string;
  author: string;
  license: string;
  licenseUrl: string;
  /** Hoch- und Tiefpass in Hz gegen Rumpeln und Rauschen */
  highpass?: number;
  lowpass?: number;
  /** Rauschminderung in dB */
  denoise?: number;
  cuts: Cut[];
}

const RATE = 44100;
/** Lauteste 200 ms jeder Aufnahme (RMS) und höchste Spitze, damit alle gleich laut ins Mischpult gehen */
const TARGET = { rms: 0.16, peak: 0.89 };

const raw = process.argv[2] ?? 'welt/ton';
const out = 'src/audio/samples';
const recordings = JSON.parse(readFileSync('tools/audio/schnitte.json', 'utf8')) as Recording[];
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const manifest = recordings.flatMap(({ raw: name, sound, commons, title, author, license, licenseUrl, highpass, lowpass, denoise, cuts }) =>
  cuts.map(({ from, to, fade = [0.01, 0.05] }, i) => {
    const length = to - from;
    // Die Filter laufen über die ganze Datei, damit sie am Schnitt schon eingeschwungen sind.
    const filters = [
      highpass && `highpass=f=${highpass}`,
      highpass && `highpass=f=${highpass}`,
      lowpass && `lowpass=f=${lowpass}`,
      denoise && `afftdn=nr=${denoise}:tn=1`,
      `atrim=${from}:${to}`,
      'asetpts=PTS-STARTPTS',
      `afade=t=in:d=${fade[0]}`,
      `afade=t=out:st=${length - fade[1]}:d=${fade[1]}`,
    ].filter(Boolean);
    const pcm = ffmpeg(['-i', join(raw, name), '-ac', '1', '-ar', `${RATE}`, '-af', filters.join(','), '-f', 'f32le', '-']);
    const data = new Float32Array(new Uint8Array(pcm).buffer);
    const gain = Math.min(TARGET.rms / loudest(data), TARGET.peak / data.reduce((max, v) => Math.max(max, Math.abs(v)), 0));
    const file = `${name.replace(/\.\w+$/, '')}${cuts.length > 1 ? `-${i + 1}` : ''}.mp3`;
    ffmpeg(
      ['-f', 'f32le', '-ar', `${RATE}`, '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '96k', '-map_metadata', '-1', '-y', join(out, file)],
      Buffer.from(data.map((v) => v * gain).buffer),
    );
    console.log(`${file.padEnd(20)} ${length.toFixed(1)} s  ${(20 * Math.log10(gain)).toFixed(1).padStart(5)} dB  ${(statSync(join(out, file)).size / 1024).toFixed(0)} KB`);
    const source = `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(commons.replaceAll(' ', '_'))}`;
    return { file, sound, title, author, license, licenseUrl, source };
  }),
);
writeFileSync('src/audio/samples.json', `${JSON.stringify(manifest, null, 2)}\n`);

function ffmpeg(args: string[], input?: Buffer): Buffer {
  return execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { input, maxBuffer: 1 << 28 });
}

function loudest(data: Float32Array): number {
  const size = Math.min(data.length, Math.round(RATE * 0.2));
  let best = 0;
  for (let at = 0; at + size <= data.length; at += size >> 1) {
    let sum = 0;
    for (let i = at; i < at + size; i++) sum += data[i]! ** 2;
    best = Math.max(best, Math.sqrt(sum / size));
  }
  return best;
}
