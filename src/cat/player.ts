import * as THREE from 'three/webgpu';
import type { Mouthing } from '../audio/calls.ts';
import type { App, System } from '../core/app.ts';
import { FollowCamera, march, NEAREST, VIEW_FOV, type CameraSubject } from './camera.ts';
import { EyeCamera, type EyeSubject } from './eye.ts';
import type { Controls, Input } from './input.ts';
import { updateRipples } from '../water/ripples.ts';
import { AimMark } from './aim-mark.ts';
import { CatMotion, type Guide, type Intent, type Spring } from './motion.ts';
import { updateOcclusion } from './occlusion.ts';
import type { Vitals } from './vitals.ts';
import type { CatModel, CatPose, Claws, Haul, Paw, Repose, Rub } from './cat-model.ts';

/** Fester Rechenschritt; gezeichnet wird dazwischen interpoliert. */
const TICK = 1 / 120;
/** Näher heran verdeckt die Katze das ganze Bild. */
const HIDE_DISTANCE = 0.3;
/** So schnell gleicht das Modell Stufen und Neigungen aus. */
const EASE = { step: 16, tilt: 10 };

/** Sekunden in der Hocke vor dem Absprung. Länger wirkt der Sprung träge. */
const GATHER = 0.11;

/**
 * Großer Satz: Wer die Sprungtaste länger als `tap` hält, holt aus. In `charge` Sekunden wächst die Kraft, Ziele werden alle `seek` Sekunden gesucht.
 * Schneller als `speed` springt die Katze sofort wie gewohnt. Müde reicht die Kraft nur für `weak`.
 */
const SPRING = { tap: 0.2, charge: 0.45, seek: 0.06, speed: 3, weak: 0.2, grip: 0.036 };

/** Blick aus den Augen der Katze: Dauer des Wechsels (s) und ab welchem Anteil statt der Katze nur ihre Beine zu sehen sind */
const SWITCH = { time: 0.32, inside: 0.72 };
/** Am Mausrad: So weit über den kleinsten Abstand hinaus, und so weit zurück, um wieder hinter die Katze zu kommen */
const WHEEL = { enter: 0.45, leave: 0.2, fade: 0.6 };
/** So weit vor dem Auge wird nach Wänden gesucht, damit keine Pfote darin steckt */
const PAWS_AHEAD = 0.45;

const NO_INPUT: Controls = { right: 0, forward: 0, run: false, sneak: false, jump: false, hold: false, meow: false, rest: false, turn: 0, tilt: 0, zoom: 0 };

