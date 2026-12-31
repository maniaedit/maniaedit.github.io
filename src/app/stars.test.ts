import { describe, expect, it, vi } from 'vitest';
import { random, sampleOsu, utf8 } from '../core/testing/fixtures';
import { STAR_CASES } from '../core/testing/star-cases';
import { openOsz, writeZip } from '../core/zip';
import { Song } from './song';

const open = (...texts: string[]): Song =>
  new Song('x.osz', writeZip(null, new Map(), texts.map((t, i) => ({ name: `${i}.osu`, data: utf8(t.replace(/^Version:.*/m, `Version:${i}`)) }))), 'k');
/** What the exported file is rated when it is opened again. */
const exported = (song: Song): (number | null)[] => {
  const again = new Song('y.osz', song.export(), 'k');
  return again.difficulties.map((d) => again.stars(d.entry.index));
};
const shown = (song: Song): (number | null)[] => song.difficulties.map((d) => song.stars(d.entry.index));

describe('Song.stars', () => {
  it('is null for other modes and charts lazer does not open, 0 for an empty one', () => {
    expect(shown(open(sampleOsu({ mode: 0 }), sampleOsu({ objects: ['36,192,500,129,0,900:0:0:0:0:'] }), sampleOsu({ objects: [] })))).toEqual([null, null, 0]);
  });

  it('is null for a file that is no chart at all, so that a list may ask for every row', () => {
    const song = open('no chart', sampleOsu({ objects: [] }));
    expect(song.difficulties.map((d) => d.doc === null)).toEqual([true, false]);
    expect(shown(song)).toEqual([null, 0]);
  });

  it('is there for charts that can only be looked at', () => {
    const song = open(STAR_CASES['an old file']!.text, STAR_CASES['18K chords']!.text);
    expect(song.stars(0)).toBeCloseTo(STAR_CASES['an old file']!.stars, 12);
    expect(song.stars(1)).toBeCloseTo(STAR_CASES['18K chords']!.stars, 12);
  });

  it('follows edits, undo, key count, copies and a visit later, as the exported file does', () => {
    const song = open(STAR_CASES['7K chords']!.text, STAR_CASES['4K stream']!.text);
    const before = song.stars(0);
    const { chart } = song.chart(0);
    const r = random(5);
    for (let n = 0; n < 6; n++) {
      chart.edit((g) => {
        for (const note of chart.notes.sorted.filter(() => r.chance(0.2))) {
          if (chart.notes.sorted.some((o) => o.time === note.time + 104 && o.col === note.col)) continue;
          g.replace(note.id, { time: note.time + 104, end: note.end && note.end + 104 });
        }
      });
      expect(shown(song)).toEqual(exported(song));
    }
    const edited = song.stars(0);
    expect(edited).not.toBe(before);
    song.setKeys(0, 5);
    expect(song.stars(0)).not.toBe(edited);
    expect(shown(song)).toEqual(exported(song));
    const copy = song.copy(0, 'copy');
    song.blank(0, 7, 'blank');
    expect(shown(song)).toEqual(exported(song));
    expect(shown(song)).toEqual([song.stars(0), song.stars(1), song.stars(0), 0]);
    const later = new Song('x.osz', song.bytes, 'k', structuredClone(song.keep()));
    expect(shown(later)).toEqual(shown(song));
    // another one under the number of a deleted one
    song.remove(copy + 1);
    song.remove(copy);
    song.blank(0, 7, 'blank');
    expect(shown(song)).toEqual([song.stars(0), song.stars(1), 0]);
    while (chart.undo());
    expect(song.stars(0)).toBe(before);
  });

  it('follows HP and OD where they move spinners', () => {
    const song = open(STAR_CASES['sliders and spinners']!.text);
    const ratings = new Set<number | null>();
    for (const hp of [0, 1, 2, 3, 4, 5]) {
      song.settings(0)!.set('hp', hp);
      ratings.add(song.stars(0));
      expect(shown(song)).toEqual(exported(song));
    }
    expect(ratings.size).toBeGreaterThan(1);
  });

  it('is computed once', () => {
    const song = open(STAR_CASES['7K chords']!.text);
    song.stars(0);
    const pow = vi.spyOn(Math, 'pow');
    song.stars(0);
    song.chart(0);
    song.settings(0)!.set('od', 3);
    song.info.set('title', 'other');
    song.stars(0);
    expect(pow).not.toHaveBeenCalled();
    song.chart(0).chart.edit((g) => g.add({ col: 0, time: 5, end: null }));
    song.stars(0);
    expect(pow).toHaveBeenCalled();
    pow.mockRestore();
    expect(openOsz(song.export()).difficulties).toHaveLength(1);
  });
});
