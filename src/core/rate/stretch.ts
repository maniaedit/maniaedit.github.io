import { RATE } from '../numbers';
import { Attacks } from './attacks';

/**
 * From output frame `at` on, the song is played from frame `at + shift` at its own speed: that keeps the pitch. The
 * first `fade` frames are mixed with what played before. `alike` (0 to 1) is how much the two sounds are the same wave.
 */
export interface Join {
  at: number;
  shift: number;
  fade: number;
  alike: number;
  /** it begins with this gain, if it is louder than what played before, and has its own loudness from `full` on */
  gain: number;
  full: number;
}
type Place = Pick<Join, 'at' | 'shift' | 'alike' | 'gain'>;

/**
 * A song at another speed and its own pitch. The sound is the song itself in pieces of some 20 to 400 ms, and the
 * places between them (`joins`) are chosen so that
 *  - every attack is heard once, whole, at its moment of the clock;
 *  - two pieces go on in the same wave where they meet, as well as that can be;
 *  - between attacks the sound stays near the clock, so nothing ever adds up.
 * Frames of the output are those of the caller (the audio clock times its sample rate). The caller may ask for any
 * stretch again, and change the rate from any frame on; what lies before it does not change.
 */
export class Stretch {
  private readonly joins: Join[];
  private readonly attacks: Attacks;
  private readonly perMs: number;
  private readonly length: number;
  /** the clock: at frame `zero` the song is at `start`, and goes on by `rate` */
  private rate: number;
  /** nothing may be changed before this frame */
  private free: number;
  /** the plan is final up to here */
  private known: number;
  /** rate 1, and the sound has no distance from the clock any more */
  private straightFrom = Infinity;
  private readonly near: Coarse[] = [];
  private readonly far: Coarse[] = [];

  /** `at`: the output frame at which the song is at `start` (frames of the song, may be outside of it). */
  constructor(
    private readonly channels: readonly Float32Array[],
    sampleRate: number,
    private zero: number,
    private start: number,
    /** 1 = as fast as the song is */
    rate: number,
    attacks?: Attacks,
  ) {
    this.attacks = attacks ?? new Attacks(channels, sampleRate);
    this.perMs = sampleRate / 1000;
    this.length = channels[0]?.length ?? 0;
    this.rate = rate;
    this.free = this.known = zero;
    let shift = Math.round(start - zero);
    if (rate !== 1) {
      // an attack right after the beginning leaves no time to go over to its place: the song begins there
      const before = Math.round(RATE.beforeMs * this.perMs);
      const first = this.attacks.next(start, start + Math.round(RATE.holdMs * this.perMs), rate < 1);
      const place = first === null ? shift : first - Math.round(zero + (first - start) / rate);
      if (place > shift || this.attacks.previous(start, zero + place - before, rate < 1) === null) shift = place;
    }
    this.joins = [{ at: zero, shift, fade: 0, alike: 1, gain: 1, full: zero }];
  }

  /** Song frame of the clock at an output frame. */
  songAt(frame: number): number {
    return this.start + (frame - this.zero) * this.rate;
  }

  /** From `at` on the song goes at another rate. Everything before `at` stays as it was. */
  change(rate: number, at: number): void {
    this.start = this.songAt(at);
    this.zero = at;
    this.rate = rate;
    this.straightFrom = Infinity;
    while (this.joins.length > 1 && this.joins[this.joins.length - 1]!.at >= at) this.joins.pop();
    const last = this.joins[this.joins.length - 1]!;
    this.free = Math.max(at, last.at + last.fade);
    this.known = at;
  }

  /** Another one in the same state, to try something with. */
  copy(): Stretch {
    return Object.assign(Object.create(Stretch.prototype) as Stretch, this, { joins: [...this.joins], near: [], far: [] });
  }

  /** At rate 1: the frame from which on the song is simply played, and the song frame there. null = not yet, ask later. */
  straight(): { at: number; from: number } | null {
    return this.straightFrom <= this.known ? { at: this.straightFrom, from: this.straightFrom + this.joins[this.joins.length - 1]!.shift } : null;
  }

