import type { AudioEngine, Playing } from '../audio/engine.ts';
import type { Speaker } from '../story/index.ts';
import clips from './clips.json' with { type: 'json' };

const urls = import.meta.glob<string>('./clips/*.mp3', { query: '?url', import: 'default', eager: true });
const CLIPS = new Map(clips.map(({ text, file, seconds }) => [text, { url: urls[`./clips/${file}`]!, seconds }]));
/** So schnell verstummt er, wenn etwas anderes dran ist (s). */
const HUSH = 0.15;

/** Spricht die Gedanken der Katze. Jede Aufnahme lädt erst, wenn sie dran ist. */
export class Speech implements Speaker {
  /** false: Der Spieler hat den Erzähler ausgeschaltet. */
  on = true;
  private readonly engine: AudioEngine;
  private playing: Playing | null = null;
  private turn = 0;

  constructor(engine: AudioEngine) {
    this.engine = engine;
  }

  seconds(text: string): number {
    return this.on && this.engine.running ? (CLIPS.get(text)?.seconds ?? 0) : 0;
  }

  say(text: string): number {
    this.stop();
    const clip = CLIPS.get(text);
    if (!clip || !this.seconds(text)) return 0;
    const { turn } = this;
    void this.load(clip.url).then((buffer) => {
      if (turn !== this.turn) return;
      const playing = (this.playing = this.engine.play(buffer, { bus: 'voice' }));
      this.engine.duck(true);
      playing.source.addEventListener('ended', () => {
        if (this.playing === playing) this.hush();
      });
    }, (error: unknown) => console.warn('Der Erzähler bleibt stumm:', error));
    return clip.seconds;
  }

  stop(): void {
    this.turn++;
    if (!this.playing) return;
    const { source, level } = this.playing;
    const now = this.engine.context.currentTime;
    level.setTargetAtTime(0, now, HUSH / 3);
    source.stop(now + HUSH);
    this.hush();
  }

  private hush(): void {
    this.playing = null;
    this.engine.duck(false);
  }

  private async load(url: string): Promise<AudioBuffer> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return this.engine.context.decodeAudioData(await response.arrayBuffer());
  }
}
