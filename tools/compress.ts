/**
 * Legt neben jede Datei eine verlustfrei gepackte Fassung (.br) für die Webseite: node tools/compress.ts <Ordner> [Stufe]
 * Der Webserver schickt sie statt des Originals, der Browser packt sie selbst aus. Was es schon gibt, bleibt.
 */
import { existsSync, readdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';

const compress = promisify(brotliCompress);
/** Bilder und Töne sind schon gepackt. */
const PACKED = /\.(webp|png|jpg|mp3|ogg|br)$/;
/** Lohnt sich weniger, bleibt es beim Original. */
const WORTH = 0.97;
const SMALLEST = 1024;

const [folder = 'dist', level = '9'] = process.argv.slice(2);
// So viele Dateien packt Node gleichzeitig, siehe UV_THREADPOOL_SIZE im Dockerfile.
const jobs = Number(process.env.UV_THREADPOOL_SIZE) || Math.min(4, availableParallelism());
const files = readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && !PACKED.test(entry.name))
  .map((entry) => join(entry.parentPath, entry.name))
  .filter((file) => !existsSync(`${file}.br`));

let before = 0;
let after = 0;
await Promise.all(Array.from({ length: jobs }, async () => {
  for (let file = files.pop(); file; file = files.pop()) {
    const data = await readFile(file);
    if (data.length < SMALLEST) continue;
    const packed = await compress(data, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: Number(level),
        [constants.BROTLI_PARAM_LGWIN]: constants.BROTLI_MAX_WINDOW_BITS,
        [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
      },
    });
    const worth = packed.length < data.length * WORTH;
    if (worth) await writeFile(`${file}.br`, packed);
    before += data.length;
    after += worth ? packed.length : data.length;
  }
}));
console.log(`${folder}: ${(before / 1e6).toFixed(0)} MB, gepackt ${(after / 1e6).toFixed(0)} MB`);
