/**
 * Schneidet die Aufnahmen für das Spiel: npm run audio -- [Ordner mit den Rohdateien], Vorgabe welt/ton
 * Schnittliste: tools/audio/schnitte.json. Ergebnis: src/audio/samples/*.mp3 und src/audio/samples.json. Braucht ffmpeg.
 */
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cut, loudest, peak, writeMp3 } from './lib/sound.ts';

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
    const data = cut(join(raw, name), from, to, fade, { highpass, lowpass, denoise });
    const gain = Math.min(TARGET.rms / loudest(data, 0.2), TARGET.peak / peak(data));
    const file = `${name.replace(/\.\w+$/, '')}${cuts.length > 1 ? `-${i + 1}` : ''}.mp3`;
    writeMp3(join(out, file), data.map((v) => v * gain));
    console.log(`${file.padEnd(20)} ${length.toFixed(1)} s  ${(20 * Math.log10(gain)).toFixed(1).padStart(5)} dB  ${(statSync(join(out, file)).size / 1024).toFixed(0)} KB`);
    const source = `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(commons.replaceAll(' ', '_'))}`;
    return { file, sound, title, author, license, licenseUrl, source };
  }),
);
writeFileSync('src/audio/samples.json', `${JSON.stringify(manifest, null, 2)}\n`);
