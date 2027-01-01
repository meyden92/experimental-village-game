import generated from './generated.json' with { type: 'json' };
import manifest from './samples.json' with { type: 'json' };
import { seamless } from './synth.ts';

export interface Sample {
  file: string;
  /** Klang im Spiel, zum Beispiel `amsel`. Mehrere Dateien je Klang wechseln sich ab. */
  sound: string;
  title: string;
  author: string;
  license: string;
  licenseUrl: string;
  source: string;
}

export const SAMPLES: readonly Sample[] = manifest;

/** Mit KI erzeugte Klänge (`npm run audio:erzeugt`): mehrere Spielarten hintereinander in einer Datei oder eine Schleife */
export interface Generated {
  file: string;
  sound: string;
  /** Beginn und Länge jeder Spielart in Sekunden */
  slices?: number[][];
  loop?: boolean;
}

/** Geladene Klänge; leer, solange noch geladen wird. Bis dahin springen die berechneten ein. */
export type SoundBank = () => ReadonlyMap<string, AudioBuffer[]>;

export const GENERATED: readonly Generated[] = generated;
const URLS = {
  ...import.meta.glob<string>('./samples/*.mp3', { query: '?url', import: 'default', eager: true }),
  ...import.meta.glob<string>('./generated/*.mp3', { query: '?url', import: 'default', eager: true }),
};
/** MP3 verschiebt den Ton je nach Browser ein wenig. Darum wird großzügig geschnitten (s) und die Stille vorn entfernt. */
const CUT = { before: 0.03, after: 0.05, silence: 0.02, lead: 0.002 };
/** Schleifen: Rand, der wegfällt, und Überblendung in Sekunden */
const LOOP = { edge: 0.05, overlap: 0.4 };

/** Eine Spielart aus der Datei, ohne Stille am Anfang */
export function cutSlice(data: Float32Array, rate: number, at: number, length: number): Float32Array<ArrayBuffer> {
  const raw = data.slice(Math.max(0, Math.round((at - CUT.before) * rate)), Math.round((at + length + CUT.after) * rate)) as Float32Array<ArrayBuffer>;
  const peak = raw.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  const first = raw.findIndex((value) => Math.abs(value) > peak * CUT.silence);
  return raw.slice(Math.max(0, first - Math.round(CUT.lead * rate)));
}

/** Alle Spielarten einer erzeugten Datei, eine Schleife nahtlos */
export function cutGenerated({ slices, loop }: Generated, data: Float32Array, rate: number): Float32Array<ArrayBuffer>[] {
  if (!loop) return (slices ?? []).map(([at, length]) => cutSlice(data, rate, at!, length!));
  const edge = Math.round(LOOP.edge * rate);
  return [seamless(data.subarray(edge, data.length - edge), Math.round(LOOP.overlap * rate))];
}

/** Lädt alle Aufnahmen und erzeugten Klänge. Was fehlt oder nicht lesbar ist, bleibt still und hält das Spiel nicht auf. */
export async function loadSamples(context: BaseAudioContext): Promise<Map<string, AudioBuffer[]>> {
  const sounds = new Map<string, AudioBuffer[]>();
  const load = async (path: string, sound: string, split: (buffer: AudioBuffer) => AudioBuffer[]): Promise<void> => {
    try {
      const response = await fetch(URLS[path]!);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffers = split(await context.decodeAudioData(await response.arrayBuffer()));
      sounds.set(sound, [...(sounds.get(sound) ?? []), ...buffers]);
    } catch (error) {
      console.warn(`Ton ${path} fehlt:`, error);
    }
  };
  await Promise.all([
    ...SAMPLES.map(({ file, sound }) => load(`./samples/${file}`, sound, (buffer) => [buffer])),
    ...GENERATED.map((entry) =>
      load(`./generated/${entry.file}`, entry.sound, (buffer) => {
        const { sampleRate } = buffer;
        return cutGenerated(entry, buffer.getChannelData(0), sampleRate).map((data) => {
          const part = new AudioBuffer({ length: data.length, sampleRate });
          part.copyToChannel(data, 0);
          return part;
        });
      }),
    ),
  ]);
  return sounds;
}
