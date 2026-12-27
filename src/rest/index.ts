import type * as THREE from 'three/webgpu';
import type { Repose } from '../cat/cat-model.ts';
import type { CatPlayer, Rester } from '../cat/player.ts';
import type { App, System } from '../core/app.ts';
import type { Footing } from '../world/terrain.ts';
import { spotsOf } from '../world/spots.ts';
import { cosyAt, type Site } from './cosy.ts';
import { Places, placeStore, type Cosy, type Place } from './places.ts';

/** Sekunden */
const TIME = {
  /** Treten auf weichem Boden, bevor sie sich hinlegt */
  knead: 3.4,
  /** So lange liegt sie, bis ihr der Platz gefällt. */
  settle: 4,
  /** danach fallen ihr die Augen zu */
  sleep: 20,
  /** So lange steht sie still, bis der Hinweis kommt. */
  notice: 2.5,
};
/** Schneller unterwegs legt sie sich nicht hin (m/s). */
const CALM = 1.4;
/** Nur auf fast ebenem Grund: Höhe der Flächennormalen */
const LEVEL = 0.93;
const SOFT: readonly (Footing | undefined)[] = ['grass', 'soil'];

/** Hinlegen und Lieblingsplätze: verbindet Taste, Bewegung und gespeicherten Stand. */
export class RestSystem implements System, Rester {
  readonly places: Places;
  /** Ton und Oberfläche hören hier zu: Ein neuer Lieblingsplatz ist gefunden. */
  readonly listeners = new Set<(place: Place, count: number) => void>();
  /** Hier ließe es sich gut liegen. Nur solange die Katze still steht. */
  offer: Cosy | null = null;
  pose: Repose | null = null;
  /** Liegt an einem Platz, der ihr gefällt, und schnurrt. */
  content = false;
  /** Hält anderes die Katze gerade ab, etwa eine Maus? */
  busy: () => boolean = () => false;
  private readonly player: CatPlayer;
  private readonly site: Site;
  private time = 0;
  private still = 0;

  constructor(app: App, player: CatPlayer, sun: THREE.Vector3 | null, places = new Places(placeStore.load())) {
    const { crowns } = spotsOf(app);
    this.site = { ground: app.ground, colliders: app.colliders, crowns, sun };
    this.player = player;
    this.places = places;
    player.rester = this;
  }

  act(): boolean {
    if (this.pose) {
      this.stop();
      return true;
    }
    const { motion } = this.player;
    if (motion.mode !== 'ground' || motion.swimming || motion.low || motion.speed > CALM || motion.surfaceNormal.y < LEVEL || this.busy()) return false;
    this.pose = this.soft() ? 'knead' : 'lie';
    this.time = 0;
    this.offer = null;
    return true;
  }

  /** Warum sie hier gern läge */
  cosy(point: { x: number; y: number; z: number }): Cosy | null {
    return cosyAt(this.site, point);
  }

  stop(): void {
    this.pose = null;
    this.content = false;
    this.still = 0;
  }

  update(dt: number): void {
    if (dt <= 0 || this.player.away) return;
    const { motion } = this.player;
    if (!this.pose) {
      this.notice(dt);
      return;
    }
    if (motion.mode !== 'ground' || motion.swimming) return this.stop();
    this.time += dt;
    if (this.pose === 'knead') {
      if (this.time < TIME.knead) return;
      this.pose = 'lie';
      this.time = 0;
    }
    if (!this.content && this.time >= TIME.settle && this.time - dt < TIME.settle) this.settle();
    if (this.time >= TIME.sleep) this.pose = 'sleep';
  }

  dispose(): void {
    if (this.player.rester === this) this.player.rester = null;
  }

  private settle(): void {
    const { x, y, z } = this.player.motion.position;
    const cosy = this.cosy({ x, y, z });
    this.content = cosy !== null || this.places.near(x, z) !== null;
    if (!cosy) return;
    const place: Place = { cosy, x, y, z };
    if (!this.places.add(place)) return;
    placeStore.save(this.places.list);
    for (const listen of this.listeners) listen(place, this.places.list.length);
  }

  private notice(dt: number): void {
    const { mode, speed, low, swimming, position: { x, y, z } } = this.player.motion;
    const calm = mode === 'ground' && speed < 0.05 && !low && !swimming && !this.busy();
    const before = this.still;
    this.still = calm ? this.still + dt : 0;
    if (!calm) this.offer = null;
    // Einmal je Pause: Die Suche nach der Sonne lohnt nicht in jedem Bild.
    else if (before < TIME.notice && this.still >= TIME.notice) this.offer = this.places.near(x, z) ? null : this.cosy({ x, y, z });
  }

  private soft(): boolean {
    const { x, y, z } = this.player.motion.position;
    const { ground, colliders } = this.site;
    const [solid] = colliders.surfacesBelow(x, z, y + 0.1, y - 0.1);
    return SOFT.includes(solid && solid.y >= ground.heightAt(x, z) ? solid.footing : ground.footingAt?.(x, z) ?? 'grass');
  }
}
