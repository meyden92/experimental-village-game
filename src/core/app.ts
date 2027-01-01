import * as THREE from 'three/webgpu';
import { Colliders } from '../cat/collision.ts';
import { flatGround, type Ground } from '../world/terrain.ts';
import { calmDraws } from './calm-draws.ts';
import { plainUvs } from './plain-uv.ts';
import { setupTextures } from './textures.ts';
import type { CameraPoint } from '../world/schema.ts';
import type { World } from '../world/world.ts';
import type { Seen } from '../effects/probe.ts';
import { WHOLE, moveSight } from '../sky/sight.ts';
import type { Params } from './params.ts';
import { quality } from './quality.ts';

/** Ein Baustein des Spiels. Jedes Arbeitspaket liefert einen oder mehrere davon. */
export interface System {
  /** Läuft einmal pro Bild vor dem Zeichnen, dt in Sekunden. */
  update?(dt: number): void;
  /** Lädt, was im Umkreis `radius` (m) um eine Stelle zu sehen sein muss. Meldet den erledigten Anteil. */
  prepare?(x: number, z: number, radius: number, onProgress: (share: number) => void): Promise<void>;
  /**
   * Legt für jeden Shader, der erst unterwegs zum Vorschein käme, ein Netz in der Szene an.
   * Verborgene Netze in der Szene findet das Vorbereiten selbst.
   */
  warmUp?(): void;
  /** Gibt alles frei, was der Baustein angelegt hat. */
  dispose?(): void;
}

/** Eine Schattenkarte, wie sie gleich gezeichnet wird. */
export interface ShadowView {
  /** Nur diese Karte sieht Objekte auf dieser Ebene, zusätzlich zu allem auf Ebene 0. */
  readonly layer: number;
  /** Halbe Kantenlänge des Ausschnitts und Größe eines Bildpunkts in m */
  readonly radius: number;
  readonly texel: number;
  /** Irgendein Punkt auf der Achse des Ausschnitts */
  readonly position: THREE.Vector3;
  /** Achsen der Karte; `sun` zeigt zur Sonne. */
  readonly right: THREE.Vector3;
  readonly up: THREE.Vector3;
  readonly sun: THREE.Vector3;
  /** Nur feste Dinge gehören hinein, keine Pflanzen. */
  readonly solid?: boolean;
  /** Entsteht in diesem Bild neu. Nur dann lohnt es, für sie auszuwählen. */
  readonly due: boolean;
}

/** Diese Ebene zusätzlich einschalten für Netze von `App.mover`, die Schatten werfen. */
export const MOVING = 8;
/** Ebene für die Vorderbeine im Blick aus den Augen der Katze. Nur die Kamera des Spiels sieht sie, kein Spiegel und kein Schatten. */
export const OWN_ARMS = 20;

/** Ein fahrendes Auto in der Nähe, siehe App.driving */
export interface Driving {
  /** Mitte in der Welt und das gezeichnete Netz */
  readonly center: THREE.Vector3;
  readonly object: THREE.Object3D;
  /** Dasselbe Netz für die Schattenkarte; seine Lage setzt src/sky/sun-shadow.ts. */
  readonly caster: THREE.Object3D;
  /** Halbe Breite und halbe Länge in m */
  readonly half: readonly [number, number];
  readonly yaw: number;
}

/** Kennt, was im letzten Bild hinter anderem verschwand, siehe src/effects/veil.ts. Im Zweifel gilt etwas als zu sehen. */
export interface Hiding {
  sphere(x: number, y: number, z: number, radius: number): boolean;
  box(box: THREE.Box3): boolean;
  /** Wie `box`, aber auch solange sich etwas im Wasser spiegelt. Sagt nur, was die Kamera selbst nicht sieht. */
  covers(box: THREE.Box3): boolean;
}

/** Was der Spieler zur Bildrate gewählt hat */
export interface Pacing {
  /** Höchstens so viele Bilder je Sekunde, 0 ohne Grenze */
  limit: number;
  /** So viele Bilder soll die Auflösung möglich machen; 0 lässt sie fest. */
  aim: number;
}

export type SystemFactory = (app: App) => System | Promise<System>;

const CAMERA = { fov: 55, near: 0.05, far: WHOLE };
/** Nach einer Pause (Tab im Hintergrund) nicht alles auf einmal nachholen. */
const MAX_DT = 0.1;

