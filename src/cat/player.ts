import * as THREE from 'three/webgpu';
import type { Mouthing } from '../audio/calls.ts';
import type { App, System } from '../core/app.ts';
import { FollowCamera, VIEW_FOV, type CameraSubject } from './camera.ts';
import type { Controls, Input } from './input.ts';
import { updateRipples } from '../water/ripples.ts';
import { CatMotion, type Guide, type Intent } from './motion.ts';
import { updateOcclusion } from './occlusion.ts';
import type { Vitals } from './vitals.ts';
import type { CatModel, CatPose, Claws, Paw, Repose, Rub } from './cat-model.ts';

/** Fester Rechenschritt; gezeichnet wird dazwischen interpoliert. */
const TICK = 1 / 120;
/** Näher heran verdeckt die Katze das ganze Bild. */
const HIDE_DISTANCE = 0.3;
/** So schnell gleicht das Modell Stufen und Neigungen aus. */
const EASE = { step: 16, tilt: 10 };

/** Sekunden in der Hocke vor dem Absprung. Länger wirkt der Sprung träge. */
const GATHER = 0.11;

const NO_INPUT: Controls = { right: 0, forward: 0, run: false, sneak: false, jump: false, meow: false, rest: false, turn: 0, tilt: 0, zoom: 0 };

const STAY: Intent = { x: 0, z: 0, run: false, sneak: false, jump: false };

/** Die Jagd, soweit die Katze sie kennt. Siehe src/hunt/. */
export interface Hunter {
  readonly gaze: THREE.Vector3 | null;
  readonly stalk: number;
  readonly carrying: boolean;
  /** Sie frisst, was sie trägt. */
  readonly eating?: boolean;
  readonly dip: number;
  /** Beute für einen Sprung in Richtung `heading`, sonst null */
  prey(heading: number): { x: number; z: number } | null;
  /** Taste zum Fressen, Ablegen und Aufnehmen. false: Es gibt nichts zu tun, die Katze miaut. */
  act(): boolean;
  meowed(): void;
}

/** Das Reviermarkieren, soweit die Katze es kennt. Siehe src/territory/. */
export interface Marker {
  /** Solange gesetzt, geht die Katze von selbst. */
  readonly guide: Guide | null;
  readonly rub: Rub | null;
  readonly claws: Claws | null;
  readonly gaze: THREE.Vector3 | null;
  /** Taste zum Markieren. false: Hier gibt es nichts zu markieren. */
  act(): boolean;
  /** Der Spieler will weiterlaufen. */
  stop(): void;
}

/** Der Unfug, soweit die Katze ihn kennt. Siehe src/mischief/. */
export interface Prankster {
  /** Solange gesetzt, geht die Katze von selbst. */
  readonly guide: Guide | null;
  readonly paw: Paw | null;
  readonly gaze: THREE.Vector3 | null;
  readonly carrying: boolean;
  readonly dip: number;
  /** Taste zum Umwerfen, Klauen und Fressen. false: Hier gibt es nichts anzustellen. */
  act(): boolean;
  /** Der Spieler will weiterlaufen. */
  stop(): void;
}

/** Das Hinlegen, soweit die Katze es kennt. Siehe src/rest/. */
export interface Rester {
  /** Solange gesetzt, bleibt die Katze an ihrem Platz. */
  readonly pose: Repose | null;
  /** Taste zum Hinlegen und Aufstehen */
  act(): boolean;
  /** Der Spieler will weiterlaufen. */
  stop(): void;
}

/** Lage und Bildwinkel der Kamera */
export interface View {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  fov: number;
}

/** Führt die Kamera anstelle der Katze, etwa auf dem Rundflug. Siehe src/flight/. */
export interface Cameraman {
  /** Die Kamera ist so weit weg, dass um die Katze nichts Festes mehr geladen ist. Dann ruht dort alles. */
  readonly away: boolean;
  update(dt: number, controls: Controls): void;
}

