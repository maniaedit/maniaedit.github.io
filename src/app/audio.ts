/** The only place that touches Web Audio: the song, the tick sounds, the small sounds of editing. */
import { RATE } from '../core/numbers';
import { PLAY, SOUND, SOUND_OUT, type SoundName, WAIT } from '../data/config';
import { gainOf, limiterCurve, Steady } from './levels';
import { log } from './log';
import { prefs, type Volume } from './prefs';
import { SongSound } from './song-sound';

const pause = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

/**
 * song -> music --+
 *                 +-> limiter -> master -> phone
 * ticks, tones -> effect
 */
interface Out {
  music: GainNode;
  effect: GainNode;
  master: GainNode;
  meter: AnalyserNode;
}

export class Audio {
  ctx: AudioContext | null = null;
  private out: Out | null = null;
  private song: SongSound | null = null;
  private click: AudioBuffer | null = null;
  private ticks: { node: AudioBufferSourceNode; when: number }[] = [];
  /** the audio clock does not run: songs play silently on the page's clock */
  silent = false;
  /** a chart is open and the page is on the screen: the phone's output stays awake */
  private held = false;
  private tone20: OscillatorNode | null = null;
  /** when the audio clock last began to run (page clock), and whether it runs */
  private runsFrom: number | null = null;
  private readonly steady = new Steady();

  /** A chart was opened (true), or it was closed or the page went out of sight (false). */
  hold(on: boolean): void {
    this.held = on;
    if (on) return this.unlock();
    this.tone20?.stop();
    this.tone20?.disconnect();
    this.tone20 = null;
    if (this.ctx?.state === 'running') this.ctx.suspend().catch(() => {});
  }

  /** Call from a touch: browsers start sound only then. */
  unlock(): void {
    if (!this.held) return;
    try {
      this.ctx ??= this.build();
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      if (!this.tone20) this.keepAwake(this.ctx);
    } catch (e) {
      log.error('audio', e);
    }
  }

  private build(): AudioContext {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    const music = ctx.createGain();
    const effect = ctx.createGain();
    const master = ctx.createGain();
    const before = ctx.createGain();
    const limiter = ctx.createWaveShaper();
    before.gain.value = 1 / SOUND_OUT.range;
    limiter.curve = limiterCurve();
    music.connect(before);
    effect.connect(before);
    before.connect(limiter).connect(master).connect(ctx.destination);
    // The output of this one has to stay unconnected: such a graph is one that Chrome does not put to sleep after 30 s
    // of exact silence. (If it did, the song would start late.)
    const meter = ctx.createAnalyser();
    meter.fftSize = 2048;
    master.connect(meter);
    this.out = { music, effect, master, meter };
    for (const v of ['master', 'music', 'effect'] as const) this.out[v].gain.value = this.gain(v);
    ctx.addEventListener('statechange', () => {
      this.runsFrom = ctx.state === 'running' ? performance.now() : null;
      this.steady.reset();
      // opened or closed while it was still on its way
      if (ctx.state === 'suspended' && this.held) ctx.resume().catch(() => {});
      if (ctx.state === 'running' && !this.held) ctx.suspend().catch(() => {});
    });
    return ctx;
  }
  private keepAwake(ctx: AudioContext): void {
    const { hz, gain } = SOUND_OUT.awake;
    this.tone20 = ctx.createOscillator();
    this.tone20.frequency.value = hz;
    const quiet = ctx.createGain();
    quiet.gain.value = gain;
    this.tone20.connect(quiet).connect(ctx.destination); // past the volumes: Master 0 must not let it fall asleep
    this.tone20.start();
  }

  private gain(v: Volume): number {
    return gainOf(prefs[v]) * (v === 'music' ? SOUND_OUT.songGain : 1);
  }
  /** After a change of prefs. */
  setVolume(v: Volume): void {
    const { ctx, out } = this;
    if (!ctx || !out) return;
    // It goes on from the value it really has then. (`gain.value` is an older one: to set it first would crackle.)
    out[v].gain.setTargetAtTime(this.gain(v), ctx.currentTime, SOUND_OUT.glideSec);
  }

  /** Seconds of the clock the song runs on. */
  now(): number {
    return this.ctx && !this.silent ? this.ctx.currentTime : performance.now() / 1000;
  }

  /** Waits until the audio clock really runs; false = no sound here. */
  async ready(): Promise<boolean> {
    this.unlock();
    const { ctx } = this;
    if (ctx) {
      const until = performance.now() + PLAY.startWaitMs;
      const from = ctx.currentTime;
      while (performance.now() < until && !(ctx.state === 'running' && ctx.currentTime > from)) await pause(15);
      this.silent = !(ctx.state === 'running' && ctx.currentTime > from);
    } else this.silent = true;
    return !this.silent;
  }
  /** How long the audio clock has been running, ms; 0 = it does not. */
  get awakeMs(): number {
    return this.runsFrom === null ? 0 : performance.now() - this.runsFrom;
  }
  /** After a cold start the first sound may come late: waits until the phone's report about its delay stands still. */
  async settled(): Promise<void> {
    const until = performance.now() + WAIT.coldMaxMs;
    while (!this.silent && this.awakeMs < WAIT.coldMs && performance.now() < until && !this.look()) await pause(50);
  }

  private seen: number | null = null;
  /** During a silent playback: does the audio clock run after all? (Earphones can take seconds to wake up.) */
  awake(): boolean {
    const { ctx } = this;
    const before = this.seen;
    this.seen = ctx?.state === 'running' ? ctx.currentTime : null;
    return before !== null && this.seen !== null && this.seen > before;
  }