  /** The song is over at this frame. */
  get end(): number {
    return this.zero + (this.length - this.start) / this.rate;
  }

  /** Writes the sound of [from, from + frames) into `out`, a channel each. */
  render(out: readonly Float32Array[], from: number, frames: number): void {
    this.plan(from, from + frames);
    const { joins } = this;
    let k = joins.length - 1;
    while (k > 0 && joins[k]!.at > from) k--;
    for (let at = from; at < from + frames; k++) {
      const join = joins[k]!;
      const end = Math.min(from + frames, joins[k + 1]?.at ?? Infinity);
      const faded = Math.min(end, Math.max(at, join.at + join.fade));
      const plain = Math.min(end, Math.max(faded, join.full));
      for (let c = 0; c < out.length; c++) {
        const y = out[c]!;
        const x = this.channels[c]!;
        if (faded > at) this.fade(y, x, joins[k - 1]!, join, at, faded, from);
        for (let o = faded; o < plain; o++) y[o - from] = (x[o + join.shift] ?? 0) * gainAt(join, o);
        copy(x, plain + join.shift, y, plain - from, end - plain);
      }
      at = end;
    }
  }
  private fade(y: Float32Array, x: Float32Array, old: Join, join: Join, at: number, to: number, from: number): void {
    for (let o = at; o < to; o++) {
      const t = (o - join.at + 0.5) / join.fade;
      const b = t * t * (3 - 2 * t);
      const a = 1 - b;
      // two waves that are not the same add up to less: this keeps the loudness
      const level = 1 / Math.sqrt(a * a + b * b + 2 * join.alike * a * b);
      const was = (x[o + old.shift] ?? 0) * gainAt(old, o);
      const will = (x[o + join.shift] ?? 0) * gainAt(join, o);
      const v = (was * a + will * b) * level;
      // no louder than the song itself ever is
      const most = Math.max(1, Math.abs(was), Math.abs(will));
      y[o - from] = v > most ? most : v < -most ? -most : v;
    }
  }

  /** The joins so far, and where an attack of the song is heard: for tests and measuring. */
  get plannedJoins(): readonly Join[] {
    return this.joins;
  }

  private ms(ms: number): number {
    return Math.round(ms * this.perMs);
  }

  private plan(from: number, until: number): void {
    while (this.known < until) this.step();
    // what is long over is not asked for any more
    const keep = from - this.ms(RATE.keepMs);
    let old = 0;
    while (old + 1 < this.joins.length && this.joins[old + 1]!.at + this.joins[old + 1]!.fade < keep) old++;
    if (old) this.joins.splice(0, old);
  }