/** Die Kamera schaut nach -z, das Modell nach +z. */
const HALF_TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
/** Beute im Maul, vom Auge aus: links, oben, vorn */
const CARRIED = new THREE.Vector3(0, -0.085, 0.15);
const ONE = new THREE.Vector3(1, 1, 1);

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

  /** Mit den Augen der Katze sehen statt von hinten */
  firstPerson = false;
  /** Der Spieler hat sich mit dem Mausrad hinein- oder herausgezoomt. */
  onPerspective: ((firstPerson: boolean) => void) | null = null;

  /** Blickrichtung der Kamera */
  get viewYaw(): number {
    if (this.inside > 0) return this.eye!.yaw;
    return this.view?.yaw ?? this.motion.yaw;
  }

  private readonly app: App;
  private readonly options: PlayerOptions;
  private readonly model: CatModel;
  /** Wird bei jedem Miauen aufgerufen und sagt, wie sich das Maul dazu bewegt. null: Sie ist noch beim vorigen Laut. */
  onMeow: (() => Mouthing | null | undefined) | null = null;
  /** So viele große Sätze hat sie bisher gemacht. */
  springs = 0;
  /** So oft hat sie bisher miaut. */
  meows = 0;
  private readonly view: FollowCamera | null = null;
  private readonly eye: EyeCamera | null = null;
  /** 0 hinter der Katze, 1 in ihren Augen */
  private inside = 0;
  private wheel = 0;

  private posing = false;
  private rest = 0;
  private jump = false;
  private meow = false;
  private mouthing: Mouthing | undefined;
  private gather = 0;
  /** Sekunden seit dem Druck auf die Sprungtaste, solange sie unten ist und daraus ein großer Satz werden kann */
  private held: number | null = null;
  private letGo = false;
  private sought = 0;
  private spring: Spring | null = null;
  /** 0 bis 1, für Haltung und Kamera */
  private coil = 0;
  private readonly mark: AimMark | null = null;
  private readonly haul: Haul = { left: new THREE.Vector3(), right: new THREE.Vector3(), grasp: 0, pull: 0 };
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
      this.eye = new EyeCamera(app.camera, app);
      this.mark = new AimMark();
      app.scene.add(this.mark.object);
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
    this.rest = this.gather = this.coil = 0;
    this.dropAim();
    this.jump = false;
    this.shown.copy(this.motion.position);
    this.shownYaw = this.motion.yaw;
    this.model.object.position.copy(this.shown);
    this.model.object.rotation.y = this.shownYaw;
    this.view?.snap(this.subject());
    if (this.inside > 0) this.eye!.enter(this.eyeSubject(), this.shownYaw);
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
    // Im Menü ist die Taste los, ohne dass der Spieler springen wollte.
    if (controls.sneak || this.options.input?.blocked) this.dropAim();
    this.letGo = !controls.hold;
    this.seek(dt, controls);
    this.move(dt, () => this.windUp(this.intent(controls)));
    this.show(dt, this.rest / TICK);
    this.film(dt, controls);
    this.look(dt);
    this.mark?.update(dt, this.aiming ? this.spring : null, this.app.camera, this.motion.size);
  }

  /** Duckt sich und zielt. */
  get aiming(): boolean {
    return this.held !== null && this.held > SPRING.tap;
  }

  private get target(): THREE.Vector3 | null {
    return this.aiming && this.spring ? this.spring.landing : null;
  }

  private dropAim(): void {
    this.held = this.spring = null;
  }

  /** Solange die Sprungtaste unten ist, sucht die Katze dort, wohin der Spieler schaut oder drückt. */
  private seek(dt: number, { right, forward }: Controls): void {
    const { motion, vitals } = this;
    if (this.held === null) return;
    this.held += dt;
    if (motion.mode !== 'ground' || motion.swimming || this.guiding) return this.dropAim();
    if (!this.aiming || (this.sought -= dt) > 0) return;
    this.sought = SPRING.seek;
    const { camera } = this.app;
    const yaw = this.viewYaw;
    const heading = Math.hypot(right, forward) > 0.3 ? yaw + Math.atan2(-right, forward) : yaw;
    const power = Math.min(1, (this.held - SPRING.tap) / SPRING.charge);
    // Ohne die Hilfe, die den Blick zum Ziel hebt: Sonst wanderte das Ziel mit ihr nach oben.
    const lift = (this.inside > 0 ? this.eye : this.view)?.lift.value ?? 0;
    const rise = Math.asin(THREE.MathUtils.clamp(camera.getWorldDirection(new THREE.Vector3()).y, -1, 1)) - lift;
    this.spring = motion.aim({ heading, eye: camera.position, rise, power: vitals?.canRun === false ? Math.min(SPRING.weak, power) : power });
  }

  /** Stellt die Kamera hinter die Katze oder in ihre Augen. */
  private film(dt: number, controls: Controls): void {
    const { view, eye } = this;
    if (!view || !eye) return;
    this.zoomThrough(dt, controls.zoom, view);
    const wanted = this.firstPerson && !this.posing;
    if (wanted && this.inside === 0) eye.enter(this.eyeSubject(), view.yaw);
    this.inside = THREE.MathUtils.clamp(this.inside + (wanted ? dt : -dt) / SWITCH.time, 0, 1);
    if (this.inside === 0) return view.update(dt, this.subject(), controls);

    const { camera } = this.app;
    // Wer zurückkommt, steht hinter der Katze und schaut in dieselbe Richtung.
    if (!this.posing) view.yaw = eye.yaw;
    if (this.inside === 1) return eye.update(dt, this.eyeSubject(), controls);
    view.update(dt, this.subject(), this.posing ? controls : NO_INPUT);
    const from = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), fov: camera.fov };
    eye.update(dt, this.eyeSubject(), this.posing ? NO_INPUT : controls);
    const share = THREE.MathUtils.smootherstep(this.inside, 0, 1);
    camera.position.lerpVectors(from.position, camera.position, share);
    camera.quaternion.slerpQuaternions(from.quaternion, camera.quaternion, share);
    camera.fov = THREE.MathUtils.lerp(from.fov, camera.fov, share);
    camera.updateProjectionMatrix();
  }

  /** Wer ganz heranzoomt und weiterdreht, landet in den Augen der Katze, und zurück ebenso. */
  private zoomThrough(dt: number, zoom: number, view: FollowCamera): void {
    const inward = this.firstPerson ? zoom : -zoom;
    if (this.posing || inward < 0 || (!this.firstPerson && view.distance > NEAREST * 1.001)) this.wheel = 0;
    else this.wheel = Math.max(0, this.wheel + inward - WHEEL.fade * dt);
    if (this.wheel < (this.firstPerson ? WHEEL.leave : WHEEL.enter)) return;
    this.wheel = 0;
    this.firstPerson = !this.firstPerson;
    this.onPerspective?.(this.firstPerson);
  }

  /** Blick, mit dem die Kamera hinter der Katze steht. Lässt die Kamera, wo sie ist. */
  homeView(): View {
    const { camera } = this.app;
    const now: View = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), fov: camera.fov };
    // Eine Sekunde auf einmal: Die Kamera steht dann schon ruhig, auch wenn die Katze gerade gelandet ist.
    if (this.inside > 0) this.eye!.update(0, this.eyeSubject(), NO_INPUT);
    else this.view?.update(1, this.subject(), NO_INPUT);
    const home: View = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), fov: this.inside > 0 ? camera.fov : VIEW_FOV };
    camera.position.copy(now.position);
    camera.quaternion.copy(now.quaternion);
    camera.fov = now.fov;
    camera.updateProjectionMatrix();
    return home;
  }

  /** Jemand anderes führt die Kamera: Die Katze landet noch, dann bleibt sie, wo sie ist. */
  private wait(dt: number, controls: Controls, cameraman: Cameraman): void {
    this.meow = this.jump = false;
    this.dropAim();
    this.mark?.update(dt, null, this.app.camera, 1);
    if (!cameraman.away) {
      this.move(dt, () => (this.gather > 0 ? this.windUp(STAY) : STAY));
      this.show(dt, this.rest / TICK);
    }
    cameraman.update(dt, controls);
    this.look(dt);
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

  private look(dt: number): void {
    const { camera } = this.app;
    updateOcclusion(camera.position, this.core);
    const own = this.seesOwnPaws;
    this.model.object.visible = own || camera.position.distanceTo(this.core) > HIDE_DISTANCE * this.motion.size;
    this.model.lookOut?.(dt, camera.position, own ? { yaw: this.eye!.yaw, tilt: this.eye!.shownTilt, fov: camera.fov * THREE.MathUtils.DEG2RAD, floor: this.shown.y, core: this.core, wall: this.motion.surfaceNormal, free: this.freeAhead() } : null);
  }

  private get seesOwnPaws(): boolean {
    return this.inside > SWITCH.inside && !this.cameraman;
  }

  /** Platz vor dem Auge, knapp über dem Boden */
  private freeAhead(): number {
    const { yaw } = this.eye!;
    const size = this.motion.size;
    const from = this.core.clone();
    from.y = Math.min(from.y, this.shown.y + 0.15 * size);
    const ahead = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const eyeAhead = (this.app.camera.position.x - from.x) * ahead.x + (this.app.camera.position.z - from.z) * ahead.z;
    return march(this.app, from, ahead, PAWS_AHEAD * size + eyeAhead, () => 0.03, 0.04) - eyeAhead;
  }

  /** Lage der Zähne, false bei Platzhaltern ohne Maul */
  mouth(target: THREE.Matrix4): boolean {
    if (this.seesOwnPaws && this.model.mouth) {
      // Was sie im Maul trägt, hängt am unteren Bildrand.
      const { position, quaternion } = this.app.camera;
      const turn = quaternion.clone().multiply(HALF_TURN);
      target.compose(CARRIED.clone().multiplyScalar(this.motion.size).applyQuaternion(turn).add(position), turn, ONE);
      return true;
    }
    return this.model.mouth?.(target) !== undefined;
  }

  dispose(): void {
    this.options.input?.dispose();
    this.mark?.dispose();
    this.app.scene.remove(this.model.object);
    this.model.dispose();
  }

  private remember(): void {
    this.previous.copy(this.motion.position);
    this.previousYaw = this.motion.yaw;
  }

  /** Am Boden geht die Katze vor dem Sprung kurz in die Hocke. Bleibt die Taste unten, holt sie zum großen Satz aus. */
  private windUp(intent: Intent): Intent {
    if (this.held !== null) return this.crouchFor(intent);
    if (this.gather > 0) {
      this.gather = Math.max(0, this.gather - TICK);
      if (this.gather > 0) return { ...intent, jump: false };
      return this.takeOff(intent);
    }
    if (!intent.jump || this.motion.mode !== 'ground') return intent;
    this.gather = GATHER;
    const heading = this.headingOf(intent);
    // Auf eine Maus und aus dem Rennen geht es sofort los.
    const fast = this.motion.speed > SPRING.speed || this.motion.swimming || !this.options.input;
    if (!fast && !this.hunter?.prey(heading)) this.held = this.sought = 0;
    return { ...intent, jump: false };
  }

  private crouchFor(intent: Intent): Intent {
    this.gather = Math.max(0, this.gather - TICK);
    const ready = this.letGo && this.gather === 0;
    if (!this.aiming) {
      if (!ready) return { ...intent, jump: false };
      this.dropAim();
      return this.takeOff(intent);
    }
    const { spring, motion } = this;
    const to = spring && { x: spring.landing.x - motion.position.x, z: spring.landing.z - motion.position.z };
    const face = to && Math.hypot(to.x, to.z) > 0.05 ? Math.atan2(to.x, to.z) : this.viewYaw;
    if (!this.letGo) return { ...STAY, face };
    this.dropAim();
    if (!spring) return this.takeOff(intent);
    this.vitals?.leap(spring.effort);
    this.springs++;
    return { ...STAY, jump: true, spring };
  }

  private takeOff(intent: Intent): Intent {
    return { ...intent, jump: true, prey: this.hunter?.prey(this.headingOf(intent)) };
  }

  private headingOf({ x, z }: Intent): number {
    return Math.hypot(x, z) > 0.1 ? Math.atan2(x, z) : this.motion.yaw;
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
    const yaw = this.viewYaw;
    const { right, forward, run, sneak } = controls;
    return {
      x: Math.sin(yaw) * forward - Math.cos(yaw) * right,
      z: Math.cos(yaw) * forward + Math.sin(yaw) * right,
      run: run && (this.vitals?.canRun ?? true),
      sneak,
      jump: this.jump,
      ...(this.inside > 0 && { face: yaw }),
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

    this.coil = THREE.MathUtils.damp(this.coil, this.aiming ? 1 : 0, this.aiming ? 9 : 22, dt);
    const pose: CatPose = {
      mode: motion.mode,
      speed: motion.speed,
      verticalSpeed: motion.verticalSpeed,
      yawRate: motion.yawRate,
      low: motion.low,
      swim: motion.swimming,
      gather: this.gather > 0 || this.held !== null,
      coil: this.coil,
      hang: this.hauling(),
      pitch: this.pitch,
      roll: this.roll,
      meow: this.meow,
      mouthing: this.mouthing,
      gaze: this.posing ? this.app.camera.position : this.rester?.pose === 'sleep' ? null : (this.target ?? this.hunter?.gaze ?? this.prankster?.gaze ?? this.marker?.gaze),
      stalk: this.hunter?.stalk,
      carry: (this.hunter?.carrying && !this.hunter.eating) || this.prankster?.carrying,
      dip: Math.max(this.hunter?.dip ?? 0, this.prankster?.dip ?? 0),
      paw: this.prankster?.paw,
      rub: this.marker?.rub,
      claws: this.marker?.claws,
      rest: this.rester?.pose,
      still: this.posing || this.inside > 0,
      viewDistance: this.app.camera.position.distanceTo(this.core),
    };
    this.model.update(dt, pose);
    updateRipples(dt, this.shown, this.shownYaw, motion.speed, motion.swimming);
    motion.center(this.core);
  }

  /** Griff der Vorderpfoten, schulterbreit auf der Kante */
  private hauling(): Haul | null {
    const hold = this.motion.hold;
    if (!hold) return null;
    const { haul } = this;
    const { edge, outward } = hold.ledge;
    const size = this.motion.size;
    for (const [at, side] of [[haul.left, 1], [haul.right, -1]] as const) {
      // Die Katze schaut zur Wand, links ist für sie (-outward.z, outward.x).
      at.copy(edge).addScaledVector(outward, -0.02 * size);
      at.x -= outward.z * side * SPRING.grip * size;
      at.z += outward.x * side * SPRING.grip * size;
    }
    haul.grasp = hold.grasp;
    haul.pull = hold.pull;
    return haul;
  }

  private eyeSubject(): EyeSubject {
    const { motion, guiding } = this;
    const yaw = this.eye!.yaw;
    return {
      position: this.shown, core: motion.center(this.core), yaw: this.shownYaw, yawRate: motion.mode === 'ground' ? motion.yawRate : 0, mode: motion.mode, speed: motion.speed, verticalSpeed: motion.verticalSpeed,
      aside: motion.mode === 'ground' ? motion.speed * Math.sin(motion.heading - yaw) : 0, impact: motion.impact, wall: motion.surfaceNormal, low: motion.low, swimming: motion.swimming, gather: this.gather > 0 || this.held !== null, haul: motion.hold,
      stalk: this.hunter?.stalk ?? 0, rearing: !!this.marker?.claws, rest: this.rester?.pose ?? null, size: motion.size,
      led: !!guiding || this.pilot !== null, gaze: guiding?.gaze ?? null, target: this.target,
    };
  }

  private subject(): CameraSubject {
    return { position: this.shown, core: this.motion.center(this.core), yaw: this.shownYaw, speed: this.motion.speed, stalk: this.hunter?.stalk ?? 0, resting: !!this.rester?.pose, aim: this.coil, target: this.target, size: this.motion.size };
  }
}
