import cameraData from '../data/cameras.json' with { type: 'json' };
import start from '../data/start.json' with { type: 'json' };
import { AirLife } from './airlife/index.ts';
import { AnimalSystem } from './animals/index.ts';
import { BirdSystem } from './birds/index.ts';
import { SkyBirds } from './birds/sky.ts';
import { AudioEngine } from './audio/engine.ts';
import { random as seeded } from './audio/synth.ts';
import { Sound } from './audio/index.ts';
import { courseWorld, exposeCourse } from './cat/course-view.ts';
import { CoursePilot } from './cat/course.ts';
import { homeSpawn } from './home/index.ts';
import { Input } from './cat/input.ts';
import { LookStore } from './cat/look.ts';
import { createCat, type Cat } from './cat/model/index.ts';
import { resume, whereaboutsStore, WhereaboutsKeeper } from './cat/whereabouts.ts';
import { VitalsSystem } from './cat/vitals.ts';
import { BODY } from './story/chapters.ts';
import { progressStore } from './story/tale.ts';
import { CatPlayer, type Spawn } from './cat/player.ts';
import { App, type SystemFactory } from './core/app.ts';
import { exposeAutomation, findCamera } from './core/automation.ts';
import { freeCamera } from './core/free-camera.ts';
import { startLoop } from './core/loop.ts';
import type { Measurement } from './core/metrics.ts';
import { readParams } from './core/params.ts';
import { preloadFiles } from './core/preload.ts';
import { preloadTextures, sharpenTextures } from './core/textures.ts';
import { warmUp } from './core/warm-up.ts';
import { Effects } from './effects/pipeline.ts';
import { fields } from './fields/index.ts';
import { grass } from './ground/grass.ts';
import { HuntSystem } from './hunt/index.ts';
import { landmarks } from './landmarks/index.ts';
import { Narrator } from './narrator/index.ts';
import { Speech } from './narrator/speech.ts';
import { MischiefSystem } from './mischief/index.ts';
import { StorySystem } from './story/index.ts';
import { GrassTrail } from './ground/trail.ts';
import { PawPrints } from './prints/index.ts';
import { yard } from './yard/index.ts';
import { RestSystem } from './rest/index.ts';
import { RoofLife } from './roofs/index.ts';
import { DayCycle } from './sky/cycle.ts';
import { Daylight } from './sky/daylight.ts';
import { horizon } from './sky/horizon.ts';
import { TrafficSystem } from './traffic/index.ts';
import { TerritorySystem } from './territory/index.ts';
import { hideLoading, showFailure, showProgress } from './ui/loading.ts';
import { Ui } from './ui/index.ts';
import { loadMap } from './ui/map-data.ts';
import { SettingsStore } from './ui/settings.ts';
import { water } from './water/index.ts';
import { bridges } from './water/bridges.ts';
import { propGallery } from './props/gallery.ts';
import { Night } from './night/index.ts';
import { installSurfaceWeather, shelter } from './weather/surface.ts';
import { pylons } from './props/pylons.ts';
import { streamedWorld } from './world/streamed-world.ts';
import type { CameraPoint } from './world/schema.ts';

/** Ohne eigene Weltdaten steht der Testparcours am Nullpunkt. */
const COURSE_SPAWN = { x: 0, z: 0, lookAt: { x: 0, z: 1 } };
/** So weit (m) steht die Welt, bevor es losgeht: alles bis zur Fernsicht. */
const START_RADIUS = 700;
/** Prüfbilder laden danach ohnehin die Umgebung ihres Kamerapunkts. */
const MANUAL_RADIUS = 150;
const cameras = cameraData as CameraPoint[];
const stats = document.querySelector<HTMLElement>('#stats')!;

function showStats(backend: string, m: Measurement): void {
  stats.textContent = [
    `${backend}  ${(1000 / m.frameMs.median).toFixed(0)} Bilder/s`,
    `CPU ${m.cpuMs.median.toFixed(1)} ms  GPU ${m.gpuMs ? `${m.gpuMs.median.toFixed(1)} ms` : 'unbekannt'}`,
    `${m.drawCalls} Aufrufe  ${m.triangles.toLocaleString('de')} Dreiecke`,
    `${m.gpuMemoryMB.toFixed(0)} MB Grafikspeicher`,
  ].join('\n');
}

