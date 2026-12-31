/** The practice song: chart and sound are computed here, nothing is taken from anywhere. Also a made-up .osz for tests. */
import { SnapGrid } from '../core/time';
import type { TimingPoint } from '../core/types';
import { xOfColumn } from '../core/osu';
import { writeZip } from '../core/zip';
import { DEMO } from '../data/config';

interface Placed {
  col: number;
  time: number;
  end: number | null;
}

/** Repeatable random numbers, so the song is always the same. */
function dice(seed: number): (below: number) => number {
  let s = seed;
  return below => {
    s = (s * 48_271) % 2_147_483_647;
    return s % below;
  };
}

const beatMs = (bpm: number): number => 60_000 / bpm;

function timing(): { lines: string[]; points: TimingPoint[]; second: number; end: number } {
  const [slow, fast] = DEMO.bpm.map(beatMs) as [number, number];
  const at = (beat: number): number => DEMO.leadMs + beat * slow;
  const second = at(DEMO.beats[0]);
  const end = second + DEMO.beats[1] * fast;
  const green = (time: number, sv: number): [number, number, number] => [time, -100 / sv, 0];
  const rows: [number, number, number][] = [
    [DEMO.leadMs, slow, 1],
    green(at(16), 0.75), green(at(24), 1.25), green(at(32), 1),
    // a slow-down in steps, a stop of one beat, and a jump back
    ...[1.5, 1.2, 0.9, 0.6].map((sv, i) => green(at(52 + i), sv)),
    green(at(56), 1), green(at(60), 0.01), green(at(61), 2.5), green(at(61.5), 1),
    [second, fast, 1],
    green(second, fast / slow),
    green(second + 24 * fast, 1.2), green(second + 32 * fast, 0.8),
  ];
  const points = rows.map(([time, beatLength, red], line) => ({ time, beatLength, meter: 4, uninherited: red === 1, line }));
  return { lines: rows.map(([t, b, red]) => `${t},${b},4,1,0,60,${red},0`), points, second, end };
}

function chart(grid: SnapGrid, second: number): Placed[] {
  const roll = dice(20_261);
  const out: Placed[] = [];
  /** last time each lane is busy until */
  const busy = new Array<number>(7).fill(-Infinity);
  const put = (time: number, count: number, end: number | null = null, gap = 130): void => {
    const free = busy.map((until, col) => ({ col, until })).filter(l => l.until + gap < time);
    for (let i = 0; i < count && free.length; i++) {
      const { col } = free.splice(roll(free.length), 1)[0]!;
      out.push({ col, time, end });
      busy[col] = end ?? time;
    }
  };
  const ms = (part: 0 | 1, beat: number): number => {
    const start = part ? second : DEMO.leadMs;
    return grid.tick(grid.sectionAt(start + 1).index, Math.round(beat * 48), 48 as never).time;
  };
  const each = (part: 0 | 1, from: number, to: number, div: number, f: (time: number, i: number) => void): void => {
    for (let i = 0; i < (to - from) * div; i++) f(ms(part, from + i / div), i);
  };
  each(0, 0, 8, 1, (t, i) => put(t, i % 4 ? 1 : 2));
  each(0, 8, 16, 2, (t, i) => put(t, i % 4 ? 1 : 3));
  each(0, 16, 32, 4, (t, i) => put(t, i % 16 === 0 ? 3 : i % 4 === 0 ? 2 : 1)); // stream
  each(0, 32, 48, 1, (t, i) => {
    if (i % 2 === 0) put(t, i % 4 ? 1 : 2, ms(0, 32 + i + 1.5)); // long notes with taps between
    else put(t, 2);
  });
  each(0, 32, 48, 2, (t, i) => i % 2 && put(t, 1));
  each(0, 48, 56, 3, (t, i) => put(t, i % 3 ? 1 : 2)); // triplets in the slow-down
  each(0, 56, 60, 2, t => put(t, 3)); // chords
  put(ms(0, 60), 4); // the stop
  each(0, 62, 64, 4, t => put(t, 2));
  each(1, 0, 16, 4, (t, i) => put(t, i % 4 === 0 ? 3 : i % 2 === 0 ? 2 : 1, null, 90)); // dense stream
  each(1, 16, 24, 4, (t, i) => put(t, i % 2 ? 1 : 3, null, 90));
  each(1, 24, 32, 2, (t, i) => (i % 4 === 0 ? put(t, 2, ms(1, 24 + i / 2 + 1.75)) : put(t, 2)));
  each(1, 32, 36, 8, (t, i) => put(t, i % 8 ? 1 : 2, null, 90)); // burst
  each(1, 36, 39, 1, t => put(t, 4));
  put(ms(1, 39), 7);
  return out.sort((a, b) => a.time - b.time || a.col - b.col);
}

