/** The only place that touches Web Audio: the song, the tick sounds, the small sounds of editing. */
import { PLAY, SOUND, type SoundName } from '../data/config';
import { log } from './log';

export class Audio {
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private meter: AnalyserNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private click: AudioBuffer | null = null;
  private ticks: { node: AudioBufferSourceNode; when: number }[] = [];
  /** the audio clock does not run: songs play silently on the page's clock */
  silent = false;

  /** Call from a touch: browsers start sound only then. */
  unlock(): void {
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext({ latencyHint: 'interactive' });
        this.master = this.ctx.createGain();
        this.meter = this.ctx.createAnalyser();
        this.meter.fftSize = 2048;
        this.master.connect(this.meter);
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    } catch (e) {
      log.error('audio', e);
    }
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
      while (performance.now() < until && !(ctx.state === 'running' && ctx.currentTime > from)) await new Promise(r => setTimeout(r, 15));
      this.silent = !(ctx.state === 'running' && ctx.currentTime > from);
    } else this.silent = true;
    return !this.silent;
  }

  private seen: number | null = null;
  /** During a silent playback: does the audio clock run after all? (Earphones can take seconds to wake up.) */
  awake(): boolean {
    const { ctx } = this;
    const before = this.seen;
    this.seen = ctx?.state === 'running' ? ctx.currentTime : null;
    return before !== null && this.seen !== null && this.seen > before;
  }
  /** What the phone says it needs from the audio clock to the ear, ms; 0 = it does not say. */
  get latency(): number {
    return Math.round(((this.ctx?.outputLatency ?? 0) + (this.ctx?.baseLatency ?? 0)) * 1000);
  }

  async decode(bytes: Uint8Array): Promise<AudioBuffer> {
    this.unlock();
    if (!this.ctx) throw new Error('no audio');
    return this.ctx.decodeAudioData(bytes.slice().buffer);
  }

  start(buffer: AudioBuffer, when: number, from: number): void {
    this.stop();
    if (!this.ctx || !this.master || this.silent || from >= buffer.duration) return;
    const node = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    gain.gain.value = PLAY.songGain;
    node.buffer = buffer;
    node.connect(gain).connect(this.master);
    node.start(when, from);
    this.source = node;
  }
  stop(): void {
    try {
      this.source?.stop();
    } catch { /* it had not started */ }
    this.source?.disconnect();
    this.source = null;
    this.cancelTicks();
  }

  tickAt(when: number): void {
    const { ctx, master } = this;
    if (!ctx || !master || this.silent) return;
    if (!this.click) {
      const { freq, ms, gain } = PLAY.tick;
      const n = Math.ceil((ctx.sampleRate * ms) / 1000);
      this.click = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = this.click.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.sin((2 * Math.PI * freq * i) / ctx.sampleRate) * Math.exp((-6 * i) / n) * gain;
    }
    const node = ctx.createBufferSource();
    node.buffer = this.click;
    node.connect(master);
    node.start(when);
    this.ticks = this.ticks.filter(t => t.when > ctx.currentTime - 0.1);
    this.ticks.push({ node, when });
  }
  cancelTicks(): void {
    for (const { node } of this.ticks) {
      try {
        node.stop();
      } catch { /* over already */ }
      node.disconnect();
    }
    this.ticks = [];
  }

  /** Loudest sample going out right now: tells whether there is sound at all. */
  peak(): number {
    if (!this.meter || this.silent) return 0;
    const data = new Float32Array(this.meter.fftSize);
    this.meter.getFloatTimeDomainData(data);
    let most = 0;
    for (const v of data) most = Math.max(most, Math.abs(v));
    return most;
  }

  tone(name: SoundName): void {
    const { ctx } = this;
    if (!ctx || ctx.state !== 'running') return;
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
    osc.connect(amp).connect(ctx.destination);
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
