/** Prüfansicht: nur Wahrzeichen, Licht und ebener Boden, ohne Kacheln. Gesteuert von tools/landmarks/bild.ts */
import * as THREE from 'three/webgpu';
import { App } from '../../src/core/app.ts';
import { readParams } from '../../src/core/params.ts';
import { landmarks } from '../../src/landmarks/index.ts';
import places from '../../src/landmarks/orte.json' with { type: 'json' };
import { Daylight } from '../../src/sky/daylight.ts';

const app = await App.create({ ...readParams('?gl&pr=1'), manual: true }, document.body);
await app.add(() => new Daylight(app));
await app.add(landmarks);
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(250, 250, 10, 10).rotateX(-Math.PI / 2),
  new THREE.MeshStandardNodeMaterial({ color: 0x8d897c, roughness: 1 }),
);
ground.receiveShadow = true;
app.scene.add(ground);

Object.assign(window, {
  /** Kamera in lokalen Achsen des Wahrzeichens */
  async show(id: string, position: number[], target: number[], fov: number, frames: number) {
    const place = places.find((p) => p.id === id)!;
    const m = new THREE.Matrix4().makeRotationY(place.rotationY).setPosition(...(place.position as [number, number, number]));
    ground.position.set(place.position[0]!, place.position[1]!, place.position[2]!);
    app.camera.position.fromArray(position).applyMatrix4(m);
    app.camera.lookAt(new THREE.Vector3().fromArray(target).applyMatrix4(m));
    app.camera.fov = fov;
    app.camera.updateProjectionMatrix();
    app.camera.updateMatrixWorld();
    // Bauten mit NUR_NAH laden sonst erst nebenher und fehlen auf dem Bild.
    await app.prepare(place.position[0]!, place.position[2]!, 0);
    for (let i = 0; i < frames; i++) {
      app.step(1 / 60);
      await new Promise((r) => requestAnimationFrame(r));
    }
    return { calls: app.renderer.info.render.drawCalls, triangles: app.renderer.info.render.triangles };
  },
  ready: true,
});
