import cameraData from '../data/cameras.json';
import start from '../data/start.json';
import { App } from './core/app.ts';
import { exposeAutomation, findCamera } from './core/automation.ts';
import { freeCamera } from './core/free-camera.ts';
import { startLoop } from './core/loop.ts';
import type { Measurement } from './core/metrics.ts';
import { readParams } from './core/params.ts';
import { daylight } from './sky/daylight.ts';
import { emptyWorld } from './world/empty-world.ts';
import type { CameraPoint } from './world/schema.ts';

type Vec3 = [number, number, number];

const START_CAMERA = { distance: 2, height: 0.55, fov: 55 };
const cameras = cameraData as CameraPoint[];
const message = document.querySelector<HTMLElement>('#message')!;
const stats = document.querySelector<HTMLElement>('#stats')!;

function showStats(backend: string, m: Measurement): void {
  stats.textContent = [
    `${backend}  ${(1000 / m.frameMs.median).toFixed(0)} Bilder/s`,
    `CPU ${m.cpuMs.median.toFixed(1)} ms  GPU ${m.gpuMs ? `${m.gpuMs.median.toFixed(1)} ms` : 'unbekannt'}`,
    `${m.drawCalls} Aufrufe  ${m.triangles.toLocaleString('de')} Dreiecke`,
    `${m.gpuMemoryMB.toFixed(0)} MB Grafikspeicher`,
  ].join('\n');
}

/** Blick über die Schulter der Katze am Startplatz. */
function behindCat(): Pick<CameraPoint, 'position' | 'target' | 'fov'> {
  const [x, , z] = start.position as Vec3;
  const [tx, ty, tz] = start.lookAt as Vec3;
  const back = START_CAMERA.distance / Math.hypot(tx - x, tz - z);
  return {
    position: [x - (tx - x) * back, START_CAMERA.height, z - (tz - z) * back],
    target: [tx, ty, tz],
    fov: START_CAMERA.fov,
  };
}

async function run(): Promise<void> {
  const params = readParams(location.search);
  const app = await App.create(params, document.body);

  // Bausteine der Arbeitspakete, in der Reihenfolge ihrer Aktualisierung.
  await app.add(daylight);
  await app.add(emptyWorld);
  if (!params.manual) await app.add(freeCamera);

  app.placeCamera(params.cam ? findCamera(cameras, params.cam) : behindCat());
  message.hidden = true;

  if (params.manual) exposeAutomation(app, cameras);
  else startLoop(app, params.stats ? (m) => showStats(app.backend, m) : undefined);

  // Vite lädt bei Änderungen neu; ohne Freigabe sammeln sich Grafikkontexte an.
  import.meta.hot?.dispose(() => app.dispose());
}

run().catch((error: unknown) => {
  console.error(error);
  window.__gameError = String(error);
  message.hidden = false;
  message.textContent =
    'Das Spiel konnte nicht starten. Es braucht einen Browser mit WebGPU oder WebGL 2, zum Beispiel ein aktuelles Chrome.';
});
