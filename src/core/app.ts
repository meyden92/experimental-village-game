import * as THREE from 'three/webgpu';
import { Colliders } from '../cat/collision.ts';
import { flatGround, type Ground } from '../world/terrain.ts';
import type { CameraPoint } from '../world/schema.ts';
import type { World } from '../world/world.ts';
import type { Params } from './params.ts';

/** Ein Baustein des Spiels. Jedes Arbeitspaket liefert einen oder mehrere davon. */
export interface System {
  /** Läuft einmal pro Bild vor dem Zeichnen, dt in Sekunden. */
  update?(dt: number): void;
  /** Lädt, was im Umkreis `radius` (m) um eine Stelle zu sehen sein muss. */
  prepare?(x: number, z: number, radius: number): Promise<void>;
  /** Gibt alles frei, was der Baustein angelegt hat. */
  dispose?(): void;
}

export type SystemFactory = (app: App) => System | Promise<System>;

const CAMERA = { fov: 55, near: 0.05, far: 8000 };
/** Höchste Zahl gezeigter Bildpunkte. Darüber sieht man auf einem Laptop keinen Unterschied, die Grafikkarte schon. */
const MAX_OUTPUT_PIXELS = 4e6;
/** Nach einer Pause (Tab im Hintergrund) nicht alles auf einmal nachholen. */
const MAX_DT = 0.1;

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

  /** Zeichnet ein Bild. Die Bildeffekte ersetzen diese Funktion durch ihre Pipeline. */
  draw: () => void = () => this.renderer.render(this.scene, this.camera);

  private pixelLimit = Infinity;
  private readonly systems: System[] = [];

  private constructor(params: Params) {
    this.params = params;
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
    parent.append(app.renderer.domElement);
    app.resize();
    window.addEventListener('resize', app.resize);
    return app;
  }

  get backend(): 'webgpu' | 'webgl2' {
    return (this.renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl2';
  }

  async add(factory: SystemFactory): Promise<void> {
    this.systems.push(await factory(this));
  }

  /** Wartet, bis alle Bausteine die Umgebung einer Stelle geladen haben. */
  async prepare(x: number, z: number, radius = Infinity): Promise<void> {
    for (const system of this.systems) await system.prepare?.(x, z, radius);
  }

  /** Rechnet und zeichnet genau ein Bild. */
  step(dt: number): void {
    const clamped = Math.min(dt, MAX_DT);
    for (const system of this.systems) system.update?.(clamped);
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
    this.renderer.setAnimationLoop(null);
    for (const system of this.systems.toReversed()) system.dispose?.();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private readonly resize = (): void => {
    const { innerWidth: width, innerHeight: height, devicePixelRatio } = window;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const limit = Math.sqrt(MAX_OUTPUT_PIXELS / (width * height));
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.params.pixelRatio, this.pixelLimit, limit));
    this.renderer.setSize(width, height);
  };
}
