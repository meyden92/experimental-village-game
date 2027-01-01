import * as THREE from 'three/webgpu';
import { Fn, If, Loop, atan, float, ivec2, max, positionWorld, screenCoordinate, sin, smoothstep, texture, vec2, vec4 } from 'three/tsl';
import { shared } from '../core/shared.ts';
import { MOVING, type ShadowView } from '../core/app.ts';
import { innerLoop } from '../core/inner-loop.ts';
import { quality } from '../core/quality.ts';
import type { Ground } from '../world/terrain.ts';

/** Ebene für Netze, die nur in dieser Karte stehen, siehe ShadowView */
export const FOOT_LAYER = 13;

const FOOT = {
  /** Halbe Kantenlänge des Quadrats um die Kamera, Mitte so weit voraus, in Metern */
  radius: 20,
  ahead: 12,
  mapSize: { mac: 800, hoch: 1200, max: 1600 }[quality.name],
  /** Neu gezeichnet nach so viel Weg oder so vielen Bildern */
  distance: 4,
  frames: 150,
  /** Was höher über dem Boden schwebt, verdunkelt ihn nicht mehr sichtbar. */
  ceiling: 0.7,
  /** So tief unter dem Boden beginnt der Blick nach oben, für eingegrabene Sockel. */
  below: 1.5,
  /** Umkreis, in dem Dinge den Boden verdunkeln, und angenommene Höhe der Dinge */
  reach: 0.8,
  tall: 0.6,
  directions: { mac: 8, hoch: 12, max: 16 }[quality.name],
  steps: { mac: 4, hoch: 5, max: 7 }[quality.name],
  /** Bis zu dieser Höhe über dem Boden wirkt der Schatten, für Gras und Sockel */
  fade: 0.7,
  /** So weit vor senkrechten Flächen wird gelesen */
  front: 0.28,
  /** Bodenhöhen je Seite des Quadrats */
  heights: 32,
  /** Bis zu dieser Höhe gilt ein Punkt als Boden */
  ground: 0.25,
};
const NOTHING = 50;
/**
 * Dinge dicht vor einer Wand nehmen ihr Himmel. `top`: Schnitthöhe des Blicks von oben, darüber liegen Dächer und Briefkästen.
 * Nur was fast bis zum Boden reicht, zählt: Ein kleines Vordach gäbe sonst einen dunklen Streifen bis nach unten.
 * `share`: Anteil der Richtungen, der für volle Dunkelheit reicht.
 * `turns` Richtungen verteilen sich bis `fan` rad um den Blick zur Kamera, je Bildpunkt zufällig versetzt, sonst gäbe jede Kante Zacken. Die Wand selbst liegt hinter dem Punkt und zählt so nicht mit.
 */
const BEHIND = { top: 1.3, mapSize: { mac: 400, hoch: 600, max: 800 }[quality.name], fan: 1.4, turns: { mac: 4, hoch: 6, max: 8 }[quality.name], share: 0.6, near: 0.06, far: 0.7, steps: 2, reach: 0.95, view: [22, 34] as const };

type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

/**
 * Weicher Schatten am Fuß der Dinge: wie viel Himmel Töpfe, Tonnen und Bänke dem Boden um sich herum nehmen.
 * Gerechnet aus einem Bild der Unterseiten, senkrecht von unten gesehen. Die Verdeckung im Bildraum findet
 * davon wenig, weil der Boden flach gesehen wird und Gras die Tiefe zerhackt.
 */
