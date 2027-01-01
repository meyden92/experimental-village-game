/** Aktualisiert den Ordner, startet das Spiel und holt danach jede Minute Neues: npm start */
import { spawn, type ChildProcess } from 'node:child_process';
import { needsRestart, pullMain, update } from './lib/update.ts';

const INTERVAL = 60_000;
const root = process.cwd();

/** Gibt null zurück, wenn es nicht geklappt hat. */
function attempt<T>(step: (root: string) => T): T | null {
  try {
    return step(root);
  } catch (error) {
    // Ohne Netz oder bei eigenen Änderungen im Ordner läuft das Spiel mit dem alten Stand weiter.
    console.warn(`Nicht aktualisiert: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

let server: ChildProcess;
/** Gesetzt, während der Server für neue Pakete oder Kacheln steht. */
let stopped: (() => void) | null = null;

function serve(open: boolean): void {
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', ...(open ? ['--open'] : [])], {
    cwd: root,
    stdio: 'inherit',
  });
  server.on('exit', (code) => {
    if (!stopped) process.exit(code ?? 0);
    stopped();
    stopped = null;
  });
}

function stop(): Promise<void> {
  return new Promise((resolve) => {
    stopped = resolve;
    server.kill();
  });
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => server.kill(signal));

/** Packt geänderte Texturen in einem eigenen Prozess, denn die Pakete dafür kommen erst mit dem Update. */
function packTextures(): Promise<void> {
  return new Promise((resolve) => {
    spawn(process.execPath, ['tools/textures.ts'], { cwd: root, stdio: 'inherit' }).on('exit', (code) => {
      // Ungepackt lädt das Spiel die Bilder, es braucht nur mehr Grafikspeicher.
      if (code !== 0) console.warn('Die Texturen sind nicht gepackt.');
      resolve();
    });
  });
}

attempt(update);
await packTextures();
serve(true);

let busy = false;
async function refresh(): Promise<void> {
  const code = attempt(pullMain);
  if (code) console.log('Neuer Stand von main geladen.');
  // Code lädt Vite selbst nach. Neue Pakete und Kacheln kommen bei stehendem Server.
  if (code !== null && needsRestart(root)) {
    await stop();
    const updated = attempt(update);
    await packTextures();
    serve(false);
    // Sonst stünde der Server jede Minute wieder still. Der nächste Start versucht es erneut.
    if (!updated) clearInterval(timer);
  } else if (code) await packTextures();
}
const timer = setInterval(() => {
  if (busy) return;
  busy = true;
  void refresh().finally(() => (busy = false));
}, INTERVAL);
