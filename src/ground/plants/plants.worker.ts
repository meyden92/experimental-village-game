import { buildGrown, buildPlant, FORMS, readGrown, type Grown, type PlantLevel } from './shape.ts';

async function load(url: string): Promise<(Grown | null)[]> {
  try {
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(String(answer.status));
    return readGrown(await answer.arrayBuffer());
  } catch (error) {
    // Ohne die Datei stehen schlichte Ersatzformen, das Spiel startet trotzdem.
    console.warn(`${url} fehlt oder ist beschädigt`, error);
    return [];
  }
}

/** Adresse von plants.bin und Feinheit des Laubs: Ein Worker kennt die Grafikstufe nicht. */
export interface PlantOrder {
  url: string;
  finer: number;
  /** Zweigkarten je Baum in der mittleren Stufe */
  middle: number;
}

async function build({ url, finer, middle }: PlantOrder): Promise<void> {
  const grown = await load(url);
  const levels: PlantLevel[][] = FORMS.map(({ shape, seed }, i) => (grown[i] ? buildGrown(shape, seed, grown[i], middle) : buildPlant(shape, seed, finer)));
  const buffers = levels.flat().flatMap(({ leaves, wood }) => [leaves, ...(wood ? [wood] : [])])
    .flatMap((m) => [m.position.buffer, m.normal.buffer, m.uv.buffer, m.extra.buffer, m.index.buffer]);
  self.postMessage(levels, { transfer: buffers });
}

/** Baut alle Formen einmal beim Start. */
self.onmessage = ({ data }: MessageEvent<PlantOrder>) => {
  // Aus dem Versprechen heraus käme der Fehler nicht bei onerror an
  build(data).catch((error: unknown) => setTimeout(() => { throw error; }));
};
