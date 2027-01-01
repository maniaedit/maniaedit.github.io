import { describe, expect, it } from 'vitest';
import { Attacks, type Join, Stretch } from '.';

const HZ = 48000;
const ms = (n: number): number => (n * HZ) / 1000;
/** always the same "random" numbers */
function dice(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}
/** Drum-like strokes, 16ths of 180 BPM, over a chord and a bass. */
function band(seconds: number, loud = 1): { sound: Float32Array; at: number[] } {
  const sound = new Float32Array(HZ * seconds);
  const roll = dice(7);
  const at: number[] = [];
  for (let i = 0; i < sound.length; i++) for (const f of [110, 277.18, 329.63]) sound[i]! += 0.04 * Math.sin((2 * Math.PI * f * i) / HZ);
  for (let t = 0.1, k = 0; t < seconds - 0.2; t += 1 / 12, k++) {
    const a = Math.round(t * HZ);
    at.push(a);
    for (let i = 0; i < ms(60); i++) {
      const s = i / HZ;
      const v = k % 4 ? (roll() - 0.5) * Math.exp(-s * 120) : Math.sin(2 * Math.PI * (60 * s + 1.5 * (1 - Math.exp(-s * 45)))) * Math.exp(-s * 40) + (roll() - 0.5) * 0.4 * Math.exp(-s * 600);
      sound[a + i]! += 0.6 * loud * v * Math.min(1, (i + 1) / 20);
    }
  }
  return { sound, at };
}
function sine(seconds: number, hz = 440): Float32Array {
  return Float32Array.from({ length: HZ * seconds }, (_, i) => 0.4 * Math.sin((2 * Math.PI * hz * i) / HZ));
}
/** Renders [from, to) in pieces, and collects the joins. */
function play(st: Stretch, channels: number, from: number, to: number, piece = 2048, joins = new Map<number, Join>()): { out: Float32Array[]; joins: Join[] } {
  const out = Array.from({ length: channels }, () => new Float32Array(to - from));
  for (let f = from; f < to; f += piece) {
    const n = Math.min(piece, to - f);
    st.render(out.map(o => o.subarray(f - from, f - from + n)), f, n);
    for (const j of st.plannedJoins) joins.set(j.at, j);
  }
  return { out, joins: [...joins.values()].sort((a, b) => a.at - b.at) };
}
/** The output frames at which a moment of the song is heard, at more than a third of its loudness. */
function heard(joins: readonly Join[], song: number, until: number): number[] {
  const rising = (t: number): number => t * t * (3 - 2 * t);
  return joins.flatMap((j, k) => {
    const at = song - j.shift;
    const next = joins[k + 1];
    if (at < j.at || at >= (next ? next.at + next.fade : until)) return [];
    const into = at < j.at + j.fade ? rising((at - j.at) / j.fade) : 1;
    const out = next && at >= next.at ? 1 - rising((at - next.at) / next.fade) : 1;
    return Math.min(into, out) > 0.33 ? [at] : [];
  });
}
/** Largest second difference: a click is far above that of the sound itself. */
function roughest(x: Float32Array): number {
  let most = 0;
  for (let i = 2; i < x.length; i++) most = Math.max(most, Math.abs(x[i]! - 2 * x[i - 1]! + x[i - 2]!));
  return most;
}
const rms = (x: Float32Array): number => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

