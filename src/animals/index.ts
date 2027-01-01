import * as THREE from 'three/webgpu';
import pastures from '../../data/pastures.json' with { type: 'json' };
import type { App, System } from '../core/app.ts';
import { quality } from '../core/quality.ts';
import type { CatPlayer } from '../cat/player.ts';
import { Herd, type Pasture, type Visitor } from './herd.ts';
import { loadSheep, type SheepAsset, type SheepBody } from './sheep-model.ts';

/** Weiter weg (m) ist ein Schaf nur noch wenige Bildpunkte groß. */
const VISIBLE = 220 * quality.detail;
/** Weiter weg läuft auch das Verhalten nicht. */
const AWAKE = 300;
/** Raum um die Körpermitte, der frei sein muss (m) */
const ROOM = 0.42;
/** Ab dieser Bewegung zieht der feste Körper mit (m, rad). */
const MOVED = { way: 0.08, turn: 0.1 };

const at = new THREE.Vector3();
const place = new THREE.Matrix4();

function inside(polygon: readonly (readonly number[])[], x: number, z: number): boolean {
  let within = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [[ax, az], [bx, bz]] = [polygon[i] as [number, number], polygon[j] as [number, number]];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) within = !within;
  }
  return within;
}

/** Ein Schaf als fester Körper für die Katze: Rumpf und Beine in einem Block */
function solidShape(): THREE.BufferGeometry {
  return new THREE.CapsuleGeometry(0.19, 0.55, 3, 8).rotateX(Math.PI / 2).translate(0, 0.55, -0.12);
}

interface Member {
  id: string;
  body: SheepBody;
  /** Lage des festen Körpers, null solange keiner angemeldet ist */
  solid: { x: number; z: number; yaw: number } | null;
}

/** Schafe auf den Weiden des Dorfs */
export class AnimalSystem implements System {
  readonly herds: readonly Herd[];
  private readonly app: App;
  private readonly player: CatPlayer | null;
  private readonly asset: SheepAsset;
  private readonly group = new THREE.Group();
  private readonly shape = solidShape();
  private readonly members: Member[][];

  private constructor(app: App, player: CatPlayer | null, asset: SheepAsset, random: () => number) {
    this.app = app;
    this.player = player;
    this.asset = asset;
    this.group.name = 'Schafe';
    this.herds = pastures.map(({ sheep, border }) => new Herd(sheep, this.pasture(border, random)));
    this.members = this.herds.map((herd, h) => herd.sheep.map((sheep, i) => {
      const body = asset.body(sheep, random);
      body.object.visible = false;
      this.group.add(body.object);
      return { id: `schaf-${h}-${i}`, body, solid: null };
    }));
    app.scene.add(this.group);
  }

  static async create(app: App, player: CatPlayer | null, random = Math.random): Promise<AnimalSystem> {
    return new AnimalSystem(app, player, await loadSheep(), random);
  }

  update(dt: number): void {
    const { ground, camera, colliders } = this.app;
    const cat = this.cat();
    this.herds.forEach((herd, h) => {
      const first = herd.sheep[0]!;
      const awake = Math.hypot(first.x - camera.position.x, first.z - camera.position.z) < AWAKE;
      if (awake && dt > 0) herd.update(dt, cat);
      herd.sheep.forEach((sheep, i) => {
        const member = this.members[h]![i]!;
        const { body } = member;
        const y = ground.heightAt(sheep.x, sheep.z);
        const far = Math.hypot(sheep.x - camera.position.x, y - camera.position.y, sheep.z - camera.position.z);
        body.object.visible = far < VISIBLE;
        if (body.object.visible) {
          const [sin, cos] = [Math.sin(sheep.yaw) * 0.4, Math.cos(sheep.yaw) * 0.4];
          const slope = Math.atan2(ground.heightAt(sheep.x + sin, sheep.z + cos) - ground.heightAt(sheep.x - sin, sheep.z - cos), 0.8);
          let look: number | null = null;
          if (sheep.watching && cat) {
            const angle = Math.atan2(cat.x - sheep.x, cat.z - sheep.z) - sheep.yaw;
            look = Math.atan2(Math.sin(angle), Math.cos(angle));
            // Hinter sich sieht es nichts.
            if (Math.abs(look) > 2.4) look = null;
          }
          body.update(dt, sheep, y, -slope, far, look);
        }
        const { solid } = member;
        if (!awake) {
          if (solid) colliders.remove(member.id);
          member.solid = null;
        } else if (!solid || Math.hypot(solid.x - sheep.x, solid.z - sheep.z) > MOVED.way || Math.abs(solid.yaw - sheep.yaw) > MOVED.turn) {
          if (solid) colliders.remove(member.id);
          place.makeRotationY(sheep.yaw).setPosition(sheep.x, y, sheep.z);
          colliders.add(member.id, this.shape, { matrix: place, blocksCamera: false, footing: 'grass', roams: true });
          member.solid = { x: sheep.x, z: sheep.z, yaw: sheep.yaw };
        }
      });
    });
  }

  dispose(): void {
    for (const { id, solid } of this.members.flat()) if (solid) this.app.colliders.remove(id);
    this.app.scene.remove(this.group);
    this.shape.dispose();
    this.asset.dispose();
  }

  private cat(): Visitor | null {
    if (!this.player) return null;
    const { position: { x, z }, speed } = this.player.motion;
    return { x, z, speed };
  }

  private pasture(border: number[][], random: () => number): Pasture {
    const { app } = this;
    return {
      random,
      free(x, z) {
        if (!inside(border, x, z)) return false;
        // Die Schafe selbst halten die Kamera nicht auf und fallen hier heraus.
        return !app.colliders.overlaps(at.set(x, app.ground.heightAt(x, z) + 0.6, z), ROOM, 'camera');
      },
    };
  }
}
