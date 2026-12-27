import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { read, write } from 'ktx-parse';
import { encodeToKTX2 } from 'ktx2-encoder';
import type { Plugin } from 'vite';
import { SMALLEST_SHRUNK, START_STEPS, startKey, TEXTURE_FOLDER, TEXTURE_SETS, type TextureIndex, type TextureSet } from '../../src/core/texture-sets.ts';
import type { LayerJob } from './texture-worker.ts';

/** Hochzählen, wenn sich das Packen ändert: Dann entstehen alle Dateien neu. */
const VERSION = 1;

type Sets = Readonly<Record<string, TextureSet>>;
const folderOf = (root: string) => join(root, 'public', TEXTURE_FOLDER);

export const layersOf = ({ images, sheet }: TextureSet): number => (sheet ? sheet.columns * sheet.rows : images.length);

/** Der Name trägt den Inhalt der Bilder: Ändert sich eines, passt die Datei nicht mehr. */
export function fileOf(root: string, id: string, set: TextureSet): string {
  const hash = createHash('sha256').update(`${VERSION} ${JSON.stringify(set)}`);
  for (const image of [...set.images, ...(set.alpha ?? [])]) hash.update(readFileSync(join(root, 'public', image)));
  return `${id}.${hash.digest('hex').slice(0, 12)}.ktx2`;
}

const startFileOf = (file: string): string => file.replace(/ktx2$/, 'start.ktx2');

/** Trägt die Dateien ein, die zu den heutigen Bildern passen. Alte fallen weg, das Spiel lädt dann die Bilder. */
export function indexTextures(root: string, sets: Sets = TEXTURE_SETS): string[] {
  const folder = folderOf(root);
  if (!existsSync(folder)) return Object.keys(sets);
  const index: TextureIndex = {};
  const missing: string[] = [];
  for (const [id, set] of Object.entries(sets)) {
    if (![...set.images, ...(set.alpha ?? [])].every((image) => existsSync(join(root, 'public', image)))) {
      console.warn(`Textur ${id}: Es fehlen Bilder, siehe src/core/texture-sets.ts`);
      continue;
    }
    const file = fileOf(root, id, set);
    if (!existsSync(join(folder, file))) {
      missing.push(id);
      continue;
    }
    index[id] = file;
    if (set.size >= SMALLEST_SHRUNK && existsSync(join(folder, startFileOf(file)))) index[startKey(id)] = startFileOf(file);
  }
  const used = new Set(Object.values(index));
  for (const file of readdirSync(folder)) if (!used.has(file) && file.endsWith('.ktx2')) rmSync(join(folder, file));
  writeFileSync(join(folder, 'index.json'), JSON.stringify(index));
  return missing;
}

/** Packt alles, was fehlt oder veraltet ist. Gibt die Namen der neuen Texturen zurück. */
export async function packTextures(root: string, sets: Sets = TEXTURE_SETS, onDone: (id: string) => void = () => {}): Promise<string[]> {
  const folder = folderOf(root);
  mkdirSync(folder, { recursive: true });
  const missing = indexTextures(root, sets);
  if (missing.length === 0) return shrinkTextures(root, sets), missing;
  const jobs = missing.flatMap((id) => Array.from({ length: layersOf(sets[id]!) }, (_, layer) => ({ id, layer })));
  const done = new Map(missing.map((id) => [id, [] as Uint8Array[][]]));
  await runWorkers(jobs.map(({ id, layer }) => ({ root, set: sets[id]!, layer })), async (job, levels) => {
    const { id, layer } = jobs[job]!;
    const layers = done.get(id)!;
    layers[layer] = levels;
    if (Object.keys(layers).length < layersOf(sets[id]!)) return;
    done.delete(id);
    const target = join(folder, fileOf(root, id, sets[id]!));
    // Bricht der Lauf ab, bleibt keine halbe Datei unter dem richtigen Namen liegen.
    writeFileSync(`${target}.neu`, await container(sets[id]!, layers));
    renameSync(`${target}.neu`, target);
    onDone(id);
  });
  shrinkTextures(root, sets);
  return missing;
}

/** Schneidet aus jeder großen Datei die kleine Fassung für den Start: dieselben Blöcke ohne die größten Verkleinerungsstufen. */
function shrinkTextures(root: string, sets: Sets): void {
  const folder = folderOf(root);
  for (const [id, set] of Object.entries(sets)) {
    if (set.size < SMALLEST_SHRUNK || ![...set.images, ...(set.alpha ?? [])].every((image) => existsSync(join(root, 'public', image)))) continue;
    const file = fileOf(root, id, set);
    const target = join(folder, startFileOf(file));
    if (existsSync(target) || !existsSync(join(folder, file))) continue;
    const small = read(readFileSync(join(folder, file)));
    small.levels = small.levels.slice(START_STEPS);
    small.levelCount = small.levels.length;
    small.pixelWidth = small.pixelHeight = set.size >> START_STEPS;
    writeFileSync(`${target}.neu`, write(small));
    renameSync(`${target}.neu`, target);
  }
  indexTextures(root, sets);
}

function runWorkers(jobs: LayerJob[], onResult: (job: number, levels: Uint8Array[]) => Promise<void>): Promise<void> {
  const count = Math.min(jobs.length, Math.max(1, availableParallelism() - 1));
  // Der Packer schreibt viel auf die Standardausgabe, das liest niemand.
  const workers = Array.from({ length: count }, () => new Worker(new URL('./texture-worker.ts', import.meta.url), { stdout: true }));
  let next = 0;
  const work = (worker: Worker): Promise<void> => new Promise((resolve, reject) => {
    let current = 0;
    const start = () => {
      if (next === jobs.length) return resolve();
      current = next++;
      worker.postMessage(jobs[current]);
    };
    worker.on('error', reject);
    worker.on('message', (result: { levels: Uint8Array[] } | { error: string }) => {
      if ('error' in result) return reject(new Error(result.error));
      onResult(current, result.levels).then(start, reject);
    });
    worker.stdout.resume();
    start();
  });
  return Promise.all(workers.map(work)).then(() => {}).finally(() => Promise.all(workers.map((worker) => worker.terminate())));
}

/** Setzt die Ebenen zu einer KTX2-Datei zusammen: je Verkleinerung alle Ebenen hintereinander. */
async function container({ size, srgb, single }: TextureSet, layers: Uint8Array[][]): Promise<Uint8Array> {
  const blank = { data: new Uint8Array(64), width: 4, height: 4 };
  const file = read(await encodeToKTX2(blank.data, {
    isUASTC: true, generateMipmap: false, needSupercompression: false, isPerceptual: srgb, isSetKTX2SRGBTransferFunc: srgb,
    imageDecoder: () => Promise.resolve(blank),
  }));
  file.pixelWidth = file.pixelHeight = size;
  file.layerCount = single ? 0 : layers.length;
  file.levels = layers[0]!.map((_, level) => {
    const levelData = new Uint8Array(Buffer.concat(layers.map((levels) => levels[level]!)));
    return { levelData, uncompressedByteLength: levelData.byteLength };
  });
  file.levelCount = file.levels.length;
  return write(file);
}

/** Prüft beim Start des Entwicklungsservers, welche gepackten Texturen noch zu den Bildern passen. */
export const packedTextures = (): Plugin => ({
  name: 'packed-textures',
  configureServer({ config }) {
    const missing = indexTextures(config.root);
    if (missing.length > 0) config.logger.info(`${missing.length} Texturen sind nicht gepackt, das Spiel lädt dafür Bilder. Packen: npm run textures`);
  },
});