describe('attacks', () => {
  const { sound, at } = band(6);

  it('finds every stroke, close to its beginning, and nothing else', () => {
    const attacks = new Attacks([sound], HZ);
    const found: number[] = [];
    for (let a: number | null = attacks.next(ms(50), sound.length); a !== null; a = attacks.next(a + 1, sound.length)) found.push(a);
    expect(found).toHaveLength(at.length);
    found.forEach((a, i) => expect(Math.abs(a - at[i]!)).toBeLessThan(ms(2)));
  });

  it('gives the same answer from wherever it is asked', () => {
    const forward = new Attacks([sound], HZ);
    const first = at.map(a => forward.next(a - ms(20), a + ms(20)));
    const back = new Attacks([sound], HZ);
    expect([...at].reverse().map(a => back.previous(a + ms(20), a - ms(20))).reverse()).toEqual(first);
  });

  it('has nothing to say about silence, a held tone and places outside', () => {
    expect(new Attacks([new Float32Array(HZ)], HZ).next(0, HZ)).toBeNull();
    expect(new Attacks([sine(2)], HZ).next(ms(50), 2 * HZ)).toBeNull();
    const attacks = new Attacks([sound], HZ);
    expect(attacks.next(-9 * HZ, -HZ)).toBeNull();
    expect(attacks.next(sound.length, sound.length + HZ)).toBeNull();
    expect(attacks.previous(0, -HZ)).toBeNull();
    expect(new Attacks([], HZ).next(0, HZ)).toBeNull();
  });
});

