import { describe, expect, it } from 'vitest';
import { sampleOsu, type SampleOptions, utf8 } from '../testing/fixtures';
import { parseOsu } from './parse';
import { renderNotes } from './render';
import { columnOfX, roundHalfEven, xOfColumn } from './values';

const parse = (options?: SampleOptions) => parseOsu(utf8(sampleOsu(options)));

describe('bytes', () => {
  const cases: Record<string, Uint8Array> = { empty: new Uint8Array(0), 'only a BOM': Uint8Array.of(0xef, 0xbb, 0xbf) };
  for (const version of [3, 4, 5, 14, 128])
    for (const [name, eol] of [['CRLF', '\r\n'], ['LF', '\n'], ['CR', '\r']] as const)
      for (const bom of [false, true])
        for (const finalEol of [false, true])
          cases[`v${version} ${name} bom=${bom} finalEol=${finalEol}`] = utf8(sampleOsu({ version, eol, bom, finalEol }));
  cases['mixed line endings'] = utf8(sampleOsu({ eol: '\n' }).replace(/\n/g, (_, i: number) => ['\n', '\r\n', '\r'][i % 3]!));
  cases['bytes that are not UTF-8'] = Uint8Array.of(...utf8(sampleOsu()), 0xff, 0xc3, 13, 10, 0x80, 0, 0x81);
  cases['no hit object section'] = utf8('osu file format v14\n\n[General]\nMode: 3');

  it.each(Object.entries(cases))('gives back the same bytes: %s', (_, bytes) => {
    const doc = parseOsu(bytes);
    expect(renderNotes(doc, doc.chart.notes)).toEqual(bytes);
    expect(doc.readOnly).not.toContain('rewrite');
  });
});

describe('reading', () => {
  it('reads notes, long notes and their columns', () => {
    const { chart, issues, readOnly } = parse();
    expect(readOnly).toEqual([]);
    expect(issues).toEqual([]);
    expect(chart).toMatchObject({ keys: 7, mode: 3, version: 14 });
    expect(chart.notes.map(({ col, time, end }) => [col, time, end])).toEqual([
      [0, 500, null],
      [1, 500, null],
      [3, 900, 1300],
      [6, 900, null],
      [4, 1301, 1701],
      [2, 2102, null],
    ]);
    expect(new Set(chart.notes.map((n) => n.id)).size).toBe(6);
  });

  it('decides the kind by bits', () => {
    const objects = ['36,192,1,21,0', '36,192,2,148,0,50', '36,192,3,2,0,L|1:1,1,10', '36,192,4,12,0,90', '36,192,5,129,0,70:0:0:0:0:', '36,192,6,4,0'];
    const { chart, issues, readOnly } = parse({ objects });
    expect(chart.notes.map((n) => [n.time, n.end])).toEqual([[1, null], [2, 50], [5, null]]);
    expect(issues.map((i) => [i.kind, i.time, i.end])).toEqual([
      ['slider', 3, expect.closeTo(3 + (10 * 400.5) / 140)], // 10 px at 140 px per beat of 400.5 ms
      ['spinner', 4, null], // 86 ms: a note
      // 129 has both the note and the long note bit: lazer cannot play the chart
      ['mixed-object', null, null],
      ['unreadable-object', null, null],
    ]);
    expect(readOnly).toEqual(['refused']);
  });

  it('reads long notes without an end, or with one before the start', () => {
    const { chart } = parse({ objects: ['36,192,100,128,0', '36,192,200,128,0,', '36,192,300,128,0,250:0:0:0:0:', '36,192,400,128,0,450'] });
    expect(chart.notes.map((n) => n.end)).toEqual([100, 200, 300, 450]);
  });

  it('keeps unsorted objects in the file and sorts them by time in the chart', () => {
    const { chart } = parse({ objects: ['36,192,900,1,0', '36,192,100,1,0', '109,192,100,1,0'] });
    expect(chart.notes.map((n) => [n.time, n.col])).toEqual([[100, 0], [100, 1], [900, 0]]);
    expect(chart.notes[0]!.line! - chart.notes[2]!.line!).toBe(1);
  });

  it('skips and reports what it cannot read', () => {
    const objects = ['garbage', '36,192,x,1,0', '36,192,1e99,1,0', '36,192,5,1.0,0', '36,192,6', '36,192,7,1,0,broken', '// comment', ' 36,192,8,1,0', '36,192,9,1,0 // tail'];
    const { chart, issues } = parse({ objects });
    expect(chart.notes.map((n) => n.time)).toEqual([8, 9]); // a space before it does not matter
    expect(issues.map((i) => i.text)).toEqual(objects.slice(0, 6));
  });

  it('fills in missing timing fields', () => {
    const { chart, issues } = parse({
      timing: ['10,500', '20,-100', '30,500,3', '40,500,0', '50,-200,4,1,0,100,0', '60,NaN,4,1,0,100,0', '70,NaN', '80,500,-1', '90.125,333.333333333333,4,1,0,100,1,8', 'x,1', '95'],
    });
    expect(chart.points.map((p) => [p.time, p.beatLength, p.meter, p.uninherited])).toEqual([
      [10, 500, 4, true],
      [20, -100, 4, true],
      [30, 500, 3, true],
      [40, 500, 4, true],
      [50, -200, 4, false],
      [60, NaN, 4, false],
      [90.125, 333.333333333333, 4, true],
    ]);
    expect(issues.map((i) => i.text)).toEqual(['70,NaN', '80,500,-1', 'x,1', '95']);
  });

  it('shifts files below version 5 by 24 ms', () => {
    const old = parse({ version: 4 }).chart;
    const now = parse({ version: 5 }).chart;
    expect(old.notes.map((n) => [n.time, n.end])).toEqual(now.notes.map((n) => [n.time + 24, n.end === null ? null : n.end + 24]));
    expect(old.points.map((p) => p.time)).toEqual(now.points.map((p) => p.time + 24));
  });

  it('points at the lines things came from', () => {
    const source = sampleOsu();
    const lines = source.split('\r\n');
    const { chart } = parse();
    for (const note of chart.notes) expect(lines[note.line!]!.split(',')[2]).toBe(String(note.time));
    for (const point of chart.points) expect(lines[point.line]!.split(',')[1]).toBe(String(point.beatLength));
  });

  it('reads names, IDs, audio and background', () => {
    expect(parse({ audio: 'Sub\\Song.MP3', background: 'a b.png' }).info).toEqual({
      title: 'Made Up // not a comment',
      titleUnicode: '지어낸 곡',
      artist: 'Nobody',
      artistUnicode: '아무개',
      creator: 'somebody else',
      difficulty: '7K Test',
      beatmapId: 4321,
      beatmapSetId: 987,
      audio: 'Sub/Song.MP3',
      background: 'a b.png',
      previewTime: 1234,
      source: '',
      tags: 'one two',
      hp: 8,
      od: 8,
    });
    const events = (lines: string) => parseOsu(utf8(sampleOsu().replace('0,0,"bg.jpg",0,0', lines))).info.background;
    expect(events('Video,0,"clip.mp4"\r\n1,0,"pic.png"')).toBe('pic.png');
    expect(events('1,0,"clip.mp4"\r\nSprite,Background,Centre,"sb\\s.png",320,240')).toBe('sb/s.png');
    expect(events('Background,0,"x.jpg"\r\nSprite,Background,Centre,"s.png",320,240')).toBe('x.jpg');
  });
});

