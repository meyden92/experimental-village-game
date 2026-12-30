import * as THREE from 'three/webgpu';
import { context, diffuseColor, getShIrradianceAt, luminance, mix, normalWorld, output, positionWorld, roughness, smoothstep, vec3, vec4 } from 'three/tsl';
import { quietList } from '../core/shared.ts';
import type { App, ShadowView, System } from '../core/app.ts';
import { Sky } from './sky-dome.ts';
import { LiveSky } from './sky-table.ts';
import { GROUND_ALBEDO, SkylightField } from './skylight-field.ts';
import { FootShade } from './foot-shade.ts';
import { SunShadowNode, type CascadeSize } from './sun-shadow.ts';
import { MOODS, type Mood } from './moods.ts';
import { sunDirection } from './sun.ts';
import { setSunlight, sunlight, USUAL } from './sunlight.ts';
import { pools, wetness } from './wetness.ts';
import { quality } from '../core/quality.ts';

export { sunDirection };

/** Wie farbig das Himmelslicht auf Flächen ankommt, 0 farblos bis 1 wie der Himmel */
const SKY_TINT = 0.8;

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

/** So viele Bilder liegen mindestens zwischen zwei neuen Spiegelungen: Sie kosten mehr als alles andere, und kaum jemand sieht ihnen das Alter an. */
const REFLECTION_FRAMES = 150;

const _looking = new THREE.Vector3();

/** Sonne, Himmel und indirektes Licht. Die Bildeffekte holen sich daraus Dunstfarbe und Lichtanteile. */
export class Daylight implements System {
  /** Dieselbe Richtung wie `sunlight.direction`, sie ändert sich im laufenden Spiel. */
  readonly direction = sunlight.direction.value;
  readonly sky: Sky;
  private readonly app: App;
  private readonly sun = new THREE.DirectionalLight();
  private readonly shadow: SunShadowNode;
  private placedAt = 0;
  private readonly field: SkylightField;
  private readonly foot: FootShade;
  /** Worum der Himmel leuchtet. Nachts ist das die Sonne unter dem Horizont, während der Mond scheint. */
  private readonly source = new THREE.Vector3();
  private readonly live: LiveSky;
  private readonly mirrored: Mirrored;
  /** Indirektes Licht auf eine Fläche: rgb Bestrahlungsstärke, a sichtbarer Himmel */
  readonly irradianceAt: (position: THREE.Node<'vec3'>, normal: THREE.Node<'vec3'>) => THREE.Node<'vec4'>;
  private readonly irradianceNode: THREE.Node<'vec4'>;
  private forced = true;
  private current: Mood;
  private changes = 0;
  private mirrorAge = 0;
  private mirrorStale = false;

  constructor(app: App) {
    this.app = app;
    const { renderer, scene } = app;
    renderer.shadowMap.enabled = true;

    this.current = MOODS[app.params.mood];
    this.light(this.current);
    this.live = new LiveSky(this.current.sky, this.source);
    this.sky = new Sky(this.live.table, this.current);

    this.sun.name = 'Sonne';
    this.sun.castShadow = true;
    this.shadow = new SunShadowNode(this.sun, CASCADES, app.params.without.has('proben'));
    (this.sun.shadow as unknown as { shadowNode: THREE.Node }).shadowNode = this.shadow;

    this.field = new SkylightField(renderer, scene);
    this.foot = new FootShade(renderer, scene);
    const coefficients = quietList(this.live.coefficients);
    this.irradianceAt = (position, normal) => {
      const fromSky = (getShIrradianceAt as unknown as (n: THREE.Node, c: unknown) => THREE.Node<'vec3'>)(normal, coefficients).max(0)
        .mul(sunlight.skylight).toVar();
      // Wolken und Mehrfachstreuung nehmen dem Himmelslicht Farbe. Ohne das kippen helle Wände im Schatten ins Türkise.
      const evened = mix(vec3(luminance(fromSky)), fromSky, SKY_TINT) as unknown as THREE.Node<'vec3'>;
      return this.field.irradiance(position, normal, evened);
    };
    this.irradianceNode = this.irradianceAt(positionWorld, normalWorld).toVar('skylight');

    this.mirrored = new Mirrored(renderer, this.sky, coefficients);
    scene.environment = this.mirrored.texture;
    scene.add(this.sun, this.sun.target, this.sky.object);
    app.changed = () => this.refresh();
    app.shifted = () => this.foot.refresh();
  }

  /** Die Stimmung, die gerade gilt */
  get mood(): Mood {
    return this.current;
  }

  /** Zählt harte Wechsel des Lichts. Danach dürfen die Bildeffekte keine alten Bilder mehr einmischen. */
  get cuts(): number {
    return this.changes;
  }

