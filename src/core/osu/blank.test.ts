import { describe, expect, it } from 'vitest';
import { sampleOsu, type SampleOptions, text, utf8 } from '../testing/fixtures';
import { blankOsu } from './blank';
import { parseOsu } from './parse';

const doc = (options: SampleOptions = {}, change: (s: string) => string = (s) => s) => parseOsu(utf8(change(sampleOsu(options))));
const section = (bytes: Uint8Array, name: string): string[] => text(bytes).split(`[${name}]\r\n`)[1]!.split('\r\n[')[0]!.split('\r\n').filter(Boolean);

describe('a blank chart', () => {
  it('has the song, settings and timing of another one, and no notes', () => {
    const bytes = blankOsu(doc(), 5);
    const made = parseOsu(bytes);
    expect(text(bytes).startsWith('osu file format v14\r\n\r\n[General]\r\nAudioFilename: audio.mp3\r\n')).toBe(true);
    expect(text(bytes).replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
    expect(made.readOnly).toEqual([]);
    expect(made.issues).toEqual([]);
    expect(made.chart).toMatchObject({ version: 14, mode: 3, keys: 5, notes: [] });
    expect(made.info).toEqual({ ...doc().info, beatmapId: 0 });
    expect(section(bytes, 'Editor')).toEqual(['DistanceSpacing: 1.2', 'BeatDivisor: 4']);
    expect(section(bytes, 'TimingPoints')).toEqual(['500,400.5,4,2,0,60,1,0', '500,-50,4,2,0,60,0,0', '3703.5,-133.333333333333,4,2,1,60,0,1']);
    // the picture, not the breaks
    expect(section(bytes, 'Events')).toEqual(['//Background and Video events', '0,0,"bg.jpg",0,0', '//Break Periods']);
    expect(text(bytes)).not.toContain('MadeUpSection');
  });
  it('from another mode: red lines and kiai, no SV of sliders', () => {
    const timing = ['0,500,4,2,1,60,1,0', '500,-50,4,2,1,60,0,0', '700,-50,4,2,1,60,0,1', '900,-200,4,2,1,70,0,1', '1000,400,3,2,1,60,1,1', '1200,-100,4,2,1,60,0,0'];
    for (const mode of [0, 1, 2])
      expect(section(blankOsu(doc({ mode, timing, keys: 4 }), 7), 'TimingPoints')).toEqual([timing[0], '700,-100,4,2,1,60,0,1', timing[4], timing[5]]);
  });
  it('a red and a green line at one time: the green one says whether there is kiai', () => {
    const timing = ['0,500,4,2,1,60,1,0', '0,-50,4,2,1,60,0,1', '1000,-50,4,2,1,60,0,1', '1000,500,4,2,1,60,1,0', '2000,-50,4,2,1,60,0,0', '2000,500,4,2,1,60,1,0'];
    expect(section(blankOsu(doc({ mode: 0, timing }), 7), 'TimingPoints')).toEqual([
      timing[0], '0,-100,4,2,1,60,0,1', timing[3], '1000,-100,4,2,1,60,0,1', timing[5],
    ]);
  });
  it('from old versions: times count from the new zero', () => {
    const source = doc({ version: 4 });
    const made = parseOsu(blankOsu(source, 4));
    expect(made.chart.points.map((p) => p.time)).toEqual(source.chart.points.map((p) => p.time));
    expect(made.info.previewTime).toBe(source.info.previewTime);
    expect(made.info.previewTime).toBe(1258);
    expect(parseOsu(blankOsu(doc({ version: 4 }, (s) => s.replace('1234', '-1')), 4)).info.previewTime).toBe(-1);
  });
  it('from a fractional, a UTF-16 and a nearly empty file', () => {
    const fractional = doc({ version: 128, objects: ['36,192,100.5,1,0'], timing: ['0.25,500.125,4,2,1,60,1,0'] });
    expect(section(blankOsu(fractional, 7), 'TimingPoints')).toEqual(['0.25,500.125,4,2,1,60,1,0']);
    const wide = new Uint8Array(new Uint16Array([...`\ufeff${sampleOsu()}`].map((c) => c.charCodeAt(0))).buffer);
    expect(parseOsu(blankOsu(parseOsu(wide), 7)).info.titleUnicode).toBe('지어낸 곡');
    expect(section(blankOsu(doc({ mode: 0, timing: ['0,-50,4,2,1,60,0,0'] }), 7), 'TimingPoints')).toEqual([]);
    const made = parseOsu(blankOsu(parseOsu(utf8('osu file format v14\n\n[HitObjects]\n')), 10));
    expect(made.chart).toMatchObject({ keys: 10, notes: [], points: [] });
    expect(made.info.hp).toBe(5);
  });
});
