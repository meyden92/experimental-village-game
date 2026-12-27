import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Puppet } from '../core/puppet.ts';
import type { Bird } from './flock.ts';

export type Look = 'spatz' | 'spaetzin' | 'amsel';

/** Näher als hier (m) steht das feine Modell. */
const NEAR = 7;
/** So steht der Rumpf im Modell (rad), im Flug liegt er waagrecht. */
const LEAN = 0.56;
/** Flügelschläge je Sekunde. Mehr zeigt ein Bild mit 30 fps nicht mehr. */
const BEAT = { small: 11.5, large: 7.5 };
/** Sperlinge fliegen in Bögen: schlagen, anlegen, schlagen */
const BOUND = { time: 0.62, open: 0.68 };

const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;

/** Ein Vogel im Bild */
export class BirdBody {
  readonly object = new THREE.Group();
  private readonly puppet: Puppet;
  private readonly fine: THREE.Object3D[];
  private readonly coarse: THREE.Object3D[];
  private readonly large: boolean;
  private time = Math.random() * 20;
  private beat = Math.random();
  /** 0 angelegt, 1 ausgebreitet */
  private open = 0;
  private air = 0;
  private alert = 0;
  private yaw = 0;
  private wanted = 0;
  private glanceIn = 0;
  private climb = 0;

  constructor(template: THREE.Object3D, material: THREE.Material, large: boolean) {
    this.puppet = new Puppet(template, material);
    this.large = large;
    this.coarse = this.puppet.skins.filter((skin) => skin.name.endsWith('fern'));
    this.fine = this.puppet.skins.filter((skin) => !skin.name.endsWith('fern'));
    this.object.add(this.puppet.root);
    this.object.visible = false;
  }

  update(dt: number, bird: Bird, distance: number): void {
    const { puppet, object } = this;
    this.time += dt;
    const { time } = this;
    const flying = bird.state === 'fly';
    const landing = flying ? smoothstep(bird.way, 0.86, 0.99) : 0;
    this.air = damp(this.air, flying ? 1 : 0, flying ? 22 : 16, dt);
    this.alert = damp(this.alert, bird.alert ? 1 : 0, 16, dt);
    this.climb = damp(this.climb, bird.climb, 9, dt);

    for (const o of this.fine) o.visible = distance < NEAR || this.coarse.length === 0;
    for (const o of this.coarse) o.visible = distance >= NEAR;

    // Kopf: ruckartige Blicke, wie Vögel eben schauen
    if ((this.glanceIn -= dt) < 0) {
      this.glanceIn = 0.25 + Math.random() * (bird.alert ? 0.5 : 1.4);
      this.wanted = (Math.random() - 0.5) * 1.7;
    }
    this.yaw = damp(this.yaw, flying ? 0 : this.wanted, 26, dt);
    const peck = bird.act === 'peck' && bird.state === 'feed' ? Math.sin(clamp(bird.phase, 0, 1) * Math.PI) ** 0.7 : 0;
    const hop = bird.act === 'hop' && bird.state === 'feed' ? Math.sin(bird.phase * Math.PI) : 0;

    // Flügel
    const bound = this.large || bird.way < 0.25 || landing > 0 ? 1 : (time % BOUND.time) / BOUND.time < BOUND.open ? 1 : 0;
    this.open = damp(this.open, flying ? bound : 0, 30, dt);
    this.beat += dt * (this.large ? BEAT.large : BEAT.small) * (bird.way < 0.3 ? 1.15 : 1);
    const phase = this.beat * Math.PI * 2;
    const flap = Math.sin(phase);
    const spread = this.open > 0.25;
    for (const [side, s] of [['L', 1], ['R', -1]] as const) {
      puppet.size(`fold${side}`, spread ? 0.001 : 1);
      puppet.size(`wing${side}`, spread ? lerp(0.45, 1, this.open) : 0.001);
      const up = 0.18 + flap * 0.95 + landing * 0.2;
      puppet.turn(`wing${side}`, -0.15 - Math.cos(phase) * 0.28 - landing * 0.5, -(1 - this.open) * 1.1 * s, up * s);
      // Die Hand hängt beim Heben nach und klappt etwas ein.
      const hand = Math.sin(phase - 0.9);
      puppet.turn(`hand${side}`, 0, -Math.max(0, hand) * 0.45 * s, (hand * 0.55 - 0.1) * s);
    }

    // Rumpf: am Boden aufgerichtet, beim Picken vornüber, im Flug in Flugrichtung
    const nose = -this.climb * 0.75 - landing * 0.7;
    const body = lerp(peck * 0.92 - this.alert * 0.22 - hop * 0.1 + Math.sin(time * 7) * 0.006, LEAN + nose, this.air);
    puppet.turn('body', body, 0, 0);
    puppet.turn('neck', lerp(peck * 0.55 - this.alert * 0.1, -0.1, this.air), this.yaw * 0.4 * (1 - peck), 0);
    puppet.turn('head', lerp(-body * 0.55 * (1 - peck) + peck * 0.25, -LEAN * 0.75 - nose * 0.6, this.air), this.yaw * 0.6 * (1 - peck), this.yaw * 0.12);
    // Der Schwanz wippt beim Landen und Aufschauen
    puppet.turn('tail', lerp(peck * 0.15 + this.alert * 0.25 + Math.max(0, Math.sin(time * 2.1) - 0.93) * 4, -0.3 + landing * 0.9, this.air), 0, 0);

    // Beine: beim Hüpfen angezogen, im Flug ans Gefieder, vor dem Landen vorgestreckt
    const tuck = this.air * (1 - landing);
    for (const side of ['L', 'R'] as const) {
      puppet.turn(`leg${side}`, tuck * 1.25 - landing * 0.5 - hop * 0.35, 0, 0);
      puppet.turn(`foot${side}`, tuck * 0.9 + hop * 0.6, 0, 0);
    }

    object.position.set(bird.x, bird.y + bird.lift, bird.z);
    object.rotation.y += Math.atan2(Math.sin(bird.yaw - object.rotation.y), Math.cos(bird.yaw - object.rotation.y)) * (1 - Math.exp(-(flying ? 14 : 24) * dt));
  }
}

export interface BirdAsset {
  body(look: Look): BirdBody;
  dispose(): void;
}

export async function loadBirds(): Promise<BirdAsset> {
  const loader = new GLTFLoader();
  const looks: Look[] = ['spatz', 'spaetzin', 'amsel'];
  const material = new THREE.MeshPhysicalNodeMaterial({ vertexColors: true, roughness: 0.9, specularIntensity: 0.12 });
  const geometries = new Set<THREE.BufferGeometry>();
  const templates = new Map(await Promise.all(looks.map(async (look) => {
    const { scene } = await loader.loadAsync(`${import.meta.env.BASE_URL}birds/${look}.glb`);
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      geometries.add(o.geometry);
      (o.material as THREE.Material).dispose();
    });
    return [look, scene] as const;
  })));
  return {
    body: (look) => new BirdBody(templates.get(look)!, material, look === 'amsel'),
    dispose() {
      for (const geometry of geometries) geometry.dispose();
      material.dispose();
    },
  };
}