/** Prüfbilder und Werkzeuge beginnen immer an derselben Stelle, Spieler bei ihrem Zuhause. */
function startSpawn(fixed: boolean, at: readonly number[] | null): Spawn {
  if (at) return { x: at[0]!, z: at[1]!, lookAt: { x: at[2] ?? at[0]!, z: at[3] ?? at[1]! + 1 } };
  if (!fixed) return homeSpawn();
  const [x, , z] = start.position as [number, number, number];
  const [tx, , tz] = start.lookAt as [number, number, number];
  return { x, z, lookAt: { x: tx, z: tz } };
}

declare global {
  interface Window {
    /** Für tools/ui.ts, nur auf dem Entwicklungsserver */
    __live?: { player: CatPlayer; ui: Ui; sound: Sound; hunt: HuntSystem | null; birds: BirdSystem | null; territory: TerritorySystem | null; rest: RestSystem | null; traffic: TrafficSystem | null; cycle: DayCycle; prints: PawPrints | null; mischief: MischiefSystem | null; story: StorySystem | null; vitals: VitalsSystem; narrator: Narrator | null };
    /** Für Prüfbilder mit ?manual&autos */
    __traffic?: TrafficSystem;
    /** Nachgebildetes Gamepad aus tools/ui.ts */
    __pad?: (buttons: number[], axes: number[]) => void;
  }
}

interface Animals {
  hunt: HuntSystem | null;
  birds: BirdSystem | null;
  territory: TerritorySystem | null;
  rest: RestSystem | null;
  traffic: TrafficSystem | null;
  prints: PawPrints | null;
  mischief: MischiefSystem | null;
  story: StorySystem | null;
  vitals: VitalsSystem;
}

async function addSoundAndUi(app: App, player: CatPlayer, cat: Cat, look: LookStore, input: Input, { hunt, birds, territory, rest, traffic, prints, mischief, story, vitals }: Animals, cycle: DayCycle): Promise<void> {
  const audio = new AudioEngine();
  const sound = new Sound(app, player, audio);
  if (hunt) sound.follow(hunt);
  if (birds) sound.hearBirds(birds);
  if (territory) sound.hearMarking(territory);
  if (traffic) sound.hearCars(traffic);
  if (mischief) sound.hearMischief(mischief, story);
  sound.rest = rest;
  sound.feel(cycle);
  const onEditor = (open: boolean) => {
    player.portrait = open;
    if (!open) cat.settle();
  };
  look.watch((values) => {
    player.size = values.size / 100;
    void cat.dress(values);
  });
  const settings = new SettingsStore();
  const narrator = mischief && story ? new Narrator(app, player, story, { mischief, hunt, birds, territory, rest, traffic, cycle }) : null;
  if (narrator && story) {
    const speech = (story.speaker = new Speech(audio));
    settings.watch((values) => {
      narrator.on = speech.on = values.narrator > 0;
      if (!speech.on) speech.stop();
    });
    vitals.vitals.tell = (event) => narrator.feel(event) || story.think(BODY[event]);
  }
  const ui = new Ui(app, { player, input, audio, hunt, territory, rest, mischief, story, vitals, cycle, settings, look, onEditor, title: !app.params.course && !app.params.props });
  ui.onSound = (name) => sound.menu(name);
  await app.add(() => sound);
  await app.add(() => ui);
  if (narrator) await app.add(() => narrator);
  if (import.meta.env.DEV) window.__live = { player, ui, sound, hunt, birds, territory, rest, traffic, cycle, prints, mischief, story, vitals, narrator };
  // Im Testparcours stimmt der Ortsplan nicht mit der Welt überein.
  if (app.params.course || app.params.props) return;
  // Der Start wartet nicht auf den Ortsplan.
  loadMap(`${import.meta.env.BASE_URL}world/map.json`).then(
    (map) => {
      if (!map) return;
      sound.map = map;
      ui.useMap(map);
    },
    (error: unknown) => console.warn('Ortsplan nicht lesbar:', error),
  );
}