type RenderItem = Parameters<NonNullable<Parameters<THREE.WebGPURenderer['setOpaqueSort']>[0]>>[0];

/** 0 geschlossen, 1 ausgestanzt, 2 Farbe zu einer schon gezeichneten Tiefe, siehe src/core/cutout.ts */
const stage = ({ material }: RenderItem): number =>
  material!.depthFunc === THREE.EqualDepth ? 2 : material!.alphaTest > 0 || (material as THREE.NodeMaterial).maskNode != null ? 1 : 0;

/**
 * Geschlossene Flächen zuerst, Ausgestanztes wie Laub und Gras danach, beides von vorn nach hinten.
 * Nur für geschlossene Flächen erkennt die Grafikkarte vor dem Rechnen, was verdeckt ist.
 */
function opaqueOrder(a: RenderItem, b: RenderItem): number {
  return a.groupOrder! - b.groupOrder! || a.renderOrder! - b.renderOrder!
    || stage(a) - stage(b) || a.z! - b.z! || a.id! - b.id!;
}

/** Holt der Browser eine verlassene Seite aus seinem Zwischenspeicher zurück, fehlt ihr das Grafikgerät. */
const reloadRestored = ({ persisted }: PageTransitionEvent): void => {
  if (persisted) location.reload();
};

export class App {
  readonly renderer: THREE.WebGPURenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
  readonly params: Params;

  /** Bodenhöhe. Das Gelände ersetzt den ebenen Boden, sobald es geladen ist. */
  ground: Ground = flatGround;

  /** Die geladenen Kacheln. null im Testparcours und ohne Weltdaten. */
  world: World | null = null;

  /** Alles Feste außer dem Gelände: Häuser, Mauern, Bäume, Autos. */
  readonly colliders = new Colliders();

  /** Standbild: Die Kamera ruht, nahe Schatten müssen nicht in jedem Bild neu entstehen. Nur für Prüfbilder. */
  still = false;

  /** Zeichnet ein Bild. Die Bildeffekte ersetzen diese Funktion durch ihre Pipeline. */
  draw: () => void = () => this.renderer.render(this.scene, this.camera);

  /** Stelle der Welt unter einem Punkt des letzten Bildes, x und y von 0 bis 1 ab links oben; null beim Himmel. */
  seenAt: (x: number, y: number) => Promise<Seen | null> = () => Promise.resolve(null);

  /**
   * Läuft vor jedem Bild, wenn Kamera und Schattenkarten endgültig stehen. Hier sucht sich
   * eine Schicht mit vielen Exemplaren die heraus, die wirklich zu sehen sind.
   */
  readonly beforeDraw = new Set<(shadows: readonly ShadowView[]) => void>();

  /** Läuft nach jedem Bild, wenn alle Schattenkarten fertig sind. */
  readonly afterDraw = new Set<() => void>();

  /**
   * Zweites Blickfeld: was sich im Wasser spiegelt, siehe src/water/mirror.ts. Wer selbst aussucht, was im Bild ist,
   * nimmt dazu, was hier hineinragt. null, solange sich nichts spiegelt.
   */
  mirrored: THREE.Frustum | null = null;

  /** Kleinteile, die im Spiegelbild fehlen dürfen: Steinchen, Blätter und Laub am Boden erkennt dort niemand. */
  readonly unmirrored = new Set<THREE.Object3D>();

  /** Was verdeckt ist. Null, solange niemand das weiß. */
  hiding: Hiding | null = null;

  /** Setzt das Menü. Prüfbilder und feste Kameras laufen ohne Grenze in fester Auflösung. */
  pacing: Pacing = { limit: 0, aim: 0 };

  /** Vom Spieler gewählte Sichtweite in m, 0 zeigt alles. Im Rundflug (`overview`) ist sie aufgehoben. */
  sight = 0;
  overview = false;

  /** Anteil an den Bildpunkten der Grafikstufe, der gerade gerechnet wird */
  pixelShare = 1;

  /** Weitere Kameras, deren Shader wie die des Bildes im Hintergrund entstehen dürfen */
  readonly background = new Set<THREE.Camera>();

  /** Belichtung im Verhältnis zu draußen: In Zimmern gewöhnt sich das Auge an weniger Licht. */
  exposureGain = 1;

  /** Größere Änderung an dem, was zu sehen ist: Himmelslicht und seltene Schattenkarten neu rechnen. */
  changed: () => void = () => {};