/** Clicks on every beat and a simple tune over a bass. 16-bit mono WAV. */
function sound(second: number, end: number): Uint8Array {
  const rate = DEMO.sampleRate;
  const total = Math.ceil(((end + DEMO.tailMs) / 1000) * rate);
  const mix = new Float32Array(total);
  const tone = (ms: number, freq: number, len: number, gain: number, shape: (phase: number) => number): void => {
    const from = Math.round((ms / 1000) * rate);
    const n = Math.min(total - from, Math.round((len / 1000) * rate));
    for (let i = 0; i < n; i++) {
      const env = Math.min(1, i / 60) * Math.exp((-4 * i) / n);
      mix[from + i]! += shape((i * freq) / rate) * gain * env;
    }
  };
  const sine = (p: number): number => Math.sin(2 * Math.PI * p);
  const soft = (p: number): number => sine(p) + 0.3 * sine(2 * p) + 0.12 * sine(3 * p);
  const key = (step: number): number => 220 * 2 ** ([0, 3, 5, 7, 10][((step % 5) + 5) % 5]! / 12 + Math.floor(step / 5));
  const tune = [5, 7, 8, 7, 5, 4, 3, 4, 5, 8, 10, 8, 7, 5, 7, 4];
  const bass = [0, 0, -2, -1];
  const [slow, fast] = DEMO.bpm.map(beatMs) as [number, number];
  const parts = [
    { from: DEMO.leadMs, beat: slow, beats: DEMO.beats[0] },
    { from: second, beat: fast, beats: DEMO.beats[1] },
  ];
  for (const { from, beat, beats } of parts) {
    for (let b = 0; b < beats; b++) {
      const t = from + b * beat;
      tone(t, b % 4 ? 1500 : 2100, 30, b % 4 ? 0.22 : 0.32, sine);
      const bar = Math.floor(b / 4);
      if (b % 2 === 0) tone(t, key(bass[bar % 4]!) / 2, beat * 1.8, 0.26, soft);
      tone(t, key(tune[(b + bar) % 16]!), beat * 0.95, 0.15, soft);
      if (b % 4 === 2) tone(t + beat / 2, key(tune[(b + bar + 1) % 16]! + 1), beat * 0.5, 0.11, soft);
    }
  }
  const out = new Uint8Array(44 + total * 2);
  const v = new DataView(out.buffer);
  const text = (at: number, s: string): void => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  v.setUint32(4, 36 + total * 2, true);
  text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, 'data');
  v.setUint32(40, total * 2, true);
  for (let i = 0; i < total; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, mix[i]!)) * 32_000, true);
  return out;
}

export function demoOsz(): Uint8Array {
  const { lines, points, second, end } = timing();
  const notes = chart(new SnapGrid(points), second);
  const objects = notes.map(n => `${xOfColumn(n.col, 7)},192,${n.time},${n.end === null ? '1,0,' : `128,0,${n.end}:`}0:0:0:0:`);
  const osu = [
    'osu file format v14', '',
    '[General]', 'AudioFilename: audio.wav', 'AudioLeadIn: 0', 'PreviewTime: -1', 'Countdown: 0', 'SampleSet: Soft', 'StackLeniency: 0.7', 'Mode: 3', 'LetterboxInBreaks: 0', 'SpecialStyle: 0', 'WidescreenStoryboard: 0', '',
    '[Editor]', 'DistanceSpacing: 1', 'BeatDivisor: 4', 'GridSize: 4', 'TimelineZoom: 1', '',
    '[Metadata]', 'Title:Practice', 'TitleUnicode:연습곡', 'Artist:Computed', 'ArtistUnicode:계산한 소리', 'Creator:7K', 'Version:7K Practice', 'Source:', 'Tags:', 'BeatmapID:0', 'BeatmapSetID:-1', '',
    '[Difficulty]', 'HPDrainRate:8', 'CircleSize:7', 'OverallDifficulty:8', 'ApproachRate:5', 'SliderMultiplier:1.4', 'SliderTickRate:1', '',
    '[Events]', '//Background and Video events', '//Break Periods', '',
    '[TimingPoints]', ...lines, '', '',
    '[HitObjects]', ...objects, '',
  ].join('\r\n');
  return writeZip(null, new Map(), [
    { name: 'practice.osu', data: new TextEncoder().encode(osu) },
    { name: 'audio.wav', data: sound(second, end) },
  ]);
}
