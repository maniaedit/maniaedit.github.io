/**
 * One playback of a song at any rate. At 1.00x it is one node that plays the song, and nothing else happens. At other
 * rates short pieces of sound are computed here (src/core/rate/) and handed to the audio clock some time ahead, each to
 * begin on the very sample after the one before it. So a busy page does not stop the sound, no second copy of the song
 * is needed, and the song is where the clock says at any rate.
 */
import { Attacks, Stretch } from '../core/rate';
import { RATE } from '../core/numbers';
import { RATE_SOUND } from '../data/config';

interface Piece {
  node: AudioBufferSourceNode;
  /** frames of the audio clock */
  at: number;
  end: number;
}

/** what is known about a song does not change with the place or the rate */
const known = new WeakMap<AudioBuffer, Attacks>();

/**
 * Makes a little sound and throws it away. The browser compiles the calculation the first time it runs, which would
 * hold up the first change of the rate. In small turns, so that fingers are heard in between.
 */
export async function warmUp(buffer: AudioBuffer): Promise<void> {
  const { pieces, rates, pauseMs } = RATE_SOUND.warm;
  const frames = RATE_SOUND.pieceFrames;
  const sound = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const out = sound.map(() => new Float32Array(frames));
  const attacks = new Attacks(sound, buffer.sampleRate);
  let at = 0;
  for (const rate of rates) {
    const stretch = new Stretch(sound, buffer.sampleRate, at, at, 1, attacks).copy();
    stretch.change(rate / RATE.one, at);
    for (let i = 0; i < pieces; i++, at += frames) {
      await new Promise(r => setTimeout(r, pauseMs));
      stretch.render(out, at, frames);
    }
  }
}

export class SongSound {
  /** hundredths */
  private rate: number = RATE.one;
  private whole: AudioBufferSourceNode | null = null;
  private pieces: Piece[] = [];
  private stretch: Stretch | null = null;
  /** there is sound for the clock up to this frame */
  private made = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** the song is at second `from` when the clock is at `when` */
  private when = 0;
  private from = 0;
  /** the sound began, or begins, here */
  private first = 0;
  private channels: Float32Array[] = [];
  private readonly hz: number;

  constructor(private readonly ctx: BaseAudioContext, private readonly out: AudioNode, private readonly buffer: AudioBuffer) {
    this.hz = buffer.sampleRate; // that of the context: decodeAudioData sees to it
  }

  /** The song is at second `from` at second `when` of the audio clock, where the sound begins. `rate` in hundredths. */
  start(when: number, from: number, rate: number = RATE.one): void {
    this.stop();
    this.when = this.first = when;
    this.from = from;
    this.rate = rate;
    if (rate === RATE.one) this.playWhole(when, from);
    else {
      this.stretch = this.stretched(Math.round(when * this.hz), rate);
      this.made = Math.round(when * this.hz);
      this.fill(RATE_SOUND.firstSec);
    }
  }

