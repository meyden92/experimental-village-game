/** Aktualisiert den Ordner, startet das Spiel und holt danach jede Minute Neues: npm start */
import { spawn, type ChildProcess } from 'node:child_process';
import { update, type Changes } from './lib/update.ts';

const INTERVAL = 60_000;
const root = process.cwd();

function tryUpdate(): Changes | null {
  try {
    return update(root);
  } catch (error) {
    // Ohne Netz oder bei eigenen Änderungen im Ordner läuft das Spiel mit dem alten Stand weiter.
    console.warn(`Nicht aktualisiert: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

let server: ChildProcess;
let restarting = false;

function serve(open: boolean): void {
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', ...(open ? ['--open'] : [])], {
    cwd: root,
    stdio: 'inherit',
  });
  server.on('exit', (code) => {
    if (!restarting) process.exit(code ?? 0);
    restarting = false;
    serve(false);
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

tryUpdate();
await packTextures();
serve(true);
setInterval(() => {
  const changes = tryUpdate();
  if (changes?.code) {
    console.log('Neuer Stand von main geladen.');
    void packTextures();
  }
  // Code lädt Vite selbst nach. Neue Pakete und Kacheln sieht es erst nach einem Neustart.
  if (changes?.dependencies || changes?.world) {
    restarting = true;
    server.kill();
  }
}, INTERVAL);
