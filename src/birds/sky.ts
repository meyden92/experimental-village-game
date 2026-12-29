import * as THREE from 'three/webgpu';
import type { App, System } from '../core/app.ts';
import { quality } from '../core/quality.ts';
import { spotsOf } from '../world/spots.ts';
import { Pigeons, Swallows, type Air, type SkyFlock } from './sky-flight.ts';
import { SHAPES, SkyMesh, skyMaterial } from './sky-model.ts';

/** Anzahl je Grafikstufe */
const COUNT = { mac: { swallows: 12, pigeons: 7 }, hoch: { swallows: 16, pigeons: 9 }, max: { swallows: 20, pigeons: 11 } }[quality.name];
/** Bis so hoch über dem Boden (m) zählen Dächer als Hindernis. */
const TALLEST = 60;
/** Platz um eine Baumkrone (m) */
const LEAVES = 1.5;

export function airOf(app: Pick<App, 'ground' | 'colliders'> & Partial<Pick<App, 'world'>>, random = Math.random): Air {
  const { ground, colliders } = app;
  const { crowns } = spotsOf(app);
  const roof = (x: number, z: number, y: number) => colliders.surfacesBelow(x, z, y + TALLEST, y + 0.5)[0]?.y ?? y;
  return {
    random,
    floor(x, z) {
      const y = ground.heightAt(x, z);
      let top = roof(x, z, y);
      for (const tree of crowns(x, z, 9)) if (Math.hypot(tree.x - x, tree.z - z) < tree.r + LEAVES) top = Math.max(top, ground.heightAt(tree.x, tree.z) + tree.h);
      return top;
    },
    open(x, z) {
      const y = ground.heightAt(x, z);
      return crowns(x, z, 10).length === 0 && [[0, 0], [7, 0], [-7, 0], [0, 7], [0, -7]].every(([u, v]) => roof(x + u!, z + v!, y) === y);
    },
  };
}

/** Schwalben und Tauben über der Kamera, am Tag und bei trockenem Wetter. Zwei Zeichenaufrufe, kein Schatten. */
export class SkyBirds implements System {
  readonly flocks: readonly SkyFlock[];
  asleep: () => boolean = () => false;
  private readonly app: App;
  private readonly group = new THREE.Group();
  private readonly material = skyMaterial();
  private readonly meshes: readonly SkyMesh[];

  constructor(app: App, air = airOf(app)) {
    this.app = app;
    this.flocks = [new Swallows(COUNT.swallows, air), new Pigeons(COUNT.pigeons, air)];
    this.meshes = [SHAPES.swallow, SHAPES.pigeon].map((kind, i) => new SkyMesh(kind, this.flocks[i]!.birds.length, this.material));
    this.group.name = 'Vögel am Himmel';
    this.group.add(...this.meshes.map(({ mesh }) => mesh));
    app.scene.add(this.group);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const { x, z } = this.app.camera.position;
    const eye = { x, y: this.app.ground.heightAt(x, z), z };
    const asleep = this.asleep();
    this.flocks.forEach((flock, i) => {
      flock.asleep = asleep;
      flock.update(Math.min(dt, 0.1), eye);
      this.meshes[i]!.show(flock.birds, flock.state !== 'gone');
    });
  }

  dispose(): void {
    this.app.scene.remove(this.group);
    for (const mesh of this.meshes) mesh.dispose();
    this.material.dispose();
  }
}
