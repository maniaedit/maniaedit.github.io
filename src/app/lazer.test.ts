import { describe, expect, it } from 'vitest';
import { parseOsu } from '../core/osu';
import { ANSWERS } from '../core/testing/lazer-answers';
import { CASES } from '../core/testing/lazer-cases';
import { utf8 } from '../core/testing/fixtures';
import { OpenChart } from './song';

const entry = { index: 0 };
const read = (name: string) => parseOsu(utf8(CASES[name]!));

describe('the same as osu!lazer', () => {
  it('has an answer for every case', () => expect(Object.keys(ANSWERS)).toEqual(Object.keys(CASES)));

  it.each(Object.keys(CASES))('%s', (name) => {
    const doc = read(name);
    const answer = ANSWERS[name]!;
    expect(doc.readOnly.includes('refused')).toBe(answer.refused === true);
    if (answer.refused) return;

    const lost = doc.issues.filter((i) => i.time === null).map((i) => i.line + 1);
    const lines = CASES[name]!.split('\n');
    expect(lost).toEqual(answer.dropped.filter((line) => !/^[A-Z]/i.test(lines[line - 1]!))); // settings are not reported
    expect(doc.chart.keys).toBe(answer.keys);
    expect([doc.info.previewTime, doc.info.audio, doc.info.background]).toEqual([answer.preview, answer.audio, answer.background]);

    const chart = new OpenChart({ doc, entry, error: null, audio: null, background: null, nested: false } as never).playChart();
    expect(chart.notes.sorted.map((n) => [n.col, n.time, n.end])).toEqual(answer.notes);
    expect(chart.scroll.commonBeatLength).toBe(answer.common);
    const { speeds } = answer;
    for (const [i, [time, speed]] of speeds.entries()) {
      const until = speeds[i + 1]?.[0] ?? time! + 1000;
      if (until > time!) expect((chart.scroll.positionAt(until) - chart.scroll.positionAt(time!)) / (until - time!)).toBeCloseTo(speed!, 9);
    }
    const first = speeds[0]!;
    expect((chart.scroll.positionAt(first[0]!) - chart.scroll.positionAt(first[0]! - 500)) / 500).toBeCloseTo(first[1]!, 9);

    const last = Math.max(...answer.notes.map((n) => n[2] ?? n[1]!));
    // where one falls on the next red line lazer draws two on the same spot
    const inSong = (list: number[]) => [...new Set(list.filter((t) => t <= last).map((t) => Math.round(t * 1000) / 1000))];
    expect(inSong(chart.measures.map((m) => m.exact))).toEqual(inSong(answer.bars));
  });
});