  /** Ein kleines Ding steht nicht mehr da oder liegt jetzt anderswo: nur den weichen Schatten an seinem Fuß neu rechnen. */
  shifted: () => void = () => {};

  /**
   * Was sich ständig bewegt, also die Katze. Ihr Schatten hat eine eigene kleine Karte, die jedes
   * Bild entsteht; alle übrigen Karten dürfen dadurch einige Bilder alt sein. Siehe MOVING.
   */
  mover: THREE.Object3D | null = null;

  /** Fahrende Autos, das nächste zuerst. Die ersten acht werfen einen genauen Schatten. */
  driving: readonly Driving[] = [];

  private pixelLimit = Infinity;
  private readonly systems: System[] = [];

  private constructor(params: Params) {
    this.params = params;
    this.sight = params.sight;
    if (params.sight) this.camera.far = params.sight;
    plainUvs();
    this.renderer = new THREE.WebGPURenderer({
      // Kanten glättet das zeitliche Hochskalieren der Bildeffekte, das verträgt sich nicht mit MSAA.
      antialias: false,
      forceWebGL: params.gl,
      powerPreference: 'high-performance',
      // Nahgrenze 5 cm bei 8 km Sicht: ohne umgekehrte Tiefe flimmern ferne Flächen.
      reversedDepthBuffer: true,
    });
  }

  static async create(params: Params, parent: HTMLElement): Promise<App> {
    const app = new App(params);
    await app.renderer.init();
    calmDraws(app.renderer);
    setupTextures(app.renderer);
    app.renderer.setOpaqueSort(opaqueOrder);
    parent.append(app.renderer.domElement);
    app.resize();
    window.addEventListener('resize', app.resize);
    window.addEventListener('pagehide', app.release);
    window.addEventListener('pageshow', reloadRestored);
    return app;
  }

  get backend(): 'webgpu' | 'webgl2' {
    return (this.renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl2';
  }

  async add(factory: SystemFactory): Promise<void> {
    this.systems.push(await factory(this));
  }

  /** Wartet, bis alle Bausteine die Umgebung einer Stelle geladen haben. */
  async prepare(x: number, z: number, radius = Infinity, onProgress: (share: number) => void = () => {}): Promise<void> {
    for (const system of this.systems) await system.prepare?.(x, z, radius, onProgress);
  }

  /** Nur für warm-up.ts */
  createHidden(): void {
    for (const system of this.systems) system.warmUp?.();
  }

  /** Rechnet und zeichnet genau ein Bild. */
  step(dt: number): void {
    const clamped = Math.min(dt, MAX_DT);
    for (const system of this.systems) system.update?.(clamped);
    moveSight(this.camera, this.overview ? 0 : this.sight, clamped);
    this.draw();
  }

  /** Wahl des Spielers. `?pr` in der Adresszeile gilt zusätzlich. */
  limitPixelRatio(ratio: number): void {
    if (ratio === this.pixelLimit) return;
    this.pixelLimit = ratio;
    this.resize();
  }

  /** Stellt die Kamera auf einen festen Punkt. Höhen zählen ab Boden. */
  placeCamera({ position, target, fov }: Pick<CameraPoint, 'position' | 'target' | 'fov'>): void {
    const onGround = ([x, y, z]: CameraPoint['position']) =>
      new THREE.Vector3(x, this.ground.heightAt(x, z) + y, z);
    this.camera.position.copy(onGround(position));
    this.camera.lookAt(onGround(target));
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('pagehide', this.release);
    window.removeEventListener('pageshow', reloadRestored);
    void this.renderer.setAnimationLoop(null);
    for (const system of this.systems.toReversed()) system.dispose?.();
    void this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /**
   * Beim Neuladen gibt der Browser den Grafikspeicher der alten Seite erst irgendwann frei, während die neue schon
   * lädt. Zwei Spielstände zusammen können den Tab abstürzen lassen, darum gibt die alte Seite ihn hier sofort her.
   */
  private readonly release = (): void => {
    void this.renderer.setAnimationLoop(null);
    const { device, gl } = this.renderer.backend as unknown as { device?: GPUDevice; gl?: WebGL2RenderingContext };
    device?.destroy();
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  };

  private readonly resize = (): void => {
    const { innerWidth: width, innerHeight: height, devicePixelRatio } = window;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const limit = Math.sqrt(quality.shownPixels / (width * height));
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.params.pixelRatio, this.pixelLimit, limit));
    this.renderer.setSize(width, height);
  };
}
