import * as THREE from 'three/webgpu';
import { context, diffuseColor, getShIrradianceAt, luminance, mix, normalWorld, output, positionWorld, roughness, smoothstep, uniformArray, vec3, vec4 } from 'three/tsl';
import type { App, System } from '../core/app.ts';
import { Sky } from './sky-dome.ts';
import { skyIrradiance, skyTable } from './sky-table.ts';
import { GROUND_ALBEDO, SkylightField } from './skylight-field.ts';
import { FootShade } from './foot-shade.ts';
import { SunShadowNode, type CascadeSize } from './sun-shadow.ts';
import { MOODS, type Mood } from './moods.ts';
import { sunDirection } from './sun.ts';
import { wetness } from './wetness.ts';
import { quality } from '../core/quality.ts';

export { sunDirection };

/** Wie farbig das Himmelslicht auf Flächen ankommt, 0 farblos bis 1 wie der Himmel */
const SKY_TINT = 0.74;

/** Anteil des Bodens, der in Spiegelungen Sonne hat. Dicht am spiegelnden Ding liegt meist sein eigener Schatten. */
const REFLECTED_SUN = 0.5;

/**
 * Nah für die Umgebung der Katze, mittel für Hof und Straße, weit für das Dorf. Darin steht alles
 * außer der Katze, deshalb müssen sie nicht jedes Bild entstehen; öfter nur, damit sich Laubschatten bewegen.
 */
const CASCADES: CascadeSize[] = [
  { radius: 10, ahead: 5, distance: 1.5 },
  { radius: 46, ahead: 16, distance: 4 },
  { radius: 260, ahead: 60, distance: 12 },
].map(({ radius, ahead, distance }, i) => ({ radius, ahead, mapSize: quality.shadows.size[i]!, refresh: { distance, frames: quality.shadows.frames[i]! } }));

const _looking = new THREE.Vector3();

/** Sonne, Himmel und indirektes Licht. Die Bildeffekte holen sich daraus Dunstfarbe und Lichtanteile. */
export class Daylight implements System {
  readonly direction = new THREE.Vector3();
  readonly sky: Sky;
  readonly mood: Mood;
  private readonly app: App;
  private readonly sun = new THREE.DirectionalLight();
  private readonly shadow: SunShadowNode;
  private readonly field: SkylightField;
  private readonly foot: FootShade;
  private readonly table: THREE.DataTexture;
  private readonly reflections: THREE.RenderTarget;
  private readonly irradianceNode: THREE.Node<'vec4'>;
  private forced = true;

  constructor(app: App) {
    this.app = app;
    const { renderer, scene } = app;
    renderer.shadowMap.enabled = true;

    this.mood = MOODS[app.params.mood];
    const { sun, sky, skylight } = this.mood;
    this.direction.copy(sunDirection(sun.elevation, sun.azimuth));
    this.sun.color.setRGB(...sun.color);
    this.sun.intensity = sun.intensity;
    wetness.value = this.mood.wetness;
    this.table = skyTable(sky, this.direction);
    this.sky = new Sky(this.table, this.direction, this.mood);

    this.sun.name = 'Sonne';
    this.sun.position.copy(this.direction).multiplyScalar(100);
    this.sun.castShadow = true;
    this.shadow = new SunShadowNode(this.sun, this.direction, CASCADES, sun.angularRadius, app.params.without.has('proben'));
    (this.sun.shadow as unknown as { shadowNode: THREE.Node }).shadowNode = this.shadow;

    this.field = new SkylightField(renderer, scene, this.direction, this.mood);
    this.foot = new FootShade(renderer, scene);
    const coefficients = uniformArray(skyIrradiance(sky, this.direction).coefficients);
    const fromSky = (getShIrradianceAt as unknown as (n: THREE.Node, c: unknown) => THREE.Node<'vec3'>)(normalWorld, coefficients).max(0)
      .mul(vec3(...skylight)).toVar();
    // Wolken und Mehrfachstreuung nehmen dem Himmelslicht Farbe. Ohne das kippen helle Wände im Schatten ins Türkise.
    const evened = mix(vec3(luminance(fromSky)), fromSky, SKY_TINT) as unknown as THREE.Node<'vec3'>;
    this.irradianceNode = this.field.irradiance(positionWorld, normalWorld, evened).toVar('skylight');

    this.reflections = this.bakeReflections();
    scene.environment = this.reflections.texture;
    scene.add(this.sun, this.sun.target, this.sky.object);
    app.changed = () => this.refresh();
  }

  /** Ersetzt in allen beleuchteten Materialien das gleichmäßige Umgebungslicht durch das Feld. */
  get lightContext(): THREE.ContextNode<unknown> {
    const { rgb, a } = this.irradianceNode;
    return context({ indirectDiffuse: this.fullCoverage(rgb), ao: a });
  }