export interface Spawn {
  x: number;
  z: number;
  lookAt: { x: number; z: number };
}

export interface PlayerOptions {
  model: CatModel;
  spawn: Spawn;
  /** false: Die Katze steht nur da, Kamera und Eingaben gehören jemand anderem. */
  playable: boolean;
  /** Ohne Eingabe bewegt sich die Katze nur über `pilot`. */
  input?: Input;
}

/** Die Katze im Spiel: verbindet Eingabe, Bewegung, Modell und Kamera. */
export class CatPlayer implements System {
  readonly motion: CatMotion;
  /** Ersetzt die Eingabe, etwa durch den Testparcours */
  pilot: ((dt: number) => Intent) | null = null;
  /** Größe gegenüber der gebauten Katze, für Bewegung und Kamera. Das Modell stellt `Cat.dress` ein. */
  set size(value: number) {
    this.motion.size = value;
  }

  /** Zeigt die Katze groß von vorn, neben dem Katzen-Editor. Sie steht dabei still und schaut in die Kamera. */
  set portrait(on: boolean) {
    this.posing = on;
    if (on) {
      this.rester?.stop();
      this.marker?.stop();
      this.prankster?.stop();
    }
    if (this.view) this.view.portrait = on;
  }

  hunter: Hunter | null = null;
  prankster: Prankster | null = null;
  marker: Marker | null = null;
  rester: Rester | null = null;
  /** Ausdauer und Hunger. Ohne sie rennt die Katze, so lange sie will. */
  vitals: Vitals | null = null;
  /** Solange gesetzt, wartet die Katze. */
  cameraman: Cameraman | null = null;
  /** Die Kamera ist weit weg. Was rund um die Katze lebt, ruht so lange. */
  get away(): boolean {
    return this.cameraman?.away ?? false;
  }

  /** Blickrichtung der Kamera */
  get viewYaw(): number {
    return this.view?.yaw ?? this.motion.yaw;
  }

  private readonly app: App;
  private readonly options: PlayerOptions;
  private readonly model: CatModel;
  /** Wird bei jedem Miauen aufgerufen und sagt, wie sich das Maul dazu bewegt. null: Sie ist noch beim vorigen Laut. */
  onMeow: (() => Mouthing | null | undefined) | null = null;
  /** So oft hat sie bisher miaut. */
  meows = 0;
  private readonly view: FollowCamera | null = null;

  private posing = false;
  private rest = 0;
  private jump = false;
  private meow = false;
  private mouthing: Mouthing | undefined;
  private gather = 0;
  private readonly previous = new THREE.Vector3();
  private previousYaw = 0;
  private readonly shown = new THREE.Vector3();
  private shownYaw = 0;
  private pitch = 0;
  private roll = 0;
  private readonly core = new THREE.Vector3();

  constructor(app: App, options: PlayerOptions) {
    this.app = app;
    this.options = options;
    this.model = options.model;
    this.motion = new CatMotion(app);
    app.scene.add(this.model.object);
    if (options.playable) {
      this.view = new FollowCamera(app.camera, app);
    }
    this.place(options.spawn);
  }

  get spawn(): Spawn {
    return this.options.spawn;
  }

  /** Stellt Katze und Kamera ohne Übergang an eine andere Stelle. */
  place({ x, z, lookAt }: Spawn): void {
    this.motion.place(x, z, Math.atan2(lookAt.x - x, lookAt.z - z));
    this.remember();
    this.rest = this.gather = 0;
    this.jump = false;
    this.shown.copy(this.motion.position);
    this.shownYaw = this.motion.yaw;
    this.model.object.position.copy(this.shown);
    this.model.object.rotation.y = this.shownYaw;
    this.view?.snap(this.subject());
  }

