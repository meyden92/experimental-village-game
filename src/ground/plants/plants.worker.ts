import { buildGrown, buildPlant, FORMS, readGrown, type PlantLevel } from './shape.ts';

async function build(url: string): Promise<void> {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
  const grown = readGrown(await answer.arrayBuffer());
  const levels: PlantLevel[][] = FORMS.map(({ shape, seed }, i) => (grown[i] ? buildGrown(shape, seed, grown[i]) : buildPlant(shape, seed)));
  const buffers = levels.flat().flatMap(({ leaves, wood }) => [leaves, ...(wood ? [wood] : [])])
    .flatMap((m) => [m.position.buffer, m.normal.buffer, m.uv.buffer, m.extra.buffer, m.index.buffer]);
  self.postMessage(levels, { transfer: buffers });
}

/** Baut alle Formen einmal beim Start. Die Nachricht nennt die Adresse von plants.bin. */
self.onmessage = ({ data }: MessageEvent<string>) => {
  // Aus dem Versprechen heraus käme der Fehler nicht bei onerror an
  build(data).catch((error: unknown) => setTimeout(() => { throw error; }));
};
