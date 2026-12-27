import * as THREE from 'three/webgpu';
import type { CatPlayer } from '../cat/player.ts';
import type { App, System } from '../core/app.ts';
import type { HuntSystem } from '../hunt/index.ts';
import { spotsOf } from '../world/spots.ts';
import { loadBirds, type BirdAsset, type BirdBody, type Look } from './bird-model.ts';
import { BLACKBIRD, Flock, pointOn, SPARROW, type BirdEvent, type Point, type Site, type Watched } from './flock.ts';

/** Weiter weg ist ein Vogel kleiner als ein paar Bildpunkte. */
const VISIBLE = 55;
/** Auf steilerem Boden suchen sie nichts. */
const STEEP = 0.3;
/** So viel Platz braucht ein Vogel am Boden und im Flug (m) */
const ROOM = 0.13;
/** Ein Sitzplatz liegt so hoch über dem Boden (m), dass keine Katze hinaufspringt. */
const PERCH = [1.9, 13] as const;
/** Etwa so hoch über dem Boden liegt der Blick zwischen Katze und Kamera (m). */
const EYE = 0.45;
/** Steiler hält sich kein Vogel (Kosinus). */
const GRIP = 0.62;
/** So weit um die gewünschte Stelle wird ein Dach oder Baum gesucht (m) */
const AROUND = 6;
/** Auffliegende Vögel warnen Mäuse in diesem Umkreis (m). */
const WARNS = { spatz: 5, spaetzin: 5, amsel: 12 };
/** So weit schaut die Katze Vögeln nach (m). */
const WATCH = 9;
const LOOKS: { small: Look[]; large: Look[] } = { small: ['spatz', 'spaetzin', 'spatz', 'spaetzin', 'spatz'], large: ['amsel'] };

const at = new THREE.Vector3();

/** Futterstellen, Sitzplätze und freie Flugwege in der Welt */
export function siteOf(app: Pick<App, 'ground' | 'colliders'> & Partial<Pick<App, 'world'>>, random = Math.random): Site {
  const { ground, colliders } = app;
  const { kind, dry, flat, clear, crowns, overgrown } = spotsOf(app);
  return {
    random,
    feeding(x, z, lawn) {
      const found = kind(x, z);
      if (!found || (lawn && found !== 'lawn') || !dry(x, z) || !flat(x, z, STEEP) || !clear(x, z, ROOM)) return null;
      const y = ground.heightAt(x, z);
      return Math.max(y, colliders.surfacesBelow(x, z, y + 0.08, y)[0]?.y ?? y);
    },
    perch(x, z, inTree) {
      if (inTree) {
        const trees = crowns(x, z, AROUND);
        const tree = trees[Math.floor(random() * trees.length)];
        if (tree) {
          const angle = random() * Math.PI * 2;
          const [u, v] = [tree.x + Math.sin(angle) * tree.r * 0.3, tree.z + Math.cos(angle) * tree.r * 0.3];
          return { x: u, y: ground.heightAt(u, v) + tree.h * 0.62, z: v, hidden: true };
        }
      }
      for (let i = 0; i < 9; i++) {
        const [u, v] = [x + (random() - 0.5) * AROUND * (i ? 2 : 0), z + (random() - 0.5) * AROUND * (i ? 2 : 0)];
        const y = ground.heightAt(u, v);
        const [top] = colliders.surfacesBelow(u, v, y + PERCH[1], y + PERCH[0]);
        if (top && top.normal.y > GRIP) return { x: u, y: top.y, z: v, hidden: false };
      }
      return null;
    },
    sees(a, b) {
      const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.4);
      for (let i = 1; i < steps; i++) {
        const [x, z] = [a.x + ((b.x - a.x) * i) / steps, a.z + ((b.z - a.z) * i) / steps];
        if (overgrown(x, z) || colliders.overlaps(at.set(x, ground.heightAt(x, z) + EYE, z), 0.2)) return false;
      }
      return true;
    },
    clear(path) {
      const { from, to } = path;
      const steps = Math.ceil((Math.hypot(to.x - from.x, to.z - from.z) + Math.abs(to.y - from.y)) / (ROOM * 1.8));
      for (let i = 1; i < steps; i++) {
        pointOn(path, i / steps, at);
        // Abflug und Landung streifen den Grund, auf dem er sitzt.
        if (at.distanceTo(from as THREE.Vector3) < 0.4 || at.distanceTo(to as THREE.Vector3) < 0.6) continue;
        if (at.y < ground.heightAt(at.x, at.z) + ROOM || colliders.overlaps(at, ROOM)) return false;
      }
      return true;
    },
  };
}

