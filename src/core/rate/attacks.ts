import { ATTACK } from '../numbers';

/**
 * Where something is struck in a song, in samples. It is looked for only around the places asked for, a block at a
 * time, and a block always gives the same answer, so it does not matter from where the song is played.
 *
 * `slow`: for a rate below 1, where parts of the song are repeated. Weaker attacks count there too: one that is missed
 * is struck twice, and one that is none does no harm. At a fast rate many close together would push each other out.
 */
export class Attacks {
  private readonly blocks = { slow: new Map<number, number[]>(), fast: new Map<number, number[]>() };
  private readonly size: number;
  /** an attack may lie this much before the block that found it */
  private readonly soft: number;
  private readonly length: number;

  constructor(private readonly channels: readonly Float32Array[], private readonly sampleRate: number) {
    this.length = channels[0]?.length ?? 0;
    this.size = Math.round((ATTACK.blockMs / 1000) * sampleRate);
    this.soft = Math.ceil((ATTACK.softMs / 1000) * sampleRate);
  }

  private block(index: number, slow: boolean): number[] {
    if (index < 0 || index * this.size >= this.length) return [];
    const blocks = slow ? this.blocks.slow : this.blocks.fast;
    let found = blocks.get(index);
    if (!found) blocks.set(index, (found = this.look(index * this.size, (index + 1) * this.size, slow ? ATTACK.slowShare : 1)));
    return found;
  }

  /** The first attack at or after `from`, no later than `to`; null = none. */
  next(from: number, to: number, slow = false): number | null {
    const last = Math.floor((Math.min(to, this.length) + this.soft) / this.size);
    for (let i = Math.max(0, Math.floor(from / this.size)); i <= last; i++) {
      for (const a of this.block(i, slow)) if (a >= from) return a <= to ? a : null;
    }
    return null;
  }
  /** The last attack before `to`, no earlier than `from`; null = none. */
  previous(to: number, from: number, slow = false): number | null {
    const first = Math.max(0, Math.floor(from / this.size));
    for (let i = Math.floor((Math.min(to, this.length) + this.soft) / this.size); i >= first; i--) {
      const list = this.block(i, slow);
      for (let k = list.length - 1; k >= 0; k--) if (list[k]! < to) return list[k]! >= from ? list[k]! : null;
    }
    return null;
  }

