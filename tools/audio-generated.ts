/**
 * Schneidet die auf fal.ai erzeugten Geräusche: npm run audio:erzeugt -- [Ordner mit den Rohdateien]
 * Schnittliste: tools/audio/erzeugt.json. Ergebnis: src/audio/generated/*.mp3 und src/audio/generated.json. Braucht ffmpeg.
 */
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cut, loudest, peak, RATE, writeMp3 } from './lib/sound.ts';

interface Sound {
  sound: string;
  /** Lautstärke gegenüber den anderen, angeglichen an den berechneten Klang, den es ersetzt */
  level: number;
  highpass?: number;
  denoise?: number;
  fade?: [number, number];
  kbps?: number;
  /** Läuft endlos; die Naht verdeckt das Spiel beim Laden. */
  loop?: boolean;
  /** Rohdatei, Anfang und Ende in Sekunden */
  cuts: [raw: string, from: number, to: number][];
}

/** Lauteste 50 ms (RMS) und höchste Spitze bei `level` 1 */
const TARGET = { rms: 0.16, peak: 0.89 };
/** Stille zwischen zwei Stücken einer Datei (s). Das Spiel schneidet großzügig aus, weil MP3 etwas verschiebt. */
const GAP = 0.15;

const raw = process.argv[2] ?? '/mnt/project-files/ton/erzeugt';
const out = 'src/audio/generated';
const { sounds } = JSON.parse(readFileSync('tools/audio/erzeugt.json', 'utf8')) as { sounds: Sound[] };
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const manifest = sounds.map(({ sound, level, fade, kbps, loop, cuts, ...clean }) => {
  const parts = cuts.map(([name, from, to]) => {
    const data = cut(join(raw, `${name}.mp3`), from, to, fade ?? (loop ? [0.005, 0.005] : [0.003, Math.min(0.06, (to - from) / 3)]), clean);
    const gain = Math.min((TARGET.rms * level) / loudest(data, 0.05), TARGET.peak / peak(data));
    return data.map((v) => v * gain);
  });
  const gap = Math.round(GAP * RATE);
  const all = new Float32Array(parts.reduce((sum, part) => sum + part.length + gap, loop ? -gap : gap));
  let at = loop ? 0 : gap;
  const slices = parts.map((part) => {
    all.set(part, at);
    const slice = [at / RATE, part.length / RATE].map((s) => Math.round(s * 1000) / 1000);
    at += part.length + gap;
    return slice;
  });
  const file = `${sound}.mp3`;
  writeMp3(join(out, file), all, kbps);
  console.log(`${file.padEnd(22)} ${`${parts.length}`.padStart(2)} Stücke  ${(statSync(join(out, file)).size / 1024).toFixed(0).padStart(4)} KB`);
  return loop ? { file, sound, loop } : { file, sound, slices };
});
writeFileSync('src/audio/generated.json', `[\n${manifest.map((entry) => `  ${JSON.stringify(entry)}`).join(',\n')}\n]\n`);