describe('settings', () => {
  const info = (from: string, to: string) => parseOsu(utf8(sampleOsu().replace(from, to))).info;
  it('HP and OD are as written, within what lazer allows', () => {
    expect(info('HPDrainRate:8', 'HPDrainRate: 8.3 // x').hp).toBe(8.3);
    expect(info('HPDrainRate:8', 'HPDrainRate:11').hp).toBe(10);
    expect(info('OverallDifficulty:8', 'OverallDifficulty:-1').od).toBe(0);
    expect(info('OverallDifficulty:8', 'OverallDifficulty:abc').od).toBe(5);
    expect(info('OverallDifficulty:8\r\n', '').od).toBe(5);
    expect(info('HPDrainRate:8', 'HPDrainRate:3\r\nHPDrainRate:4').hp).toBe(4);
  });
});

describe('view-only', () => {
  it.each<[string, SampleOptions, string[]]>([
    ['another mode', { mode: 0 }, ['not-mania']],
    ['three keys', { keys: 3 }, ['key-count']],
    ['four keys', { keys: 4 }, []],
    ['ten keys', { keys: 10 }, []],
    ['eleven, which lazer plays as two stages of five', { keys: 11 }, []],
    ['twelve keys', { keys: 12 }, ['key-count']],
    ['a fractional start', { objects: ['36,192,100.5,1,0'] }, ['fractional-time']],
    ['a fractional end', { version: 128, objects: ['36,192,100,128,0,200.25:0:0:0:0:'] }, ['fractional-time']],
    ['version 4', { version: 4 }, ['old-version']],
    ['whole numbers written with a point', { objects: ['36,192,100.0,1,0'] }, []],
    ['version 128 with whole numbers', { version: 128 }, []],
    ['key count that rounds to seven', { keys: '6.6' }, []],
  ])('%s', (_, options, reasons) => {
    expect(parse(options).readOnly).toEqual(reasons);
  });

  it('shows UTF-16 text but does not edit it', () => {
    const code = `\ufeff${sampleOsu()}`;
    const bytes = new Uint8Array(code.length * 2);
    for (let i = 0; i < code.length; i++) new DataView(bytes.buffer).setUint16(i * 2, code.charCodeAt(i), true);
    const doc = parseOsu(bytes);
    expect(doc.readOnly).toEqual(['encoding']);
    expect(doc.original).toBe(bytes);
    expect(doc.chart.notes).toHaveLength(6);
  });

  it('keeps exact fractions for viewing', () => {
    const { chart } = parse({ version: 128, objects: ['36,192,1234.5678901234,1,0'] });
    expect(chart.notes[0]!.time).toBe(1234.5678901234);
  });
});

describe('columns', () => {
  it('writes the usual 7K positions and reads them back', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((c) => xOfColumn(c, 7))).toEqual([36, 109, 182, 256, 329, 402, 475]);
    for (let keys = 1; keys <= 18; keys++) for (let c = 0; c < keys; c++) expect(columnOfX(xOfColumn(c, keys), keys)).toBe(c);
  });

  it('reads any x', () => {
    expect([-5, 0, 73, 74, 511, 512, 9999].map((x) => columnOfX(x, 7))).toEqual([0, 0, 0, 1, 6, 6, 6]);
  });

  it('rounds key counts half to even', () => {
    expect([6.5, 7.5, 7.4, 7].map(roundHalfEven)).toEqual([6, 8, 7, 7]);
  });
});
