import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { SystemFactory } from '../core/app.ts';
import { standing } from '../core/standing.ts';
import { SKY_BLOCKER } from '../sky/skylight-field.ts';
import { Hideable } from '../world/hideable.ts';
import { LandmarkMaterials } from './materials.ts';
import places from './orte.json' with { type: 'json' };
import { roomExposure } from './rooms.ts';
import { solidGeometry } from './solid.ts';

/**
 * Wahrzeichen: Kirchen, Rathaus, Schule und andere auffällige Gebäude, einzeln modelliert.
 * Sie bleiben immer geladen, denn die Türme sieht man über das flache Moos kilometerweit.
 * Niedrige Bauten weit draußen (`local` in orte.json) laden erst, wenn die Kamera in ihre Nähe kommt, und bleiben dann.
 * Modelle und Lage erzeugt tools/landmarks/, die ersetzten Gebäude stehen in data/landmarks.json.
 */
const DETAIL_DISTANCE = 160;
/** So viel weiter weg muss man sein, bis die Feinheiten wieder verschwinden. */
const DETAIL_HYSTERESIS = 15;
/** Ab hier (m) laden die mit `local` markierten. Ein kleines Haus ist aus dieser Entfernung nur noch ein Punkt. */
const LOCAL_DISTANCE = 1500;
/** Ein Bau, der näher dazukommt, muss sofort Schatten werfen. */
const REFRESH_DISTANCE = 300;
/** Pause (ms) zwischen zwei Modellen, die im laufenden Spiel dazukommen */
const PAUSE = 100;
/** Kleinteile wie Sprossen werfen in der Ferne keinen sichtbaren Schatten. Böden und Stufen lägen sonst in ihrem eigenen Fußschatten. */
const NO_SHADOW = new Set(['glas', 'gold', 'stoff', 'boden', 'fahne']);
/** Wände und Dächer nehmen dem Boden daneben Himmelslicht. */
const BLOCKS_SKY = new Set(['putz', 'stein', 'biber', 'pfanne', 'trapez']);

interface Place {
  id: string;
  position: number[];
  rotationY: number;
  local?: boolean;
}

interface Landmark {
  /** Die Netze beider Stufen */
  parts: { near: Hideable; far: Hideable };
  near: THREE.Object3D;
  far: THREE.Object3D;
  center: THREE.Vector3;
  radius: number;
}