  /** Decides about the next join, or that there is none for a while. */
  private step(): void {
    const { rate, free } = this;
    const { shift } = this.joins[this.joins.length - 1]!;
    const fade = this.ms(RATE.fadeMs);
    const before = this.ms(RATE.beforeMs);
    const here = free + shift;
    const clock = this.songAt(free);
    if (Math.min(here, clock) >= this.length) {
      this.known = this.free = Infinity;
      return;
    }
    if (rate === 1) return this.toClock(shift, free, fade);

    const lead = this.ms(RATE.leadMs);
    const guard = this.ms(RATE.guardMs);
    const look = this.ms(RATE.approachMs) * Math.max(1, rate) + 2 * lead;
    const last = this.attacks.previous(here + before, here - look, rate < 1);
    const hold = this.ms(RATE.holdMs);
    if (last !== null && here < last + hold) return this.wait(last + hold - shift);
    const attack = this.attacks.next(here + before, Math.max(here, clock) + look, rate < 1);
    // how far the sound may run ahead of the clock (slow) or fall behind it (fast) before it has to jump
    const gain = Math.abs(1 - rate);
    const off = rate < 1 ? here - clock : clock - here;
    if (off > this.ms(RATE.lostMs)) {
      const back = Math.round(clock) - free;
      const best = this.best(shift, free, free, 1, fade, back - lead, back + lead);
      return this.join(best, fade, 0, Infinity);
    }
    const jumpAt = free + Math.max(0, Math.ceil((lead - off) / gain));
    const quiet = free + this.ms(RATE.approachMs);
    if (attack === null) {
      if (jumpAt > quiet) this.wait(free + (this.ms(RATE.approachMs) >> 1));
      else if (!this.jump(shift, jumpAt, fade, last, null, 0)) this.wait(free + fade); // just behind an attack
      return;
    }

    const due = Math.round(this.zero + (attack - this.start) / rate);
    const heard = attack - shift;
    const wanted = attack - due;
    if (Math.abs(heard - due) <= RATE.attackNearMs * this.perMs) return this.wait(heard + before);
    const over = Math.min(heard, due) - before; // the fade has to be over here
    // The piece before the attack begins behind the attack before it, and not too far from the clock.
    const behind = last === null ? -Infinity : last + guard;
    const earliest = Math.max(free, Math.ceil(due - Math.min(this.ms(RATE.approachMs), (2 * lead) / gain)), behind - wanted);
    const latest = Math.min(over - fade, Math.max(jumpAt, earliest) + this.ms(RATE.fillMs));
    if (earliest <= latest && earliest <= jumpAt + this.ms(RATE.fillMs)) return this.toAttack(shift, wanted, earliest, latest, fade, due);
    const room = Math.min(fade, over - free);
    if (rate < 1 && heard < due && this.jump(shift, Math.max(free, Math.min(jumpAt, over - room)), room, last, attack, wanted)) return;
    if (rate > 1 && jumpAt < over - 2 * fade && this.jump(shift, jumpAt, fade, last, attack, wanted)) return;
    // attacks close together
    if (room >= this.ms(RATE.shortFadeMs) && free + wanted >= behind) return this.toAttack(shift, wanted, over - room, over - room, room, due);
    // no room: it goes on as it is, and the next one is put right
    this.wait(Math.min(heard + before, free + fade));
  }

  private wait(until: number): void {
    this.free = Math.max(this.free + 1, until);
    this.known = this.free;
  }
  /** `loud`: from this frame on it has to have its own loudness. */
  private join(place: Place, fade: number, free: number, loud: number): void {
    const { at, gain } = place;
    const full = Math.min(loud, at + fade + Math.round((-20 * Math.log10(gain) * this.perMs) / RATE.louderDb));
    this.joins.push({ ...place, fade, full: Math.max(at, full) });
    this.free = Math.max(free, at + fade);
    this.known = this.free;
  }

  /** Back to rate 1: once, at the best place, onto the clock itself. */
  private toClock(shift: number, free: number, fade: number): void {
    const wanted = Math.round(this.start - this.zero);
    if (shift === wanted) {
      this.straightFrom = Math.min(this.straightFrom, free);
      this.known = this.free = free + this.ms(1000);
      return;
    }
    const before = this.ms(RATE.beforeMs);
    const approach = this.ms(RATE.approachMs);
    const here = free + shift;
    const slow = shift > wanted; // it came from a slow rate: something will be repeated
    const last = this.attacks.previous(here + before, here - approach, slow);
    if (last !== null && here < last + this.ms(RATE.holdMs)) return this.wait(last + this.ms(RATE.holdMs) - shift);
    const first = Math.max(free, last === null ? free : last + this.ms(RATE.guardMs) - wanted);
    const attack = this.attacks.next(here + before, first + Math.max(shift, wanted) + approach, slow);
    const over = attack === null ? first + approach : attack - Math.max(shift, wanted) - before;
    const short = Math.min(fade, over - first);
    if (short < this.ms(RATE.shortFadeMs) && attack !== null && free < this.zero + 4 * approach) return this.wait(attack - shift + before);
    const length = Math.max(short, this.ms(RATE.shortFadeMs));
    this.join(this.best(shift, first, Math.max(first, over - length), RATE.approachTries, length, wanted, wanted), length, 0, attack === null ? Infinity : over);
  }

