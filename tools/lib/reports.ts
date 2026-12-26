import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { ENDPOINT, type Report, type Upload } from '../../src/report/format.ts';

/** Ablage der Meldungen aus dem Spiel. Nicht in Git, denn das Repository ist öffentlich. */
export const REPORTS = 'welt/meldungen';
const FILE = 'meldung.json';
const ID = /^\d{4}-\d{2}-\d{2}-\d{6}(-\d+)?$/;
const IMAGE = /^bild-\d+(-pins)?\.jpg$/;
const DATA_URL = 'data:image/jpeg;base64,';
const MAX_BYTES = 100e6;

export class ReportStore {
  readonly folder: string;

  constructor(folder: string) {
    this.folder = folder;
  }

  /** Neueste zuerst. Unlesbare Einträge stehen nur in der Konsole. */
  list(): Report[] {
    if (!existsSync(this.folder)) return [];
    const reports: Report[] = [];
    for (const id of readdirSync(this.folder).filter((name) => ID.test(name)).sort().reverse()) {
      try {
        reports.push(this.read(id));
      } catch (error) {
        console.warn(`Meldung ${id} ist nicht lesbar: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return reports;
  }

  read(id: string): Report {
    if (!ID.test(id)) throw new Error(`"${id}" ist keine Meldung`);
    return JSON.parse(readFileSync(join(this.folder, id, FILE), 'utf8')) as Report;
  }

  save({ draft, images }: Upload, now = new Date()): Report {
    if (images.length !== draft.views.length) throw new Error('Zu jeder Ansicht gehört ein Bild');
    const files = images.flatMap(({ plain, marked }, i) => [
      [`bild-${i + 1}.jpg`, decode(plain)] as const,
      ...(marked ? [[`bild-${i + 1}-pins.jpg`, decode(marked)] as const] : []),
    ]);
    const id = this.freeId(now);
    const folder = join(this.folder, id);
    mkdirSync(folder, { recursive: true });
    for (const [name, data] of files) writeFileSync(join(folder, name), data);
    const report: Report = {
      version: 1,
      id,
      createdAt: now.toISOString(),
      status: 'open',
      ...draft,
      views: draft.views.map((view, i) => ({ ...view, image: `bild-${i + 1}.jpg`, ...(images[i]!.marked && { marked: `bild-${i + 1}-pins.jpg` }) })),
    };
    this.write(report);
    return report;
  }

  /** Ändert Stand, Antwort oder PR. */
  change(id: string, change: Pick<Partial<Report>, 'status' | 'answer' | 'pr'>, now = new Date()): Report {
    const report = { ...this.read(id), ...change, changedAt: now.toISOString() };
    this.write(report);
    return report;
  }

  image(id: string, name: string): Buffer | null {
    const path = join(this.folder, id, name);
    return ID.test(id) && IMAGE.test(name) && existsSync(path) ? readFileSync(path) : null;
  }

  private write(report: Report): void {
    const path = join(this.folder, report.id, FILE);
    // Erst daneben schreiben, damit niemand eine halbe Datei liest.
    writeFileSync(`${path}.neu`, `${JSON.stringify(report, null, 2)}\n`);
    renameSync(`${path}.neu`, path);
  }

  private freeId(now: Date): string {
    const two = (n: number) => String(n).padStart(2, '0');
    const base = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
    let id = base;
    for (let n = 2; existsSync(join(this.folder, id)); n++) id = `${base}-${n}`;
    return id;
  }
}

function decode(url: string): Buffer {
  if (!url.startsWith(DATA_URL)) throw new Error('Bilder müssen JPEG sein');
  return Buffer.from(url.slice(DATA_URL.length), 'base64');
}

/** Nimmt Meldungen auf dem Entwicklungsserver an. In einem fertigen Build gibt es sie nicht. */
export function reports(): Plugin {
  return {
    name: 'meldungen',
    apply: 'serve',
    configureServer(server) {
      const { root } = server.config;
      const store = new ReportStore(process.env.MELDUNGEN ?? join(root, REPORTS));
      server.middlewares.use(ENDPOINT, (request, response) => {
        handle(store, root, request, response).catch((error: unknown) => {
          console.error('Meldung nicht verarbeitet:', error);
          response.statusCode = 400;
          response.end(error instanceof Error ? error.message : String(error));
        });
      });
    },
  };
}

async function handle(store: ReportStore, root: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const [id = '', name = ''] = new URL(request.url ?? '/', 'http://x').pathname.split('/').slice(1);
  const json = (value: unknown) => {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(value));
  };
  // Andere Seiten im selben Browser sollen hier weder lesen noch schreiben.
  const site = request.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') {
    response.statusCode = 403;
    response.end();
  } else if (request.method === 'POST') {
    const body = JSON.parse(await readBody(request)) as unknown;
    if (!id) return json(store.save(body as Upload));
    const { status } = body as { status?: unknown };
    if (status !== 'open' && status !== 'fixed') throw new Error('status muss open oder fixed sein');
    json(store.change(id, { status }));
  } else if (id) {
    const image = store.image(id, name);
    response.statusCode = image ? 200 : 404;
    if (image) response.setHeader('content-type', 'image/jpeg');
    response.end(image);
  } else json({ commit: commitOf(root), reports: store.list() });
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error('Die Meldung ist zu groß');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function commitOf(root: string): string {
  try {
    return execFileSync('git', ['rev-parse', '--short=10', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  } catch {
    return 'unbekannt';
  }
}