export class FootShade {
  readonly view: ShadowView;
  private readonly renderer: THREE.WebGPURenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.OrthographicCamera;
  private readonly undersides: THREE.RenderTarget;
  private readonly shade: THREE.RenderTarget;
  private readonly topCamera: THREE.OrthographicCamera;
  private readonly tops: THREE.RenderTarget;
  private readonly material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false });
  private readonly topMaterial = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false });
  private readonly bakeMaterial = new THREE.NodeMaterial();
  private readonly quad: THREE.QuadMesh;
  /** Nordwestecke */
  private readonly corner = shared(new THREE.Vector2());
  /** Bezugshöhe, damit halbe Genauigkeit reicht */
  private readonly base = shared(0);
  /** Höhe des Bodens über `base`. Eine Ebene läge am Rand des Quadrats um Dezimeter daneben. */
  private readonly heights = new THREE.DataTexture(new Uint16Array(FOOT.heights ** 2), FOOT.heights, FOOT.heights, THREE.RedFormat, THREE.HalfFloatType);
  private readonly ready = shared(0);
  private readonly drawnAt = new THREE.Vector3(Infinity, 0, 0);
  private readonly center = new THREE.Vector3();
  private age = 0;
  private due = false;

  constructor(renderer: THREE.WebGPURenderer, scene: THREE.Scene) {
    this.renderer = renderer;
    this.heights.minFilter = this.heights.magFilter = THREE.LinearFilter;
    this.scene = scene;
    const { radius, mapSize, ceiling, below } = FOOT;
    this.camera = new THREE.OrthographicCamera(-radius, radius, radius, -radius, 0, ceiling + below);
    this.camera.up.set(0, 0, -1);
    this.camera.layers.enable(FOOT_LAYER);
    this.topCamera = new THREE.OrthographicCamera(-radius, radius, radius, -radius, 0, BEHIND.top + below);
    this.topCamera.up.set(0, 0, -1);
    this.topCamera.layers.enable(FOOT_LAYER);
    this.tops = new THREE.RenderTarget(BEHIND.mapSize, BEHIND.mapSize, { type: THREE.HalfFloatType });
    this.tops.texture.name = 'Fußschatten / Oberseiten';
    this.undersides = new THREE.RenderTarget(mapSize, mapSize, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.undersides.texture.name = 'Fußschatten / Unterseiten';
    this.shade = new THREE.RenderTarget(mapSize, mapSize, {
      depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.shade.texture.name = 'Fußschatten';
    this.material.name = 'Unterseiten';
    this.material.colorNode = vec4(positionWorld.y.sub(this.base), 0, 0, 1);
    this.topMaterial.name = 'Oberseiten';
    const seen = positionWorld.xz.sub(this.corner).div(2 * radius).mul(mapSize).floor().clamp(0, mapSize - 1);
    const under = (texture(this.undersides.texture).load(ivec2(vec2(float(mapSize - 1).sub(seen.x), seen.y))) as unknown as THREE.Node<'vec4'>).r;
    this.topMaterial.colorNode = vec4(under.lessThan(NOTHING / 2).select(positionWorld.y.sub(this.base), float(0)), 0, 0, 1);
    this.bakeMaterial.name = 'Fußschatten';
    this.bakeMaterial.fragmentNode = this.bakeNode();
    this.quad = new THREE.QuadMesh(this.bakeMaterial);
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    this.view = {
      layer: FOOT_LAYER, radius, texel: 0.012, solid: true, position: this.center,
      right: new THREE.Vector3(-1, 0, 0), up: new THREE.Vector3(0, 0, -1), sun: new THREE.Vector3(0, -1, 0),
      get due() { return self.due; },
    };
  }

  /** Beim nächsten Bild neu zeichnen */
  refresh(): void {
    this.age = FOOT.frames;
  }

  /** Vor jedem Bild, wenn die Kamera steht. Sagt über `view.due`, ob die Karte neu entsteht. */
  place(camera: THREE.Camera, ground: Ground, force: boolean): void {
    const { radius, ahead, mapSize, distance, frames } = FOOT;
    const at = camera.getWorldDirection(new THREE.Vector3()).setY(0);
    if (at.lengthSq() > 1e-6) at.normalize();
    at.multiplyScalar(ahead).add(camera.position);
    at.y = ground.heightAt(at.x, at.z);
    this.age++;
    this.due = force || this.age >= frames || at.distanceTo(this.drawnAt) >= distance;
    if (!this.due) return;
    this.age = 0;
    this.drawnAt.copy(at);
    const texel = (2 * radius) / mapSize;
    this.center.set(Math.round(at.x / texel) * texel, at.y, Math.round(at.z / texel) * texel);
    const { x, y, z } = this.center;
    this.corner.value.set(x - radius, z - radius);
    this.base.value = y;
    const heights = this.heights.image.data as Uint16Array;
    const cell = (2 * radius) / FOOT.heights;
    for (let j = 0; j < FOOT.heights; j++) {
      for (let i = 0; i < FOOT.heights; i++) {
        const height = ground.heightAt(x - radius + (i + 0.5) * cell, z - radius + (j + 0.5) * cell);
        heights[j * FOOT.heights + i] = THREE.DataUtils.toHalfFloat(height - y);
      }
    }
    this.heights.needsUpdate = true;
    this.camera.position.set(x, y - FOOT.below, z);
    this.camera.lookAt(x, y, z);
    this.camera.updateMatrixWorld();
    this.topCamera.position.set(x, y + BEHIND.top, z);
    this.topCamera.lookAt(x, y, z);
    this.topCamera.updateMatrixWorld();
  }

  /** Zeichnet die Karte, wenn sie fällig ist und alle ihre Dinge ausgewählt sind. */
  draw(): void {
    if (!this.due) return;
    const { renderer, scene } = this;
    const target = renderer.getRenderTarget();
    const { background, overrideMaterial } = scene;
    const clearColor = renderer.getClearColor(new THREE.Color() as never).clone();
    const clearAlpha = renderer.getClearAlpha();
    const { toneMapping } = renderer;
    const shadows = renderer.shadowMap.enabled;
    const drawObject = renderer.getRenderObjectFunction();
    scene.background = null;
    scene.overrideMaterial = this.material;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = false;
    renderer.setClearColor(new THREE.Color(NOTHING, 0, 0), 1);
    renderer.setRenderObjectFunction((object: THREE.Object3D, ...rest: unknown[]) => {
      if (!object.castShadow || object.layers.isEnabled(MOVING) || object.parent?.userData['falling']) return;
      (renderer as unknown as { renderObject(...a: unknown[]): void }).renderObject(object, ...rest);
    });
    renderer.setRenderTarget(this.undersides);
    renderer.render(scene, this.camera);
    renderer.setClearColor(new THREE.Color(0, 0, 0), 1);
    renderer.setRenderTarget(this.tops);
    scene.overrideMaterial = this.topMaterial;
    renderer.render(scene, this.topCamera);
    renderer.setRenderObjectFunction(drawObject);
    scene.overrideMaterial = overrideMaterial;
    scene.background = background;
    renderer.setRenderTarget(this.shade);
    this.quad.render(renderer);
    renderer.setRenderTarget(target);
    renderer.setClearColor(clearColor, clearAlpha);
    renderer.toneMapping = toneMapping;
    renderer.shadowMap.enabled = shadows;
    this.ready.value = 1;
  }

  /** Anteil des Himmels, den Dinge ringsum einem Punkt am Boden nehmen, 0 bis 1. `facing` ist die Normale der Fläche. */
  at(position: V3, facing: V3): F {
    const { radius, fade, front } = FOOT;
    const local = position.xz.sub(this.corner).toVar();
    const place = local.div(2 * radius).toVar();
    const lift = position.y.sub(this.groundAt(local)).toVar();
    const rim = max(place.x.sub(0.5).abs(), place.y.sub(0.5).abs());
    // Auf senkrechten Flächen gäbe jeder Bildpunkt der Karte einen Streifen. Deshalb dort verwischt und ein Stück davor gelesen, denn in der Wand selbst ist es dunkel.
    const upright = smoothstep(0.02, 0.1, lift).toVar();
    const before = place.add(facing.xz.mul(upright.mul(front / (2 * radius))));
    const taken = (texture(this.shade.texture, before).level(upright.mul(2.5 + Math.log2(FOOT.mapSize / 800))) as unknown as THREE.Node<'vec4'>).r;
    // Die Dinge selbst sehen nach vorn noch Himmel, nur der Boden unter ihnen nicht.
    const most = smoothstep(0.03, 0.1, lift).mul(0.5).oneMinus();
    return taken.min(most).mul(smoothstep(fade, 0.04, lift)).mul(smoothstep(0.5, 0.45, rim)).mul(this.ready);
  }

  /** 1 dicht am Boden, solange die Karte ihn abdeckt: Dort gilt `at`. */
  ground(position: V3): F {
    const local = position.xz.sub(this.corner).toVar();
    const place = local.div(2 * FOOT.radius);
    const rim = max(place.x.sub(0.5).abs(), place.y.sub(0.5).abs());
    return smoothstep(FOOT.ground, 0.06, position.y.sub(this.groundAt(local)).abs()).mul(smoothstep(0.5, 0.45, rim)).mul(this.ready);
  }

  /** Anteil des Himmels, den Dinge dicht davor einer Wand nehmen, 0 bis 1. `toCamera` zeigt vom Punkt zur Kamera. */
  behind(position: V3, toCamera: V3, jitter: F): F {
    const { top, fan, turns, share, near, far: farthest, steps, reach, view } = BEHIND;
    return Fn(() => {
      const result = float(0).toVar();
      const far = toCamera.length();
      const local = position.xz.sub(this.corner).toVar();
      const lift = position.y.sub(this.groundAt(local)).toVar();
      If(far.lessThan(view[1]).and(lift.greaterThan(0.03)).and(lift.lessThan(top)), () => {
        const ahead = toCamera.xz.div(toCamera.xz.length().max(0.01)).toVar();
        const height = position.y.sub(this.base).toVar();
        Loop(turns, ({ i }: { i: THREE.Node<'int'> }) => {
          const turn = jitter.add(float(i)).div(turns).mul(2).sub(1).mul(fan).toVar();
          const [c, s] = [turn.cos(), turn.sin()];
          const way = vec2(ahead.x.mul(c).sub(ahead.y.mul(s)), ahead.x.mul(s).add(ahead.y.mul(c))).toVar();
          const most = float(0).toVar();
          innerLoop(steps, (k) => {
            const t = jitter.mul(7.3).add(float(i).mul(0.618)).fract().add(float(k)).div(steps).toVar();
            const d = t.mul(t).mul(farthest - near).add(near).toVar();
            const place = local.add(way.mul(d)).div(2 * FOOT.radius);
            const above = (texture(this.tops.texture, place).level(float(0)) as unknown as THREE.Node<'vec4'>).r.sub(height).sub(0.04).max(0).div(d).toVar();
            most.assign(max(most, above.div(above.mul(above).add(1).sqrt()).mul(d.div(reach).pow(2).oneMinus())));
          });
          result.addAssign(most.div(turns * share));
        });
        const place = local.div(2 * FOOT.radius);
        const rim = max(place.x.sub(0.5).abs(), place.y.sub(0.5).abs());
        result.assign(result.min(1));
        result.mulAssign(smoothstep(view[1], view[0], far).mul(smoothstep(0.5, 0.45, rim)).mul(smoothstep(0.03, 0.12, lift)).mul(this.ready));
      });
      return result;
    })();
  }

  dispose(): void {
    this.heights.dispose();
    this.tops.dispose();
    this.undersides.dispose();
    this.shade.dispose();
    this.material.dispose();
    this.topMaterial.dispose();
    this.bakeMaterial.dispose();
  }

  /** Höhe des Bodens an einer Stelle ab der Ecke */
  private groundAt(local: THREE.Node<'vec2'>): F {
    return (texture(this.heights, local.div(2 * FOOT.radius)).level(float(0)) as unknown as THREE.Node<'vec4'>).r.add(this.base);
  }

  private bakeNode(): THREE.Node {
    const { radius, mapSize, reach, tall, directions, steps } = FOOT;
    const texel = (2 * radius) / mapSize;
    return Fn(() => {
      const cell = screenCoordinate.xy.floor().toVar();
      const local = cell.add(0.5).mul(texel);
      const ground = this.groundAt(local).sub(this.base).toVar();
      // Die Kamera schaut nach oben, Osten liegt in ihrem Bild links.
      const gap = (offset: THREE.Node<'vec2'>): F => {
        const at = cell.add(offset.div(texel).round()).clamp(0, mapSize - 1);
        const read = texture(this.undersides.texture).load(ivec2(vec2(float(mapSize - 1).sub(at.x), at.y))) as unknown as THREE.Node<'vec4'>;
        return read.r.sub(ground).max(0.005);
      };
      const taken = float(0).toVar();
      Loop(directions, ({ i }: { i: THREE.Node<'int'> }) => {
        const angle = float(i).add(0.5).mul((Math.PI * 2) / directions).toVar();
        const way = vec2(angle.cos(), angle.sin()).toVar();
        const shift = float(i.mod(2)).mul(0.5).toVar();
        const most = float(0).toVar();
        innerLoop(steps, (k) => {
          const d = float(k).add(shift).div(steps).pow(1.6).mul(reach - 0.03).add(0.03).toVar();
          const h = gap(way.mul(d)).toVar();
          // Himmel zwischen Unter- und Oberkante des Dings, gewichtet mit dem Kosinus zum Lot
          const low = sin(atan(h.div(d)));
          const high = sin(atan(h.add(tall).div(d)));
          const share = h.greaterThan(NOTHING / 2).select(float(0), high.mul(high).sub(low.mul(low)));
          most.assign(max(most, share.mul(d.div(reach).pow(2).oneMinus())));
        });
        taken.addAssign(most);
      });
      // Direkt unter einem flachen Ding ist es ganz dunkel.
      const over = gap(vec2(0));
      const covered = smoothstep(0.25, 0.02, over);
      return vec4(max(taken.div(directions), covered), 0, 0, 1);
    })() as unknown as THREE.Node;
  }
}