  /** Anteil des indirekten Lichts an der Farbe eines Pixels, für die Umgebungsverdeckung. */
  get indirectShare(): THREE.Node<'float'> {
    const indirect = luminance(diffuseColor.rgb.mul(this.irradianceNode.rgb).div(Math.PI));
    return indirect.div(luminance(output.rgb).max(1e-4)).clamp(0, 1);
  }

  /**
   * Wie stark ein Pixel spiegelt: nur glatter, waagrechter Boden, also Pfützen und nasser Belag.
   * Häuser und Bäume darin kommen aus dem Bild selbst.
   */
  get mirrorShare(): THREE.Node<'float'> {
    return smoothstep(0.3, 0.02, roughness).mul(smoothstep(0.97, 0.995, normalWorld.y));
  }

  /** 1, wo die Sonne einen Punkt in der Luft trifft. */
  sunlitAir(position: THREE.Node<'vec3'>): THREE.Node<'float'> {
    return this.shadow.openAt(position);
  }

  /** Anteil des Himmelslichts, den ein Dachüberstand über dem Punkt nimmt; under ist 1 auf Unterseiten. */
  underEaves(position: THREE.Node<'vec3'>, under: THREE.Node<'float'>): THREE.Node<'float'> {
    return this.field.covered(position, under);
  }

  /** Anteil des Himmelslichts, den Dinge dem Boden zu ihren Füßen nehmen. `facing` ist die Normale der Fläche. */
  atFeet(position: THREE.Node<'vec3'>, facing: THREE.Node<'vec3'>): THREE.Node<'float'> {
    return this.foot.at(position, facing);
  }

  /** 1 dicht am Boden rund um die Kamera, wo `atFeet` die Dinge ringsum kennt. */
  onGround(position: THREE.Node<'vec3'>): THREE.Node<'float'> {
    return this.foot.ground(position);
  }

  /** Anteil des Himmelslichts, den Dinge dicht davor einer Wand nehmen. */
  behindThings(position: THREE.Node<'vec3'>, toCamera: THREE.Node<'vec3'>, jitter: THREE.Node<'float'>): THREE.Node<'float'> {
    return this.foot.behind(position, toCamera, jitter);
  }

  /** Vor jedem Bild, wenn die Kamera endgültig steht. */
  beforeDraw(): void {
    const { camera, ground } = this.app;
    camera.updateMatrixWorld();
    const { exposure, against = 0 } = this.mood.look;
    const intoSun = Math.max(camera.getWorldDirection(_looking).dot(this.direction), 0) ** 4;
    this.app.renderer.toneMappingExposure = exposure * (1 - against * intoSun) * this.app.exposureGain;
    this.sky.update(camera);
    this.shadow.place(camera, ground, this.app.mover, this.app.still);
    this.foot.place(camera, ground, this.forced);
    const views = [...this.shadow.views, this.foot.view];
    for (const prepare of this.app.beforeDraw) prepare(views);
    this.foot.draw();
    this.field.update(camera, ground, this.forced);
    this.forced = false;
  }

  /** Nach größeren Änderungen an der Welt, etwa wenn eine Kachel fertig geladen ist. */
  refresh(): void {
    this.shadow.refresh();
    this.forced = true;
  }

  dispose(): void {
    const { scene } = this.app;
    scene.remove(this.sun, this.sun.target, this.sky.object);
    scene.environment = null;
    this.sun.dispose();
    this.shadow.dispose();
    this.field.dispose();
    this.foot.dispose();
    this.sky.dispose();
    this.table.dispose();
    this.reflections.dispose();
  }

  private fullCoverage(rgb: THREE.Node): THREE.Node {
    return vec4(rgb as THREE.Node<'vec3'>, 1);
  }

  /** Himmel mit Wolken als vorgefilterte Spiegelung. Ohne Sonnenscheibe, deren Glanz kommt vom Sonnenlicht. */
  private bakeReflections(): THREE.RenderTarget {
    const generator = new THREE.PMREMGenerator(this.app.renderer);
    const scene = new THREE.Scene();
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
    const toward = positionWorld.normalize();
    // Unter dem Horizont liegt Boden, kein Himmel. Sonst spiegeln Autoflanken gleißendes Weiß.
    const { sun, skylight } = this.mood;
    const lit = (getShIrradianceAt as unknown as (n: THREE.Node, c: unknown) => THREE.Node<'vec3'>)(vec3(0, 1, 0), uniformArray(skyIrradiance(this.mood.sky, this.direction).coefficients)).max(0).mul(vec3(...skylight))
      .add(vec3(...sun.color).mul(sun.intensity * this.direction.y * REFLECTED_SUN));
    const ground = lit.mul(vec3(...GROUND_ALBEDO.toArray())).div(Math.PI);
    material.colorNode = mix(ground, this.sky.radiance(toward, false), smoothstep(-0.04, 0.01, toward.y));
    const ball = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), material);
    scene.add(ball);
    const target = generator.fromScene(scene, 0, 0.1, 100);
    ball.geometry.dispose();
    material.dispose();
    generator.dispose();
    return target as unknown as THREE.RenderTarget;
  }
}
