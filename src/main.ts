import cameraData from '../data/cameras.json';
import start from '../data/start.json';
import { courseWorld, exposeCourse } from './cat/course-view.ts';
import { CoursePilot } from './cat/course.ts';
import { CatPlayer, type Spawn } from './cat/player.ts';
import { App } from './core/app.ts';
import { exposeAutomation, findCamera } from './core/automation.ts';
import { freeCamera } from './core/free-camera.ts';
import { startLoop } from './core/loop.ts';
import type { Measurement } from './core/metrics.ts';
import { readParams } from './core/params.ts';
import { Effects } from './effects/pipeline.ts';
import { Daylight } from './sky/daylight.ts';
import { streamedWorld } from './world/streamed-world.ts';
import type { CameraPoint } from './world/schema.ts';

/** Ohne eigene Weltdaten steht der Testparcours am Nullpunkt. */
const COURSE_SPAWN = { x: 0, z: 0, lookAt: { x: 0, z: 1 } };
/** So weit (m) muss die Welt stehen, bevor es losgeht. Der Rest lädt beim Spielen nach. */
const START_RADIUS = 150;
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

function startSpawn(): Spawn {
  const [x, , z] = start.position as [number, number, number];
  const [tx, , tz] = start.lookAt as [number, number, number];
  return { x, z, lookAt: { x: tx, z: tz } };
}

async function run(): Promise<void> {
  const params = readParams(location.search);
  const app = await App.create(params, document.body);

  // Bausteine der Arbeitspakete, in der Reihenfolge ihrer Aktualisierung.
  const daylight = new Daylight(app);
  await app.add(() => daylight);
  await app.add(() => new Effects(app, daylight));
  await app.add(params.course ? courseWorld : streamedWorld);

  // An einem festen Kamerapunkt und für Bilder steht die Katze nur in der Welt.
  const fixedCamera = !params.course && (params.manual || params.cam !== null);
  const spawn = params.course ? COURSE_SPAWN : startSpawn();
  await app.prepare(spawn.x, spawn.z, START_RADIUS);
  const player = new CatPlayer(app, {
    spawn,
    playable: !fixedCamera,
  });
  await app.add(() => player);
  if (params.course && (params.course === 'auto' || params.manual)) {
    const pilot = new CoursePilot(player.motion);
    player.pilot = (dt) => pilot.next(dt);
    if (params.manual) exposeCourse(app, player, pilot);
  }
  if (fixedCamera && !params.manual) await app.add(freeCamera);
  if (params.cam) {
    const point = findCamera(cameras, params.cam);
    await app.prepare(point.position[0], point.position[2], START_RADIUS);
    app.placeCamera(point);
  }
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