  /** Goes over to the piece that brings an attack at its moment. */
  private toAttack(shift: number, wanted: number, earliest: number, latest: number, fade: number, due: number): void {
    const slack = this.ms(RATE.attackSlackMs);
    const before = this.ms(RATE.beforeMs);
    const attack = wanted + due;
    const best = this.best(shift, earliest, latest, RATE.approachTries, fade, wanted - slack, wanted + slack, wanted);
    this.join(best, fade, due + slack + before, attack - best.shift - before);
  }

  /** Away from attacks: back (slow) or forward (fast) to where the wave is the same. False = there is no room for that. */
  private jump(shift: number, at: number, fade: number, last: number | null, attack: number | null, wanted: number): boolean {
    const least = this.ms(RATE.jumpMs.min);
    let most = this.ms(RATE.jumpMs.max);
    if (this.rate < 1 && last !== null) most = Math.min(most, at + shift - last - this.ms(RATE.guardMs));
    if (this.rate > 1 && attack !== null) most = Math.min(most, wanted - shift);
    const short = Math.min(fade, most >> 1); // a jump has to gain more time than its fade takes
    if (short < this.ms(RATE.shortFadeMs)) return false;
    const first = this.rate < 1 && last !== null ? at : Math.max(this.free, at - this.ms(RATE.fadeMs));
    const jumps = [Math.min(most, Math.max(least, Math.round(short * 1.5))), most] as const;
    const [low, high] = this.rate < 1 ? [shift - jumps[1], shift - jumps[0]] : [shift + jumps[0], shift + jumps[1]];
    // A repeat waits for the best place for it. A soft note that began just now and was not found makes a bad one: it
    // would be struck twice.
    const over = attack === null ? Infinity : attack - Math.max(shift, wanted) - this.ms(RATE.beforeMs) - short;
    const latest = this.rate < 1 ? Math.max(at, Math.min(at + this.ms(RATE.repeatLateMs), over)) : at;
    const best = this.best(shift, first, latest, this.rate < 1 ? RATE.repeatTries : RATE.fillTries, short, low, high);
    this.join(best, short, 0, attack === null ? Infinity : attack - best.shift - this.ms(RATE.beforeMs));
    return true;
  }