  /** `share` of the usual rise is enough. */
  private look(from: number, to: number, share: number): number[] {
    const perMs = this.sampleRate / 1000;
    const step = Math.max(1, Math.round(ATTACK.stepMs * perMs));
    const inSteps = (ms: number): number => Math.max(1, Math.round((ms * perMs) / step));
    const margin = inSteps(ATTACK.marginMs);
    const start = from - margin * step;
    const steps = Math.ceil((to - from) / step) + 2 * margin;
    const sums = this.energies(start, steps, step);
    const now = ATTACK.nowMs.map(inSteps);
    const longest = Math.max(...now);
    const past = inSteps(ATTACK.pastMs);
    const apart = inSteps(ATTACK.apartMs);
    const coarse = inSteps(1);
    const recent = inSteps(ATTACK.recentMs);

    const before = (b: number, i: number, past: number, nothing: number): number => {
      const s = sums[b]!;
      const w = now[b]!;
      let most = 0;
      for (let k = i; k - w >= i - past; k -= Math.max(1, w >> 1)) most = Math.max(most, s[k]! - s[k - w]!);
      return most / w + nothing;
    };
    const noise = (i: number, share: number): number => {
      let all = 0;
      for (const s of sums) all += s[i + longest]! - s[i - past]!;
      return (all / (longest + past)) * share + ATTACK.silence * step;
    };
    /** how much louder it is from step i on than before, as a share of what makes an attack */
    const rise = (i: number, bands?: { b: number; r: number }[]): number => {
      const nothing = noise(i, ATTACK.shareOfAll);
      const little = noise(i, ATTACK.suddenShare);
      let most = 0;
      for (let b = 0; b < sums.length; b++) {
        const s = sums[b]!;
        const here = (s[i + now[b]!]! - s[i]!) / now[b]! + nothing;
        let r = (10 * Math.log10(here / before(b, i, past, nothing))) / (ATTACK.riseDb[b]! * share);
        // high and sudden: heard although something louder is still dying away
        if (b >= ATTACK.suddenFrom) r = Math.max(r, (10 * Math.log10((here + little) / (before(b, i, recent, nothing) + little))) / ATTACK.suddenDb);
        most = Math.max(most, r);
        if (r >= 1) bands?.push({ b, r });
      }
      return most;
    };
    /** a soft one began earlier: back to where its band is hardly louder than before */
    const began = (b: number, i: number): number => {
      const s = sums[b]!;
      const w = Math.min(now[b]!, coarse * (b ? 1 : 4));
      const back = i - inSteps(ATTACK.softMs);
      const enough = before(b, back, recent, noise(i, ATTACK.shareOfAll)) * 10 ** (ATTACK.beginDb / 10);
      const level = (k: number): number => (s[k + w]! - s[k]!) / w;
      let at = i;
      while (at > back && (level(at - 1) > enough || level(at - 1) < level(at) * ATTACK.climb)) at--;
      return Math.min(i, at + w);
    };
    const first = margin - apart - coarse;
    const last = steps - margin + apart + coarse;
    const rises = new Float64Array(steps);
    for (let i = first; i <= last; i += coarse) rises[i] = rise(i);
    for (let i = first; i <= last; i += coarse) {
      if (rises[i]! < 0.8) continue;
      for (let k = Math.max(first, i - coarse + 1); k < Math.min(last, i + coarse); k++) rises[k] ||= rise(k);
    }
    const out: number[] = [];
    for (let i = margin; i < steps - margin; i++) {
      const here = rises[i]!;
      if (here < 1) continue;
      let top = true;
      for (let k = i - apart; top && k <= i + apart; k++) top = k < i ? rises[k]! < here : rises[k]! <= here;
      if (!top) continue;
      const all: { b: number; r: number }[] = [];
      rise(i, all);
      const clear = all.filter(({ r }) => r >= here * ATTACK.clearShare); // the others may be a chord that swells by itself
      if (clear.length > 1 && !clear[0]!.b) clear.shift(); // the lowest one is slow to tell
      out.push(start + Math.min(...clear.map(({ b }) => began(b, i))) * step);
    }
    return out;
  }

  /** Running sums of the energy of each band, in steps; all channels together. */
  private energies(start: number, steps: number, step: number): Float64Array[] {
    const splits = ATTACK.splitHz;
    const sums = Array.from({ length: splits.length + 1 }, () => new Float64Array(steps + 1));
    const warm = Math.round((ATTACK.warmMs / 1000) * this.sampleRate);
    const hum = 1e-15; // numbers that die away toward 0 without end are slow to reckon with
    const low = new Float32Array(steps * step); // what the split before let through
    for (const x of this.channels) {
      low.fill(0);
      for (let b = 0; b <= splits.length; b++) {
        const k = b < splits.length ? 1 - Math.exp((-2 * Math.PI * splits[b]!) / this.sampleRate) : 1;
        const s = sums[b]!;
        let p = 0;
        let q = 0;
        for (let i = Math.max(0, start - warm); i < Math.min(start, this.length); i++) q += k * ((p += k * (x[i]! + hum - p)) - q);
        for (let n = 0, j = 0; n < steps; n++) {
          let e = 0;
          const end = Math.min((n + 1) * step, this.length - start);
          for (j = Math.max(j, -start); j < end; j++) {
            q += k * ((p += k * (x[start + j]! + hum - p)) - q);
            const v = q - low[j]!;
            low[j] = q;
            e += v * v;
          }
          s[n + 1]! += e;
        }
      }
    }
    for (const s of sums) for (let n = 0; n < steps; n++) s[n + 1]! += s[n]!;
    return sums;
  }
}