  /** What the phone says it needs from the audio clock to the ear, and the length of its buffer, ms. 0 = it does not say. */
  get reported(): { output: number; base: number } {
    const ms = (sec: number | undefined): number => Math.round((sec || 0) * 1000);
    return { output: ms(this.ctx?.outputLatency), base: ms(this.ctx?.baseLatency) };
  }
  /** Reads the report; true when it stands still. */
  look(): boolean {
    return this.steady.add(performance.now(), this.ctx?.state === 'running' ? this.reported.output : 0);
  }

  async decode(bytes: Uint8Array): Promise<AudioBuffer> {
    if (!this.ctx) throw new Error('no audio');
    return this.ctx.decodeAudioData(bytes.slice().buffer);
  }

  /** The song is at second `from` at second `when` of `now()`. `rate` in hundredths: 75 is 0.75x, with the same pitch. */
  start(buffer: AudioBuffer, when: number, from: number, rate: number = RATE.one): void {
    this.stop();
    if (!this.ctx || !this.out || this.silent || from >= buffer.duration) return;
    this.song = new SongSound(this.ctx, this.out.music, buffer);
    this.song.start(when, from, rate);
  }
  /**
   * Another rate for the song that plays, without a gap. Returns the second of `now()` from which it counts: a moment
   * later than now, or now if no song plays. Ticks that are due after it have to be taken back: `cancelTicks(second)`.
   */
  setRate(rate: number): number {
    return this.song?.setRate(rate) ?? this.now();
  }
  stop(): void {
    this.song?.stop();
    this.song = null;
    this.cancelTicks();
  }

  tickAt(when: number): void {
    const { ctx, out } = this;
    if (!ctx || !out || this.silent) return;
    if (!this.click) {
      const { freq, ms, gain } = PLAY.tick;
      const n = Math.ceil((ctx.sampleRate * ms) / 1000);
      this.click = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = this.click.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.sin((2 * Math.PI * freq * i) / ctx.sampleRate) * Math.exp((-6 * i) / n) * gain;
    }
    const node = ctx.createBufferSource();
    node.buffer = this.click;
    node.connect(out.effect);
    node.start(when);
    this.ticks = this.ticks.filter(t => t.when > ctx.currentTime - 0.1);
    this.ticks.push({ node, when });
  }
  /** Takes back the ticks that are due at `from` or later. */
  cancelTicks(from = -Infinity): void {
    for (const { node, when } of this.ticks) {
      if (when < from) continue;
      try {
        node.stop();
      } catch { /* over already */ }
      node.disconnect();
    }
    this.ticks = this.ticks.filter(t => t.when < from);
  }

  /** Loudest sample going out right now: tells whether there is sound at all. */
  peak(): number {
    if (!this.out || this.silent) return 0;
    const { meter } = this.out;
    const data = new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(data);
    let most = 0;
    for (const v of data) most = Math.max(most, Math.abs(v));
    return most;
  }

  tone(name: SoundName): void {
    const { ctx, out } = this;
    if (!ctx || !out || ctx.state !== 'running') return;
    const d: { f: number; f2?: number; ms: number; type: OscillatorType; gain: number } = SOUND[name];
    const t = ctx.currentTime;
    const end = t + d.ms / 1000;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = d.type;
    osc.frequency.setValueAtTime(d.f, t);
    if (d.f2) osc.frequency.exponentialRampToValueAtTime(d.f2, end);
    amp.gain.setValueAtTime(d.gain, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(amp).connect(out.effect);
    osc.start(t);
    osc.stop(end + 0.02);
  }
}

export const audio = new Audio();

/** mp3, ogg, wav ... by content; names lie. */
export function soundType(b: Uint8Array): string {
  const tag = (at: number, s: string): boolean => [...s].every((c, i) => b[at + i] === c.charCodeAt(0));
  if (tag(0, 'OggS')) return tag(28, 'OpusHead') ? 'opus' : 'ogg';
  if (tag(0, 'RIFF')) return 'wav';
  if (tag(0, 'fLaC')) return 'flac';
  if (tag(4, 'ftyp')) return 'mp4';
  if (tag(0, 'ID3')) return `mp3+id3 ${mp3Header(b)}`;
  if (b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0) return `mp3 ${mp3Header(b)}`;
  return '?';
}

/**
 * What the first frame of an mp3 says about its silent beginning. 'gapless': the length of it is written there, and
 * the browser cuts it off. Without that the sound comes later than in the source, by about 25 ms.
 */
function mp3Header(b: Uint8Array): 'gapless' | 'xing' | 'vbri' | 'no-header' | '?' {
  let at = 0;
  if (b[0] === 0x49) at = 10 + ((b[6]! << 21) | (b[7]! << 14) | (b[8]! << 7) | b[9]!) + (b[5]! & 0x10 ? 10 : 0);
  const end = Math.min(b.length - 160, at + 65_536); // some writers leave zeros behind the tag
  while (at < end && !(b[at] === 0xff && (b[at + 1]! & 0xe0) === 0xe0)) at++;
  if (at >= end) return '?';
  const mpeg1 = (b[at + 1]! & 0x18) === 0x18;
  const mono = b[at + 3]! >> 6 === 3;
  const info = at + 4 + (mpeg1 ? (mono ? 17 : 32) : mono ? 9 : 17);
  const word = (i: number): string => String.fromCharCode(...b.subarray(i, i + 4));
  if (word(at + 36) === 'VBRI') return 'vbri';
  if (word(info) !== 'Xing' && word(info) !== 'Info') return 'no-header';
  const flags = b[info + 7]!;
  const encoder = info + 8 + (flags & 1 ? 4 : 0) + (flags & 2 ? 4 : 0) + (flags & 4 ? 100 : 0) + (flags & 8 ? 4 : 0);
  return b[encoder] ? 'gapless' : 'xing';
}