  /** Changes the rate without a gap or a jump of the song. Returns the second of the audio clock from which it counts. */
  setRate(rate: number): number {
    const { ctx, hz } = this;
    if (rate === this.rate) return ctx.currentTime;
    for (let lead: number = RATE_SOUND.leadSec; ; lead *= 2) {
      const begun = performance.now();
      // Not before the last change, which may have been put off: two presses in one moment count from the same one.
      const soonest = this.when > this.first ? Math.round(this.when * hz) : 0;
      const at = Math.max(soonest, Math.ceil((ctx.currentTime + lead) * hz));
      const sec = at / hz;
      if (sec <= this.first) {
        // it has not begun yet, and begins at another moment now
        this.start(sec + ((this.first - sec) * this.rate) / rate, this.from, rate);
        return sec;
      }
      // The first of the new sound is made before anything is touched. Took that too long, then once more, for later.
      this.stretch ??= this.stretched(at, this.rate);
      const stretch = this.stretch.copy();
      stretch.change(rate / 100, at);
      const made: Piece[] = [];
      for (let from = at; from < at + RATE_SOUND.leastSec * hz; from += RATE_SOUND.pieceFrames) made.push(this.piece(stretch, from));
      if (performance.now() - begun > (lead - RATE_SOUND.spareSec) * 1000 && lead < RATE_SOUND.longestLeadSec) continue;

      this.stretch = stretch;
      this.from += ((sec - this.when) * this.rate) / 100;
      this.when = sec;
      this.rate = rate;
      this.whole?.stop(sec);
      this.whole = null;
      for (const p of this.pieces) {
        if (p.at >= at) drop(p.node);
        else if (p.end > at) {
          p.node.stop(sec);
          p.end = at; // once only: another stop would let it go on until then
        }
      }
      this.pieces = this.pieces.filter(p => p.at < at);
      for (const p of made) this.play(p);
      this.fill(RATE_SOUND.firstSec);
      return sec;
    }
  }

  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.whole) drop(this.whole);
    for (const p of this.pieces) drop(p.node);
    this.whole = null;
    this.pieces = [];
    this.stretch = null;
  }

  /** Seconds of sound that are ready; Infinity = all of it. */
  get ahead(): number {
    return this.whole ? Infinity : this.made / this.hz - this.ctx.currentTime;
  }

  private stretched(at: number, rate: number): Stretch {
    const { buffer } = this;
    this.channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
    let attacks = known.get(buffer);
    if (!attacks) known.set(buffer, (attacks = new Attacks(this.channels, this.hz)));
    return new Stretch(this.channels, this.hz, at, (this.from + ((at / this.hz - this.when) * rate) / 100) * this.hz, rate / 100, attacks);
  }

  private playWhole(when: number, from: number): void {
    const node = this.ctx.createBufferSource();
    node.buffer = this.buffer;
    node.connect(this.out);
    node.start(when, from);
    this.whole = node;
  }

  /** Makes the next stretch of sound, and comes back for more. */
  private readonly fill = (seconds: number = RATE_SOUND.turnSec): void => {
    const { stretch, hz, ctx } = this;
    clearTimeout(this.timer);
    if (!stretch) return;
    const now = ctx.currentTime * hz;
    this.pieces = this.pieces.filter(p => p.end > now);
    // the page stood still for longer than there was sound: on with the clock
    if (this.made < now) this.made = Math.ceil(now + RATE_SOUND.lateSec * hz);
    const begun = performance.now();
    const until = Math.min(this.made + seconds * hz, now + RATE_SOUND.aheadSec * hz);
    while (this.made < until && (this.made < now + RATE_SOUND.leastSec * hz || performance.now() - begun < RATE_SOUND.turnMs)) {
      if (this.made > stretch.end + hz * RATE_SOUND.tailSec) return;
      const plain = stretch.straight();
      if (plain && plain.at <= this.made) {
        // at 1.00x, and where the clock is: the song plays by itself again
        const from = this.made + plain.from - plain.at;
        if (from < this.buffer.length) this.playWhole(this.made / hz, from / hz);
        return;
      }
      this.play(this.piece(stretch, this.made));
    }
    this.timer = setTimeout(() => this.fill(), this.made < now + RATE_SOUND.aheadSec * hz ? 0 : RATE_SOUND.timerMs);
  };

  private piece(stretch: Stretch, at: number): Piece {
    const frames = RATE_SOUND.pieceFrames;
    const sound = this.ctx.createBuffer(this.channels.length, frames, this.hz);
    stretch.render(this.channels.map((_, c) => sound.getChannelData(c)), at, frames);
    const node = this.ctx.createBufferSource();
    node.buffer = sound;
    node.connect(this.out);
    return { node, at, end: at + frames };
  }
  private play(piece: Piece): void {
    const { node, at, end } = piece;
    const now = this.ctx.currentTime;
    const late = now - at / this.hz;
    // too late for its beginning: the rest of it, in its place
    if (late >= 0) node.start(now, Math.min(late, (end - at) / this.hz));
    else node.start(at / this.hz);
    this.pieces.push(piece);
    this.made = end;
  }
}

function drop(node: AudioBufferSourceNode): void {
  try {
    node.stop();
  } catch { /* it had not started */ }
  node.disconnect();
}
