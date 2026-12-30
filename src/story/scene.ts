import * as THREE from 'three/webgpu';
import type { Controls } from '../cat/input.ts';
import type { Cameraman, View } from '../cat/player.ts';
import type { Point, Pose, SceneScript, Shot } from './scenes.ts';

/** Zurück hinter die Katze (s) und Schwenk von Bild zu Bild (s) */
const HOME = 1.3;
const GLIDE = 1.6;
const FOV = 40;
/** So lange läuft die Szene mindestens, bevor die Sprungtaste sie beendet: Der Druck davor galt noch dem Spiel (s). */
const EARLY = 0.5;

export interface Stage {
  camera: THREE.PerspectiveCamera;
  groundAt(x: number, z: number): number;
  /** Stand der Katze */
  cat(): { x: number; y: number; z: number; yaw: number; size: number };
  homeView(): View;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const matrix = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

/** Spielt die Bilder einer Szene ab und übergibt die Kamera danach wieder an die Katze. */
export class Scene implements Cameraman {
  readonly away = false;
  readonly script: SceneScript;
  /** Gedanke, der gerade im Bild steht */
  text: string | null = null;
  done = false;
  private readonly stage: Stage;
  private index = 0;
  private time = 0;
  private total = 0;
  private leaving: { from: View; time: number } | null = null;
  private last: View;
  private readonly eye = new THREE.Vector3();
  private readonly look = new THREE.Vector3();

  constructor(script: SceneScript, stage: Stage) {
    this.script = script;
    this.stage = stage;
    this.last = this.now();
  }

  /** Titel des Kapitels, nur im ersten Bild */
  get title(): SceneScript['title'] | null {
    return this.index === 0 && !this.leaving && this.time > 0.6 ? (this.script.title ?? null) : null;
  }

  /** Schwarze Balken oben und unten */
  get bars(): boolean {
    return !this.leaving && !this.done;
  }

  update(dt: number, { jump, meow }: Pick<Controls, 'jump' | 'meow'>): void {
    if (this.done) return;
    this.total += dt;
    if ((jump || meow) && this.total > EARLY) this.skip();
    if (this.leaving) return this.leave(dt);
    this.time += dt;
    let shot = this.script.shots[this.index]!;
    if (this.time >= shot.seconds) {
      this.last = this.now();
      this.time -= shot.seconds;
      if (++this.index >= this.script.shots.length) {
        this.leaving = { from: this.last, time: 0 };
        this.text = null;
        return this.leave(0);
      }
      shot = this.script.shots[this.index]!;
    }
    this.text = shot.text && this.time >= (shot.at ?? 0) ? shot.text : null;
    this.frame(shot, this.time / shot.seconds);
  }

  skip(): void {
    if (this.leaving) return;
    this.text = null;
    // Aus der Ferne wird geschnitten statt zurückgeflogen.
    this.leaving = { from: this.stage.homeView(), time: HOME };
  }

  private frame(shot: Shot, t: number): void {
    const { camera } = this.stage;
    const { from, to = from } = shot;
    const share = smooth(t);
    this.point(from.eye, shot, camera.position).lerp(this.point(to.eye, shot, this.eye), share);
    this.point(from.look, shot, this.look).lerp(this.point(to.look, shot, this.eye), share);
    // Nie unter die Wiese
    camera.position.y = Math.max(camera.position.y, this.stage.groundAt(camera.position.x, camera.position.z) + 0.08);
    camera.quaternion.setFromRotationMatrix(matrix.lookAt(camera.position, this.look, UP));
    let fov = betweenBars(THREE.MathUtils.lerp(from.fov ?? FOV, (to as Pose).fov ?? FOV, share));
    const blend = shot.glide ? smooth(Math.min(1, this.time / GLIDE)) : 1;
    if (blend < 1) {
      camera.position.lerpVectors(this.last.position, camera.position.clone(), blend);
      camera.quaternion.slerpQuaternions(this.last.quaternion, camera.quaternion.clone(), blend);
      fov = THREE.MathUtils.lerp(this.last.fov, fov, blend);
    }
    this.widen(fov);
  }

  private leave(dt: number): void {
    const { camera } = this.stage;
    const { leaving } = this;
    const home = this.stage.homeView();
    leaving!.time += dt;
    // Von weit weg wäre der Rückflug hektisch.
    const near = leaving!.from.position.distanceTo(home.position) < 12;
    const share = near ? smooth(Math.min(1, leaving!.time / HOME)) : 1;
    camera.position.lerpVectors(leaving!.from.position, home.position, share);
    camera.quaternion.slerpQuaternions(leaving!.from.quaternion, home.quaternion, share);
    this.widen(THREE.MathUtils.lerp(leaving!.from.fov, home.fov, share));
    if (share >= 1) this.done = true;
  }

  private point([a, h, b]: Point, { cat }: Shot, target: THREE.Vector3): THREE.Vector3 {
    if (!cat) return target.set(a, this.stage.groundAt(a, b) + h, b);
    const { x, y, z, yaw, size } = this.stage.cat();
    const [s, c] = [Math.sin(yaw) * size, Math.cos(yaw) * size];
    return target.set(x + a * c + b * s, y + h * size, z - a * s + b * c);
  }

  private widen(fov: number): void {
    const { camera } = this.stage;
    if (camera.fov === fov) return;
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }

  private now(): View {
    const { position, quaternion, fov } = this.stage.camera;
    return { position: position.clone(), quaternion: quaternion.clone(), fov };
  }
}

/** Die Balken in ui.css nehmen oben und unten je 11 % des Bilds. Der gewünschte Ausschnitt soll dazwischen ganz zu sehen sein. */
function betweenBars(fov: number): number {
  return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov) / 2) / 0.78));
}