  /**
   * The best place to go over from `shift` to one of [low, high], starting somewhere in [first, last]. First at every
   * eighth sample with an eighth of the sound, then exactly around the winner. All channels move together.
   */
  private best(shift: number, first: number, last: number, tries: number, fade: number, low: number, high: number, wanted?: number): Place {
    const step = RATE.coarse;
    const context = this.ms(RATE.contextMs);
    const n = Math.ceil((fade + context) / step);
    const lags = Math.floor((high - low) / step) + 1;
    const room = Math.floor((last - first) / step);
    const places = Math.min(tries, Math.floor((room * step) / this.ms(2)) + 1);
    const start = last - room * step; // so that the last place is one of them
    const old = this.channels.map((x, c) => coarse(x, start - context + shift, room + n, step, this.near, c));
    const next = this.channels.map((x, c) => coarse(x, start - context + low, room + n + lags, step, this.far, c));
    const span = (sums: Float64Array, at: number): number => sums[at + n]! - sums[at]!;
    let top = { at: last, shift: wanted ?? low, score: -Infinity };
    for (let p = 0; p < places; p++) {
      const at = places === 1 ? room : Math.round((room * p) / (places - 1));
      let aa = 0;
      let edgeA = 0;
      for (const o of old) {
        aa += span(o.energy, at);
        edgeA += span(o.edges, at);
      }
      for (let lag = 0; lag < lags; lag++) {
        let ab = 0;
        let bb = 0;
        let edgeB = 0;
        for (let c = 0; c < old.length; c++) {
          const a = old[c]!.sound;
          const { sound: b, energy, edges } = next[c]!;
          for (let i = at, j = at + lag, end = at + n; i < end; i++, j++) ab += a[i]! * b[j]!;
          bb += span(energy, at + lag);
          edgeB += span(edges, at + lag);
        }
        const to = low + lag * step;
        const score = this.score(ab, aa, bb, to, wanted) - RATE.louderCost * louder(edgeA, edgeB, aa * step * RATE.edgeShare + 1e-9);
        if (score > top.score) top = { at: start + at * step, shift: to, score };
      }
    }
    // exactly
    const was = gainAt(this.joins[this.joins.length - 1]!, top.at);
    let found = { at: top.at, shift: top.shift, alike: 0, gain: 1, score: -Infinity };
    const from = Math.max(low, top.shift - step + 1);
    const to = Math.min(high, top.shift + step - 1);
    for (let s = from; s <= to; s++) {
      let ab = 0, aa = 0, bb = 0;
      for (const x of this.channels) {
        for (let i = top.at - context; i < top.at + fade; i++) {
          const a = x[i + shift] ?? 0;
          const b = x[i + s] ?? 0;
          ab += a * b;
          aa += a * a;
          bb += b * b;
        }
      }
      const score = this.score(ab, aa, bb, s, wanted);
      if (score > found.score) {
        const alike = aa && bb ? Math.max(0, ab / Math.sqrt(aa * bb)) : 1;
        found = { at: top.at, shift: s, alike, gain: Math.min(1, was * Math.sqrt((aa + 1e-6) / (bb + 1e-6))), score };
      }
    }
    return { at: found.at, shift: found.shift, alike: found.alike, gain: found.gain > RATE.sameGain ? 1 : Math.max(RATE.leastGain, found.gain) };
  }
  private score(ab: number, aa: number, bb: number, to: number, wanted: number | undefined): number {
    const nothing = 1e-9;
    let score = ab / Math.sqrt((aa + nothing) * (bb + nothing));
    score -= RATE.louderCost * louder(aa, bb, nothing);
    score -= RATE.loudCost * 10 * Math.log10(aa + bb + nothing);
    if (wanted !== undefined) score -= (RATE.attackSlackCost * Math.abs(to - wanted)) / this.ms(RATE.attackSlackMs);
    return score;
  }
}

function gainAt(join: Join, frame: number): number {
  return frame >= join.full ? 1 : join.gain + ((1 - join.gain) * Math.max(0, frame - join.at)) / (join.full - join.at);
}
/** Copies n samples; outside of the song there is silence. */
function copy(x: Float32Array, from: number, y: Float32Array, to: number, n: number): void {
  if (n <= 0) return;
  const skip = Math.min(n, Math.max(0, -from));
  const have = Math.max(0, Math.min(n, x.length - from) - skip);
  if (skip) y.fill(0, to, to + skip);
  if (have) y.set(x.subarray(from + skip, from + skip + have), to + skip);
  if (skip + have < n) y.fill(0, to + skip + have, to + n);
}
/** dB by which b is louder than a, but for the first few. */
function louder(a: number, b: number, nothing: number): number {
  return Math.max(0, 10 * Math.log10((b + nothing) / (a + nothing)) - RATE.freeDb);
}
interface Coarse {
  /** means of `step` samples */
  sound: Float32Array;
  /** running sums of their squares, behind a first 0 */
  energy: Float64Array;
  /** the same of the steps from sample to sample: the high sounds */
  edges: Float64Array;
}
function coarse(x: Float32Array, from: number, n: number, step: number, room: Coarse[], channel: number): Coarse {
  let out = room[channel];
  if (!out || out.sound.length < n) room[channel] = out = { sound: new Float32Array(n), energy: new Float64Array(n + 1), edges: new Float64Array(n + 1) };
  const { sound, energy, edges } = out;
  let high = 0;
  let all = 0;
  for (let i = 0, k = from, before = x[from - 1] ?? 0; i < n; i++) {
    let sum = 0;
    for (let e = k + step; k < e; k++) {
      const v = x[k] ?? 0;
      sum += v;
      high += (v - before) * (v - before);
      before = v;
    }
    const mean = sum / step;
    sound[i] = mean;
    energy[i + 1] = all += mean * mean;
    edges[i + 1] = high;
  }
  return out;
}
