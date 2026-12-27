import manifest from './samples.json' with { type: 'json' };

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
const URLS = import.meta.glob<string>('./samples/*.mp3', { query: '?url', import: 'default', eager: true });

/** Lädt alle Aufnahmen. Was fehlt oder nicht lesbar ist, bleibt still und hält das Spiel nicht auf. */
export async function loadSamples(context: BaseAudioContext): Promise<Map<string, AudioBuffer[]>> {
  const sounds = new Map<string, AudioBuffer[]>();
  await Promise.all(
    SAMPLES.map(async ({ file, sound }) => {
      try {
        const response = await fetch(URLS[`./samples/${file}`]!);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        sounds.set(sound, [...(sounds.get(sound) ?? []), buffer]);
      } catch (error) {
        console.warn(`Ton ${file} fehlt:`, error);
      }
    }),
  );
  return sounds;
}