export const landmarks: SystemFactory = async (app) => {
  const materials = new LandmarkMaterials(Math.min(8, app.renderer.getMaxAnisotropy()));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const group = new THREE.Group();
  group.name = 'Wahrzeichen';
  group.matrixAutoUpdate = false;
  const geometries: THREE.BufferGeometry[] = [];
  const solids: string[] = [];
  const loaded: Landmark[] = [];
  const waiting = new Set<Place>(places);
  const loading = new Map<Place, Promise<void>>();
  let disposed = false;
  let following = false;
  const exposureAt = roomExposure(places);
  await loadWhere((place) => !place.local);
  app.scene.add(group);

  /** Lädt alle noch fehlenden, auf die `wanted` zutrifft, und wartet auch auf die, die schon unterwegs sind. */
  async function loadWhere(wanted: (place: Place) => boolean): Promise<void> {
    for (const place of waiting) {
      if (!wanted(place)) continue;
      waiting.delete(place);
      loading.set(place, add(place).finally(() => loading.delete(place)));
    }
    await Promise.all([...loading].map(([place, done]) => (wanted(place) ? done : undefined)));
  }

  /** Im laufenden Spiel einen nach dem anderen, sonst fällt die Arbeit aller Modelle in dieselben Bilder. */
  async function follow(wanted: (place: Place) => boolean): Promise<void> {
    if (following) return;
    following = true;
    try {
      for (let next; !disposed && (next = [...waiting].find(wanted)); ) {
        await loadWhere((place) => place === next);
        await new Promise((resolve) => setTimeout(resolve, PAUSE));
      }
    } finally {
      following = false;
    }
  }

  async function add(place: Place): Promise<void> {
    const landmark = await load(place);
    await materials.ready();
    if (!landmark) return;
    loaded.push(landmark);
    choose();
    // Schatten und Himmelslicht rechnen sonst alles neu. Was weit weg dazukommt, holen sie beim Näherkommen von selbst nach.
    if (app.camera.position.distanceTo(landmark.center) - landmark.radius < REFRESH_DISTANCE) app.changed();
  }

  async function load(place: Place): Promise<Landmark | null> {
    const { scene } = await loader.loadAsync(`${import.meta.env.BASE_URL}landmarks/${place.id}.glb`);
    if (disposed) return null;
    const matrix = new THREE.Matrix4().makeRotationY(place.rotationY);
    matrix.setPosition(...(place.position as [number, number, number]));
    const part = (name: string): THREE.Object3D => {
      const object = scene.getObjectByName(name);
      if (!object) throw new Error(`${place.id}.glb enthält kein ${name}`);
      object.removeFromParent();
      object.updateMatrix();
      object.applyMatrix4(matrix);
      object.updateMatrixWorld(true);
      return object;
    };
    const solid = scene.getObjectByName('col')!;
    solidGeometry(solid, matrix).forEach(({ geometry, material }, i) => {
      const key = `wahrzeichen:${place.id}:${i}`;
      app.colliders.add(key, geometry, { climbable: material === 'kletterbar' });
      solids.push(key);
    });
    solid.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    });
    const [near, far] = [part('lod0'), part('lod1')];
    const parts = { near: new Hideable(), far: new Hideable() };
    for (const object of [near, far]) {
      object.traverse((o) => {
        o.matrixAutoUpdate = false;
        if (!(o instanceof THREE.Mesh)) return;
        const kind = (o.material as THREE.Material).name;
        (o.material as THREE.Material).dispose();
        o.material = materials.get(kind);
        o.castShadow = !NO_SHADOW.has(kind);
        o.receiveShadow = true;
        if (BLOCKS_SKY.has(kind)) o.layers.enable(SKY_BLOCKER);
        geometries.push(o.geometry);
      });
      standing(object);
      object.traverse((o) => {
        // Fahnen wehen über ihren Umriss hinaus.
        if (!(o instanceof THREE.Mesh) || (o.material as THREE.Material).name === 'wahrzeichen-fahne') return;
        o.geometry.computeBoundingBox();
        parts[object === near ? 'near' : 'far'].watch(o);
      });
      object.visible = false;
      group.add(object);
    }
    const sphere = new THREE.Box3().setFromObject(near).getBoundingSphere(new THREE.Sphere());
    return { parts, near, far, center: sphere.center, radius: sphere.radius };
  }

  function choose(): void {
    app.exposureGain = exposureAt(app.camera.position);
    for (const { near, far, center, radius } of loaded) {
      const distance = Math.max(0, app.camera.position.distanceTo(center) - radius);
      const detailed = distance < DETAIL_DISTANCE + (near.visible ? DETAIL_HYSTERESIS : 0);
      near.visible = detailed;
      far.visible = !detailed;
    }
  }

  /** Von einem Ort aus stehen fast alle Wahrzeichen hinter Häusern. */
  const hide = (): void => {
    for (const { parts, near } of loaded) (near.visible ? parts.near : parts.far).hide(app.hiding);
  };
  app.beforeDraw.add(hide);

  const within = (x: number, z: number, radius: number) => ({ position }: Place) =>
    Math.hypot(position[0]! - x, position[2]! - z) < Math.max(radius, LOCAL_DISTANCE);

  return {
    update() {
      const near = within(app.camera.position.x, app.camera.position.z, 0);
      if ([...waiting].some(near)) follow(near).then(undefined, (error) => console.error('Wahrzeichen fehlt:', error));
      choose();
      materials.update(app.scene);
    },
    prepare: (x, z, radius) => loadWhere(within(x, z, radius)),
    dispose() {
      disposed = true;
      app.beforeDraw.delete(hide);
      app.exposureGain = 1;
      app.scene.remove(group);
      for (const id of solids) app.colliders.remove(id);
      for (const g of geometries) g.dispose();
      materials.dispose();
    },
  };
};
