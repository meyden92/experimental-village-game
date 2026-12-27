import * as THREE from 'three/webgpu';
import type { ShadowView, SystemFactory } from '../core/app.ts';
import { settle } from '../core/loop.ts';
import { catalog, PANEL, type Placed } from './format.ts';
import { PropField } from './field.ts';
import { loadKit } from './kit.ts';
import { loadPropMaterials } from './materials.ts';

/** Schnittstelle für tools/props/gallery.ts, nur mit ?teile&manual aktiv. */
export interface GalleryAutomation {
  names: string[];
  /** Stellt die Kamera schräg vor ein Teil und zeichnet. */
  look(name: string, distance: number, angle: number): Promise<void>;
}

declare global {
  interface Window {
    __gallery?: GalleryAutomation;
  }
}

const GROUND = { size: 400, color: 0x6f7266 };
const ROW_LENGTH = 60;
const GAP = 1.2;
const ROW_DEPTH = 7;
const PAINT = '#7d1f1c';

/** Alle Teile der Ausstattung in Reihen, ersetzt die Welt bei ?teile. */
export const propGallery: SystemFactory = async (app) => {
  const [kit, materials] = await Promise.all([loadKit(), loadPropMaterials()]);
  const field = new PropField(kit, materials);
  const placed: Placed[] = [];
  const spots = new Map<string, { x: number; z: number; size: number; height: number }>();
  let x = -ROW_LENGTH / 2;
  let z = -20;
  for (const [name, { size }] of Object.entries(catalog)) {
    const isPanel = name.endsWith('-feld');
    const width = Math.max(size[0], 0.4);
    if (x + width > ROW_LENGTH / 2) {
      x = -ROW_LENGTH / 2;
      z += ROW_DEPTH;
    }
    const at = isPanel ? x : x + width / 2;
    placed.push({ model: name, x: at, z, yaw: 0, length: 1, scale: 1, color: name.startsWith('auto-') ? PAINT : null, span: isPanel ? PANEL : 0 });
    spots.set(name, { x: x + width / 2, z, size: Math.max(...size), height: size[1] });
    x += width + GAP;
  }
  const batch = field.createBatch(placed, () => 0);
  field.add(batch);

  const floorGeometry = new THREE.PlaneGeometry(GROUND.size, GROUND.size, 4, 4).rotateX(-Math.PI / 2);
  const floorMaterial = new THREE.MeshStandardNodeMaterial({ color: GROUND.color, roughness: 1 });
  const floor = new THREE.Mesh(floorGeometry, floorMaterial);
  floor.receiveShadow = true;
  app.scene.add(field.object, floor);
  const select = (shadows: readonly ShadowView[]) => field.select(app.camera, app.renderer, shadows);
  app.beforeDraw.add(select);
  app.camera.position.set(0, 1.5, -10);

  if (app.params.manual) {
    window.__gallery = {
      names: [...spots.keys()],
      async look(name, distance, angle) {
        const spot = spots.get(name);
        if (!spot) throw new Error(`Teil "${name}" fehlt`);
        const away = Math.max(spot.size, 0.5) * distance;
        app.placeCamera({
          position: [spot.x + Math.sin(angle) * away, spot.height * 0.6 + away * 0.25, spot.z + Math.cos(angle) * away],
          target: [spot.x, spot.height * 0.45, spot.z],
          fov: 40,
        });
        await settle(app, 24);
      },
    };
  }
  return {
    dispose() {
      app.beforeDraw.delete(select);
      app.scene.remove(floor);
      floorGeometry.dispose();
      floorMaterial.dispose();
      field.dispose();
      materials.dispose();
    },
  };
};