  /**
   * Setzt Licht und Wetter, auch in jedem Bild. Sonne, Dunst und Farben gelten sofort; Schattenkarten, Himmel und
   * Spiegelung ziehen in kleinen Schritten nach. `cut` ist für harte Wechsel: Dann gilt alles im nächsten Bild.
   */
  apply(mood: Mood, { cut = false } = {}): void {
    this.current = mood;
    this.light(mood);
    this.live.want(mood.sky, this.source);
    this.sky.apply(mood);
    if (!cut) return;
    this.changes++;
    this.live.update(true);
    this.mirrorStale = true;
    this.mirrorAge = REFLECTION_FRAMES;
    this.refresh();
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

  /** Oberkante des Dachs über einer Stelle in der Nähe, für Regen und Schnee */
  topAt(position: THREE.Node<'vec3'>): THREE.Node<'float'> {
    return this.field.topAt(position);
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
  /** Weitere Schattenkarten, die mit denen der Sonne entstehen: die der Laternen */
  extra: { readonly view: ShadowView; plan(camera: THREE.Camera): void; draw(app: App): void } | null = null;

  beforeDraw(): void {
    const { camera, ground } = this.app;
    camera.updateMatrixWorld();
    const { against = 0 } = this.current.look;
    const intoSun = Math.max(camera.getWorldDirection(_looking).dot(this.direction), 0) ** 4;
    this.app.renderer.toneMappingExposure = USUAL * (1 - against * intoSun) * this.app.exposureGain;
    this.sky.update(camera);
    if (this.live.update()) this.mirrorStale = true;
    if (++this.mirrorAge >= REFLECTION_FRAMES && this.mirrorStale) {
      this.mirrorAge = 0;
      this.mirrorStale = false;
      this.mirrored.bake();
    }
    // Bei 60 Bildern je Sekunde müssen die Karten nicht doppelt so oft entstehen wie bei 30.
    const now = performance.now();
    const aged = this.app.params.manual ? 1 : THREE.MathUtils.clamp((now - this.placedAt) / (1000 / 30), 0.25, 1);
    this.placedAt = now;
    this.shadow.place(camera, ground, this.app.mover, this.app.driving, this.app.still, aged);
    this.foot.place(camera, ground, this.forced);
    const { extra } = this;
    extra?.plan(camera);
    const views = [...this.shadow.views, this.foot.view, ...(extra ? [extra.view] : [])];
    for (const prepare of this.app.beforeDraw) prepare(views);
    this.foot.draw();
    extra?.draw(this.app);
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
    this.live.dispose();
    this.mirrored.dispose();
  }

  private fullCoverage(rgb: THREE.Node): THREE.Node {
    return vec4(rgb as THREE.Node<'vec3'>, 1);
  }

  private light(mood: Mood): void {
    const { sun, sky: { source = sun } } = mood;
    setSunlight(mood);
    wetness.value = mood.wetness;
    pools.value = mood.pools ?? mood.wetness;
    this.source.copy(sunDirection(source.elevation, source.azimuth));
    this.sun.color.setRGB(...sun.color);
    this.sun.intensity = sun.intensity;
    this.sun.position.copy(this.direction).multiplyScalar(100);
  }
}

/** Himmel mit Wolken als vorgefilterte Spiegelung. Ohne Sonnenscheibe, deren Glanz kommt vom Sonnenlicht. */
class Mirrored {
  private readonly renderer: THREE.WebGPURenderer;
  private readonly generator: THREE.PMREMGenerator;
  private readonly scene = new THREE.Scene();
  private readonly material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  private readonly ball = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), this.material);
  private readonly target: ReturnType<THREE.PMREMGenerator['fromScene']>;

  constructor(renderer: THREE.WebGPURenderer, sky: Sky, coefficients: unknown) {
    this.renderer = renderer;
    this.generator = new THREE.PMREMGenerator(renderer);
    const toward = positionWorld.normalize();
    // Unter dem Horizont liegt Boden, kein Himmel. Sonst spiegeln Autoflanken gleißendes Weiß.
    const lit = (getShIrradianceAt as unknown as (n: THREE.Node, c: unknown) => THREE.Node<'vec3'>)(vec3(0, 1, 0), coefficients).max(0).mul(sunlight.skylight)
      .add(vec3(sunlight.color as unknown as THREE.Node<'vec3'>).mul(sunlight.direction.y.mul(REFLECTED_SUN)));
    const ground = lit.mul(vec3(...GROUND_ALBEDO.toArray())).div(Math.PI);
    this.material.colorNode = mix(ground, sky.radiance(toward, false), smoothstep(-0.04, 0.01, toward.y));
    this.scene.add(this.ball);
    this.target = this.generator.fromScene(this.scene, 0, 0.1, 100);
  }

  get texture(): THREE.Texture {
    return this.target.texture;
  }

  bake(): void {
    const { renderer } = this;
    const { toneMapping } = renderer;
    renderer.toneMapping = THREE.NoToneMapping;
    this.generator.fromScene(this.scene, 0, 0.1, 100, { renderTarget: this.target } as object);
    renderer.toneMapping = toneMapping;
  }

  dispose(): void {
    this.ball.geometry.dispose();
    this.material.dispose();
    this.generator.dispose();
    this.target.dispose();
  }
}