  update(dt: number): void {
    const controls = this.options.input?.read(dt) ?? NO_INPUT;
    if (this.cameraman) return this.wait(dt, controls, this.cameraman);
    const { rester } = this;
    if (controls.rest && !this.guiding) rester?.act();
    else if (rester?.pose && (controls.jump || controls.sneak || Math.hypot(controls.right, controls.forward) > 0.3)) rester.stop();
    // Im Liegen miaut sie nur.
    this.meow = controls.meow && (!!rester?.pose || (!this.hunter?.act() && !this.prankster?.act() && !this.marker?.act()));
    if (this.meow) {
      const mouthing = this.onMeow?.();
      this.meow = mouthing !== null;
      this.mouthing = mouthing ?? undefined;
    }
    if (this.meow) {
      this.meows++;
      this.hunter?.meowed();
    }
    this.jump ||= controls.jump;
    this.move(dt, () => this.windUp(this.intent(controls)));
    this.show(dt, this.rest / TICK);
    this.view?.update(dt, this.subject(), controls);
    this.look();
  }

  /** Blick, mit dem die Kamera hinter der Katze steht. Lässt die Kamera, wo sie ist. */
  homeView(): View {
    const { camera } = this.app;
    const now: View = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), fov: camera.fov };
    // Eine Sekunde auf einmal: Die Kamera steht dann schon ruhig, auch wenn die Katze gerade gelandet ist.
    this.view?.update(1, this.subject(), NO_INPUT);
    const home: View = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), fov: VIEW_FOV };
    camera.position.copy(now.position);
    camera.quaternion.copy(now.quaternion);
    camera.fov = now.fov;
    camera.updateProjectionMatrix();
    return home;
  }

  /** Jemand anderes führt die Kamera: Die Katze landet noch, dann bleibt sie, wo sie ist. */
  private wait(dt: number, controls: Controls, cameraman: Cameraman): void {
    this.meow = this.jump = false;
    if (!cameraman.away) {
      this.move(dt, () => (this.gather > 0 ? this.windUp(STAY) : STAY));
      this.show(dt, this.rest / TICK);
    }
    cameraman.update(dt, controls);
    this.look();
  }

  private move(dt: number, next: () => Intent): void {
    this.rest += dt;
    // Kleine Toleranz, damit 1/60 genau zwei Schritte ergibt.
    while (this.rest >= TICK - 1e-9) {
      this.rest = Math.max(0, this.rest - TICK);
      this.remember();
      this.motion.step(TICK, next());
      this.jump = false;
    }
  }

  private look(): void {
    updateOcclusion(this.app.camera.position, this.core);
    this.model.object.visible = this.app.camera.position.distanceTo(this.core) > HIDE_DISTANCE * this.motion.size;
  }

  /** Lage der Zähne, false bei Platzhaltern ohne Maul */
  mouth(target: THREE.Matrix4): boolean {
    return this.model.mouth?.(target) !== undefined;
  }

  dispose(): void {
    this.options.input?.dispose();
    this.app.scene.remove(this.model.object);
    this.model.dispose();
  }

  private remember(): void {
    this.previous.copy(this.motion.position);
    this.previousYaw = this.motion.yaw;
  }

  /** Am Boden geht die Katze vor dem Sprung kurz in die Hocke. */
  private windUp(intent: Intent): Intent {
    if (this.gather > 0) {
      this.gather = Math.max(0, this.gather - TICK);
      if (this.gather > 0) return { ...intent, jump: false };
      const heading = Math.hypot(intent.x, intent.z) > 0.1 ? Math.atan2(intent.x, intent.z) : this.motion.yaw;
      return { ...intent, jump: true, prey: this.hunter?.prey(heading) };
    }
    if (!intent.jump || this.motion.mode !== 'ground') return intent;
    this.gather = GATHER;
    return { ...intent, jump: false };
  }

  /** Wer die Katze gerade führt */
  private get guiding(): Prankster | Marker | null {
    return this.marker?.guide ? this.marker : this.prankster?.guide ? this.prankster : null;
  }

  private intent(controls: Controls): Intent {
    const { guiding } = this;
    if (this.pilot) return { ...this.pilot(TICK), guide: guiding?.guide };
    if (guiding) {
      if (!this.jump && Math.hypot(controls.right, controls.forward) < 0.3) return { ...STAY, guide: guiding.guide };
      guiding.stop();
    }
    if (this.rester?.pose) return STAY;
    const yaw = this.view?.yaw ?? 0;
    const { right, forward, run, sneak } = controls;
    return {
      x: Math.sin(yaw) * forward - Math.cos(yaw) * right,
      z: Math.cos(yaw) * forward + Math.sin(yaw) * right,
      run: run && (this.vitals?.canRun ?? true),
      sneak,
      jump: this.jump,
    };
  }

  private show(dt: number, alpha: number): void {
    const { motion } = this;
    const { object } = this.model;
    const x = THREE.MathUtils.lerp(this.previous.x, motion.position.x, alpha);
    const y = THREE.MathUtils.lerp(this.previous.y, motion.position.y, alpha);
    const z = THREE.MathUtils.lerp(this.previous.z, motion.position.z, alpha);
    const settle = (rate: number) => 1 - Math.exp(-rate * dt);

    // Nur Stufen am Boden glätten. Sprung und Fall sind schon stetig.
    const smooth = motion.mode === 'ground' && Math.abs(y - this.shown.y) < 0.3;
    this.shown.set(x, smooth ? this.shown.y + (y - this.shown.y) * settle(EASE.step) : y, z);
    const turned = motion.yaw - this.previousYaw;
    this.shownYaw = this.previousYaw + Math.atan2(Math.sin(turned), Math.cos(turned)) * alpha;
    object.position.copy(this.shown);
    object.rotation.y = this.shownYaw;

    const n = motion.surfaceNormal;
    const onGround = motion.mode === 'ground';
    const fx = Math.sin(motion.yaw);
    const fz = Math.cos(motion.yaw);
    const pitch = onGround ? Math.atan(-(n.x * fx + n.z * fz) / n.y) : 0;
    const roll = onGround ? Math.atan(-(n.x * fz - n.z * fx) / n.y) : 0;
    this.pitch += (pitch - this.pitch) * settle(EASE.tilt);
    this.roll += (roll - this.roll) * settle(EASE.tilt);

    const pose: CatPose = {
      mode: motion.mode,
      speed: motion.speed,
      verticalSpeed: motion.verticalSpeed,
      yawRate: motion.yawRate,
      low: motion.low,
      swim: motion.swimming,
      gather: this.gather > 0,
      pitch: this.pitch,
      roll: this.roll,
      meow: this.meow,
      mouthing: this.mouthing,
      gaze: this.posing ? this.app.camera.position : this.rester?.pose === 'sleep' ? null : (this.hunter?.gaze ?? this.prankster?.gaze ?? this.marker?.gaze),
      stalk: this.hunter?.stalk,
      carry: (this.hunter?.carrying && !this.hunter.eating) || this.prankster?.carrying,
      dip: Math.max(this.hunter?.dip ?? 0, this.prankster?.dip ?? 0),
      paw: this.prankster?.paw,
      rub: this.marker?.rub,
      claws: this.marker?.claws,
      rest: this.rester?.pose,
      still: this.posing,
      viewDistance: this.app.camera.position.distanceTo(this.core),
    };
    this.model.update(dt, pose);
    updateRipples(dt, this.shown, this.shownYaw, motion.speed, motion.swimming);
    motion.center(this.core);
  }

  private subject(): CameraSubject {
    return { position: this.shown, core: this.motion.center(this.core), yaw: this.shownYaw, speed: this.motion.speed, stalk: this.hunter?.stalk ?? 0, resting: !!this.rester?.pose, size: this.motion.size };
  }
}
