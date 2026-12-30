import * as THREE from 'three/webgpu';
import { ABREAST, ATLAS_ROWS, bakeBuild, bakeMaterial, traitsOf, VIEW_PIXELS, VIEWS, type PlantTextures } from './materials.ts';
import { FAR_FORMS, FORMS, type PlantLevel, type PlantMesh } from './shape.ts';

export interface FarAtlas {
  color: THREE.Texture;
  normal: THREE.Texture;
  /** Breite und Höhe eines Bildes in Metern je Form */
  frames: THREE.Vector2[];
  dispose(): void;
}

/** Zeichnet jede Wuchsform einmal beim Start aus acht Richtungen in zwei Bildbögen: Farbe und Normale. */
export function bakeFarAtlas(renderer: THREE.WebGPURenderer, maps: PlantTextures, plants: readonly PlantLevel[][], geometryOf: (mesh: PlantMesh) => THREE.BufferGeometry): FarAtlas {
  const rows = FAR_FORMS;
  const camera = new THREE.OrthographicCamera(0, VIEWS * ABREAST, ATLAS_ROWS, 0, 0, 4);
  camera.position.z = 2;
  const frames = plants.slice(0, rows).map(([near]) => {
    const { position } = near!.leaves;
    let radius = 0, top = 0;
    for (let i = 0; i < position.length; i += 3) {
      radius = Math.max(radius, Math.hypot(position[i]!, position[i + 2]!));
      top = Math.max(top, position[i + 1]!);
    }
    return new THREE.Vector2(radius * 2, top);
  });
  const targets = (['color', 'normal'] as const).map((what) => {
    const scene = new THREE.Scene();
    const garbage: { dispose(): void }[] = [];
    const materials = new Map<string, THREE.NodeMaterial>();
    FORMS.slice(0, rows).forEach(({ species }, kind) => {
      const near = plants[kind]![0]!;
      const frame = frames[kind]!;
      const traits = traitsOf(species);
      for (const [mesh, wood] of [[near.leaves, false], [near.wood, true]] as const) {
        if (!mesh) continue;
        const geometry = geometryOf(mesh);
        const build = bakeBuild(species, wood);
        const material = materials.get(build) ?? bakeMaterial(maps, species, wood, what);
        materials.set(build, material);
        garbage.push(geometry);
        for (let view = 0; view < VIEWS; view++) {
          const object = new THREE.Mesh(geometry, material);
          object.userData['traits'] = traits;
          object.matrixAutoUpdate = false;
          object.matrix
            .makeTranslation(view + (kind % ABREAST) * VIEWS + 0.5, Math.floor(kind / ABREAST) + 0.01, 0)
            .scale(new THREE.Vector3(0.98 / frame.x, 0.98 / frame.y, 1 / frame.x))
            .multiply(new THREE.Matrix4().makeRotationY((-view / VIEWS) * Math.PI * 2));
          object.frustumCulled = false;
          scene.add(object);
        }
      }
    });
    // Ohne Mehrfachabtastung: WebGL 2 rechnet die Mipmaps vor deren Auflösung, sie blieben leer.
    const target = new THREE.RenderTarget(VIEWS * ABREAST * VIEW_PIXELS, ATLAS_ROWS * VIEW_PIXELS, { samples: 0, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    target.texture.anisotropy = 4;
    const before = { target: renderer.getRenderTarget(), color: renderer.getClearColor(new THREE.Color()) as unknown as THREE.Color, alpha: renderer.getClearAlpha(), tone: renderer.toneMapping };
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(before.target);
    renderer.setClearColor(before.color, before.alpha);
    renderer.toneMapping = before.tone;
    for (const item of [...garbage, ...materials.values()]) item.dispose();
    return target;
  });
  return {
    color: targets[0]!.texture,
    normal: targets[1]!.texture,
    frames,
    dispose: () => targets.forEach((t) => t.dispose()),
  };
}