/** Sperlinge und eine Amsel rund um die Katze: verbindet Flock mit Katze, Mäusen, Modellen und Ton. */
export class BirdSystem implements System {
  readonly flocks: readonly Flock[];
  /** Ton hört hier zu. */
  readonly listeners = new Set<(event: BirdEvent, look: Look, at: Point) => void>();
  /** Schlafen die Vögel gerade? */
  asleep: () => boolean = () => false;
  private readonly app: App;
  private readonly player: CatPlayer;
  private readonly hunt: HuntSystem | null;
  private readonly asset: BirdAsset;
  private readonly group = new THREE.Group();
  private readonly bodies: BirdBody[][];
  private readonly look = new THREE.Vector3();

  private constructor(app: App, player: CatPlayer, hunt: HuntSystem | null, asset: BirdAsset, site: Site) {
    this.app = app;
    this.player = player;
    this.hunt = hunt;
    this.asset = asset;
    this.group.name = 'Vögel';
    this.flocks = [new Flock(SPARROW, site), new Flock(BLACKBIRD, site)];
    const looks = [LOOKS.small, LOOKS.large];
    this.bodies = looks.map((list) => list.map((look) => asset.body(look)));
    this.group.add(...this.bodies.flat().map((b) => b.object));
    app.scene.add(this.group);
    this.flocks.forEach((flock, i) => {
      flock.tell = (event, bird) => {
        const look = looks[i]![flock.birds.indexOf(bird)]!;
        if (event === 'flush') hunt?.hunt.warn(bird, WARNS[look]);
        for (const listen of this.listeners) listen(event, look, bird);
      };
    });
    if (hunt) hunt.pastime = () => this.watched();
  }

  static async create(app: App, player: CatPlayer, hunt: HuntSystem | null, site = siteOf(app)): Promise<BirdSystem> {
    return new BirdSystem(app, player, hunt, await loadBirds(), site);
  }

  update(dt: number): void {
    if (dt <= 0 || this.player.away) return;
    const cat = this.cat();
    const { position } = this.app.camera;
    const asleep = this.asleep();
    this.flocks.forEach((flock, i) => {
      flock.asleep = asleep;
      flock.update(dt, cat);
      flock.birds.forEach((bird, j) => {
        const body = this.bodies[i]![j]!;
        const far = Math.hypot(bird.x - position.x, bird.y - position.y, bird.z - position.z);
        body.object.visible = bird.state !== 'gone' && !bird.hidden && far < VISIBLE;
        if (body.object.visible) body.update(dt, bird, far);
      });
    });
  }

  dispose(): void {
    if (this.hunt) this.hunt.pastime = () => null;
    this.app.scene.remove(this.group);
    this.asset.dispose();
  }

  private cat(): Watched {
    const { position: { x, y, z }, speed, low, mode } = this.player.motion;
    return { x, y, z, speed, low: low || this.player.rester?.pose != null, leaping: mode === 'leap' || mode === 'air', bang: this.hunt?.cat().bang ?? 0 };
  }

  /** Vogel, dem die Katze nachschaut */
  private watched(): THREE.Vector3 | null {
    const { position } = this.player.motion;
    let within = WATCH;
    let found = false;
    for (const bird of this.flocks.flatMap((flock) => flock.birds)) {
      const far = position.distanceTo(at.set(bird.x, bird.y, bird.z));
      if (bird.state === 'gone' || bird.hidden || far >= within) continue;
      within = far;
      this.look.copy(at).setY(bird.y + 0.05);
      found = true;
    }
    return found ? this.look : null;
  }
}