async function run(): Promise<void> {
  const params = readParams(location.search);
  const testWorld = params.course ? courseWorld : params.props ? propGallery : null;
  // Prüfbilder und Messungen brauchen vom ersten Bild an die scharfen Texturen.
  const playing = !testWorld && !params.manual;
  if (playing) preloadFiles();
  const app = await App.create(params, document.body);
  if (playing) preloadTextures();

  // Bausteine der Arbeitspakete, in der Reihenfolge ihrer Aktualisierung.
  installSurfaceWeather();
  const daylight = new Daylight(app);
  const cycle = new DayCycle(app, daylight);
  let effects: Effects | null = null;
  const parts: SystemFactory[] = [
    () => cycle,
    () => daylight,
    ...(testWorld ? [] : [async (own: App) => (cycle.night = await Night.create(own, daylight))]),
    () => (effects = new Effects(app, daylight, cycle.night?.lamps.field)),
    testWorld ?? streamedWorld,
    ...(testWorld ? [] : [(own: App) => horizon(own, daylight), (own: App) => water(own, daylight, effects!), bridges, grass, fields, landmarks, yard, pylons]),
  ];
  // An einem festen Kamerapunkt und für Bilder steht die Katze nur in der Welt.
  const fixedCamera = !params.course && (params.manual || params.cam !== null);
  const spawn = testWorld ? COURSE_SPAWN : startSpawn(fixedCamera, params.start);
  // Weiter, wo die Katze zuletzt war. Vor der Anfangsszene gibt es noch nichts fortzusetzen.
  const left = playing && !fixedCamera && progressStore.load().seen.includes('anfang') ? whereaboutsStore.load() : null;
  const near = left ?? spawn;
  for (const [i, part] of parts.entries()) {
    // Ohne Weltdaten fehlt der Boden für Wahrzeichen, Hof und Masten.
    if ((part === landmarks || part === yard || part === pylons) && !app.world) continue;
    await app.add(part);
    // Die Worker bauen schon am Dorf, während der Hauptthread noch die übrigen Teile lädt.
    if (part === streamedWorld && playing) void app.world?.prepare(near.x, near.z, START_RADIUS);
    showProgress('parts', (i + 1) / parts.length);
  }

  await app.prepare(near.x, near.z, params.manual ? MANUAL_RADIUS : START_RADIUS, (share) => showProgress('world', share));
  const resumed = left && resume(app, left);
  if (left && !resumed) await app.prepare(spawn.x, spawn.z, START_RADIUS, (share) => showProgress('world', share));
  const input = fixedCamera || params.manual ? undefined : new Input(app.renderer.domElement);
  const cat = await createCat(app);
  shelter(cat.object);
  // Prüfbilder zeigen immer die rote Katze.
  const look = input ? new LookStore() : null;
  if (look) await cat.dress(look.look);
  cat.settle();
  const player = new CatPlayer(app, {
    model: cat,
    spawn,
    playable: !fixedCamera,
    input,
  });
  if (look) player.size = look.look.size / 100;
  if (resumed) player.place(resumed);
  await app.add(() => player);
  if (playing && !fixedCamera) await app.add(() => new WhereaboutsKeeper(player));
  const roofs = testWorld || params.without.has('daecher') ? null : await RoofLife.create(app, { falling: (effects as unknown as Effects).falling, cycle, daylight }, params.manual ? seeded(31) : undefined).catch((error: unknown) => (console.error('Kein Rauch und keine Tropfen:', error), null));
  if (roofs) await app.add(() => roofs);
  const prints = testWorld ? null : await PawPrints.create(app, cat, player.motion);
  if (prints) await app.add(() => prints);
  if (!testWorld) await app.add(() => new GrassTrail(app, player.motion));
  // Prüfbilder zeigen die Herde immer gleich.
  const animals = testWorld ? null : await AnimalSystem.create(app, player, params.manual ? seeded(7) : undefined).catch((error: unknown) => (console.error('Keine Schafe:', error), null));
  if (animals) await app.add(() => animals);
  const driving = !testWorld && !params.without.has('autos') && (!params.manual || params.cars);
  const traffic = driving ? await TrafficSystem.create(app, fixedCamera ? null : player, cycle.night?.lamps.field ?? null, params.manual ? seeded(11) : undefined).catch((error: unknown) => (console.error('Keine Autos:', error), null)) : null;
  if (traffic) {
    traffic.sky = cycle;
    if (params.manual) window.__traffic = traffic;
    await app.add(() => traffic);
  }
  const { falling } = effects as unknown as Effects;
  const airlife = testWorld || params.without.has('insekten') ? null : await AirLife.create(app, { falling, lamps: cycle.night?.lamps.field ?? null, cycle, daylight, player: fixedCamera ? null : player }, params.manual ? seeded(23) : undefined).catch((error: unknown) => (console.error('Keine Insekten:', error), null));
  if (airlife) await app.add(() => airlife);
  // Vor dem Aufwärmen, damit auch der Shader der Mäuse beim Laden entsteht
  const hunt = input && !testWorld ? await HuntSystem.create(app, player).catch((error: unknown) => (console.error('Keine Mäuse:', error), null)) : null;
  const birds = input && !testWorld ? await BirdSystem.create(app, player, hunt).catch((error: unknown) => (console.error('Keine Vögel:', error), null)) : null;
  // Die Vögel zuerst: Ein Miauen zählt nur in dem Bild, in dem die Mäuse es hören.
  const territory = input && !testWorld ? new TerritorySystem(app, player) : null;
  const rest = input && !testWorld ? new RestSystem(app, player, cycle.warmth) : null;
  const mischief = input && !testWorld ? await MischiefSystem.create(app, player).catch((error: unknown) => (console.error('Kein Unfug:', error), null)) : null;
  const hunting = () => hunt !== null && (hunt.carrying || hunt.stalk > 0);
  if (territory) territory.busy = () => hunting() || rest?.pose != null || mischief?.offer != null || mischief?.carrying === true;
  if (mischief) {
    mischief.busy = () => hunting() || rest?.pose != null || territory?.guide != null;
    await app.add(() => mischief);
  }
  if (rest) {
    rest.busy = () => hunting() || territory?.guide != null;
    await app.add(() => rest);
  }
  if (territory) await app.add(() => territory);
  // Nachts und im Schauer sitzen Vögel im Schlafbaum.
  const asleep = () => cycle.running && (cycle.dark > 0.55 || cycle.weather.now.rain > 0.5);
  if (birds) {
    birds.asleep = asleep;
    await app.add(() => birds);
  }
  if (!testWorld && !params.manual && !params.without.has('voegel')) {
    const sky = new SkyBirds(app);
    sky.asleep = asleep;
    await app.add(() => sky);
  }
  if (hunt) await app.add(() => hunt);
  const story = mischief && !params.course && !params.props ? new StorySystem(app, player, mischief, { hunt, territory, rest }) : null;
  if (story) await app.add(() => story);
  const vitals = input ? new VitalsSystem(player) : null;
  if (vitals) {
    await app.add(() => vitals);
    mischief?.listeners.add((event) => event.type === 'eat' && vitals.eat(event.model));
    hunt?.listeners.add((event) => event === 'eaten' && vitals.eat('maus'));
    if (hunt) hunt.hungry = () => vitals.vitals.appetite;
  }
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
  // Ab hier ist die Leitung frei. Was bis zum ersten Bild da ist, erscheint gleich scharf.
  void sharpenTextures();
  // Prüfbilder zeichnen Bild für Bild und dürfen auf jeden Shader warten.
  if (!params.manual) await warmUp(app, (share) => showProgress('shaders', share));
  if (input && look && vitals) await addSoundAndUi(app, player, cat, look, input, { hunt, birds, territory, rest, traffic, prints, mischief, story, vitals }, cycle);
  hideLoading();

  if (params.manual) exposeAutomation(app, cameras, cycle);
  else startLoop(app, params.stats ? (m) => showStats(app.backend, m) : undefined);

  // Vite lädt bei Änderungen neu; ohne Freigabe sammeln sich Grafikkontexte an.
  import.meta.hot?.dispose(() => app.dispose());
}

run().catch((error: unknown) => {
  console.error(error);
  window.__gameError = String(error);
  // Nur wenn wirklich beides fehlt, liegt es am Browser.
  const canDraw = 'gpu' in navigator || document.createElement('canvas').getContext('webgl2') !== null;
  showFailure(
    canDraw
      ? `Das Spiel konnte nicht starten. Fehler: ${error instanceof Error ? error.message : String(error)}`
      : 'Das Spiel konnte nicht starten. Es braucht einen Browser mit WebGPU oder WebGL 2, zum Beispiel ein aktuelles Chrome.',
  );
});