describe('a song at another rate', () => {
  const song = band(8);
  const attacks = new Attacks([song.sound], HZ);

  for (const rate of [0.25, 0.5, 0.75, 0.95, 1.05, 1.5, 2]) {
    it(`plays every stroke once and in its place at ${rate}x`, () => {
      const until = Math.floor(song.sound.length / rate);
      const { joins } = play(new Stretch([song.sound], HZ, 0, 0, rate, attacks), 1, 0, until);
      const off = song.at.map(a => {
        const times = heard(joins, a, until);
        expect(times).toHaveLength(1);
        return Math.abs(times[0]! - a / rate);
      });
      off.sort((a, b) => a - b);
      expect(off[Math.floor(off.length * 0.95)]).toBeLessThan(ms(5));
      expect(off.at(-1)).toBeLessThan(ms(12));
    });
  }

  it('strikes few notes of a melody twice, though none is louder than the one before', () => {
    const roll = dice(5);
    const sound = new Float32Array(10 * HZ);
    const notes: { at: number; own: Float32Array }[] = [];
    for (let t = 0.5; t < 9.5; t += 0.0862) { // plucked 16ths of 174 BPM
      const hz = 440 * 2 ** (([60, 62, 64, 67, 69, 72, 74, 76, 79][Math.floor(roll() * 9)]! - 69) / 12);
      const at = Math.round(t * HZ);
      const own = Float32Array.from({ length: ms(400) }, (_, i) => {
        let v = 0;
        for (let h = 1; h <= 10; h++) v += Math.sin((2 * Math.PI * hz * h * i) / HZ + h) / h;
        return 0.15 * v * Math.min(1, i / ms(2)) * Math.exp((-6 * i) / HZ) * Math.min(1, (ms(400) - i) / ms(4));
      });
      for (let i = 0; i < own.length && at + i < sound.length; i++) sound[at + i]! += own[i]!;
      notes.push({ at, own });
    }
    const found = new Attacks([sound], HZ);
    const share = (rate: number): number => {
      const { joins } = play(new Stretch([sound], HZ, 0, 0, rate, found), 1, 0, Math.floor((9.6 * HZ) / rate));
      const twice = notes.filter(({ at, own }) => {
        // how loud this note alone is, ms by ms, where the joins put it
        const level: number[] = [];
        for (let o = Math.round(at / rate - ms(60)); o < at / rate + ms(60 / rate); o += ms(1)) {
          let e = 0;
          for (let i = 0; i < ms(5); i += 4) {
            const k = joins.findLastIndex(j => j.at <= o + i);
            const { at: from, fade, shift } = joins[Math.max(0, k)]!;
            const w = k > 0 && o + i < from + fade ? (o + i - from) / fade : 1;
            const y = w * (own[o + i + shift - at] ?? 0) + (w < 1 ? (1 - w) * (own[o + i + joins[k - 1]!.shift - at] ?? 0) : 0);
            e += y * y;
          }
          level.push(Math.sqrt(e));
        }
        const top = Math.max(...level);
        let high = 0;
        let low = Infinity;
        for (const v of level) {
          if (v > top * 0.35) high = Math.max(high, v);
          if (v < high * 0.4) low = Math.min(low, v);
          if (v > low * 2.5 && v > top * 0.5) return true;
        }
        return false;
      });
      return twice.length / notes.length;
    };
    expect(share(0.999)).toBeLessThan(0.02); // this way of counting finds nothing where nothing is
    expect(share(0.5)).toBeLessThan(0.06); // 0.19 with the attacks and the places of fast rates
    expect(share(0.75)).toBeLessThan(0.04); // 0.08
  });

  it('is never louder than full scale where the song is not', () => {
    const roll = dice(11);
    const loud = Float32Array.from({ length: 4 * HZ }, (_, i) => Math.max(-1, Math.min(1, 4 * Math.sin(i / 30) + 3 * Math.sin(i / 7.3) + 2 * (roll() - 0.5))));
    const { out } = play(new Stretch([loud], HZ, 0, 0, 0.5), 1, 0, 7 * HZ);
    expect(out[0]!.reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeLessThanOrEqual(1);
  });

  it('keeps the pitch and the loudness of a tone, without clicks', () => {
    const tone = sine(4);
    for (const rate of [0.25, 0.8, 1.3, 2]) {
      const until = Math.floor((3.5 * HZ) / rate);
      const x = play(new Stretch([tone], HZ, 0, 0, rate), 1, 0, until).out[0]!;
      let ups = 0;
      for (let i = 1; i < x.length; i++) if (x[i - 1]! < 0 && x[i]! >= 0) ups++;
      expect(Math.abs(ups - (440 * until) / HZ)).toBeLessThanOrEqual(1);
      expect(rms(x) / rms(tone)).toBeCloseTo(1, 2);
      expect(roughest(x)).toBeLessThan(roughest(tone) * 1.2);
    }
  });

  it('gives the same sound in pieces of any size, and again when asked again', () => {
    const whole = play(new Stretch([song.sound], HZ, 500, 12345, 0.7, attacks), 1, 500, 90500, 90000).out[0]!;
    const st = new Stretch([song.sound], HZ, 500, 12345, 0.7, attacks);
    expect(play(st, 1, 500, 90500, 777).out[0]).toEqual(whole);
    expect(play(st, 1, 40500, 50500).out[0]).toEqual(whole.slice(40000, 50000));
  });

  it('moves both channels together', () => {
    const other = song.sound.map(v => v * -0.5);
    const { out } = play(new Stretch([song.sound, other], HZ, 0, 0, 0.6), 2, 0, 2 * HZ);
    out[0]!.forEach((v, i) => {
      if (Math.abs(out[1]![i]! + v / 2) > 1e-6) expect.fail(`frame ${i}`);
    });
  });

  it('changes the rate from a frame on and leaves what was before', () => {
    const tone = sine(6);
    const st = new Stretch([tone], HZ, 0, 0, 0.5);
    const before = play(st, 1, 0, 2 * HZ).out[0]!;
    st.change(1.5, HZ);
    expect(st.songAt(HZ)).toBe(HZ / 2);
    expect(st.songAt(2 * HZ)).toBe(2 * HZ);
    expect(st.end).toBeCloseTo(HZ + (5.5 * HZ) / 1.5, 6);
    const after = play(st, 1, 0, 2 * HZ).out[0]!;
    expect(after.slice(0, HZ)).toEqual(before.slice(0, HZ));
    expect(roughest(after)).toBeLessThan(roughest(tone) * 1.2);
  });

  it('a copy can be changed without touching the first', () => {
    const st = new Stretch([song.sound], HZ, 0, 0, 0.5, attacks);
    play(st, 1, 0, HZ);
    const copy = st.copy();
    copy.change(2, HZ / 2);
    play(copy, 1, 0, 2 * HZ);
    expect(st.songAt(HZ)).toBe(HZ / 2);
    expect(play(st, 1, 0, 2 * HZ).out[0]).toEqual(play(new Stretch([song.sound], HZ, 0, 0, 0.5, attacks), 1, 0, 2 * HZ).out[0]);
  });

  it('comes back to 1.00x on the very sample, and is the song itself from there on', () => {
    const st = new Stretch([song.sound], HZ, 0, 0, 0.5, attacks);
    play(st, 1, 0, 2 * HZ);
    st.change(1, HZ);
    expect(st.straight()).toBeNull();
    const { out } = play(st, 1, 0, 3 * HZ);
    const plain = st.straight()!;
    expect(plain.at - HZ).toBeLessThan(ms(300));
    expect(plain.from).toBe(HZ / 2 + plain.at - HZ);
    expect(out[0]!.slice(plain.at)).toEqual(song.sound.slice(plain.from, plain.from + 3 * HZ - plain.at));
  });

  it('holds its place and every stroke through many quick changes', () => {
    const roll = dice(3);
    const st = new Stretch([song.sound], HZ, 0, 0, 1, attacks);
    const all = new Map<number, Join>();
    const line = [{ at: 0, from: 0, rate: 1 }];
    let at = 0;
    for (let k = 0; k < 40; k++) {
      play(st, 1, at, at + ms(200), 2048, all);
      at += Math.round(ms(10 + 90 * roll()));
      const last = line[line.length - 1]!;
      const rate = k === 39 ? 1 : (5 + Math.floor(roll() * 36)) / 20;
      line.push({ at, from: last.from + (at - last.at) * last.rate, rate });
      st.change(rate, at);
      for (const key of [...all.keys()]) if (key >= at) all.delete(key);
    }
    const { joins } = play(st, 1, at, at + 2 * HZ, 2048, all);
    const last = line[line.length - 1]!;
    expect(Math.abs(st.straight()!.from - (last.from + st.straight()!.at - last.at))).toBeLessThanOrEqual(0.5);
    for (const a of song.at) {
      const piece = line.findLast(l => l.from <= a)!;
      const due = piece.at + (a - piece.from) / piece.rate;
      if (due > at + 1.9 * HZ) break;
      const times = heard(joins, a, at + 2 * HZ);
      expect(times).toHaveLength(1);
      expect(Math.abs(times[0]! - due)).toBeLessThan(ms(50));
    }
  });

  it('is silent before the song and after it', () => {
    const st = new Stretch([song.sound], HZ, 0, -HZ, 2, attacks);
    const { out } = play(st, 1, 0, 5.5 * HZ);
    expect(st.end).toBe(4.5 * HZ);
    expect(out[0]!.slice(0, HZ / 2 - ms(20)).every(v => v === 0)).toBe(true);
    expect(rms(out[0]!.slice(HZ, 2 * HZ))).toBeGreaterThan(0.01);
    expect(out[0]!.slice(4.5 * HZ + ms(60)).every(v => v === 0)).toBe(true);
  });

  it('stays near the clock in noise, silence and a drum roll', () => {
    const roll = dice(5);
    const noise = Float32Array.from({ length: 4 * HZ }, () => roll() - 0.5);
    const rolled = new Float32Array(4 * HZ);
    for (let a = 0; a + 480 < rolled.length; a += 1200) for (let i = 0; i < 480; i++) rolled[a + i] = (roll() - 0.5) * Math.exp(-i / 90); // every 25 ms
    for (const sound of [noise, rolled, new Float32Array(4 * HZ)]) {
      for (const rate of [0.25, 2]) {
        const until = Math.floor((3.9 * HZ) / rate);
        const { out, joins } = play(new Stretch([sound], HZ, 0, 0, rate), 1, 0, until);
        joins.forEach((j, k) => {
          for (const o of [j.at, joins[k + 1]?.at ?? until]) expect(Math.abs(o + j.shift - o * rate)).toBeLessThan(ms(120));
        });
        expect(out[0]!.every(v => Math.abs(v) < 1.5)).toBe(true); // also: no NaN
      }
    }
  });
});
