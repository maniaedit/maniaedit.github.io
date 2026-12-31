import { describe, expect, it } from 'vitest';
import { random, SAMPLE_OBJECTS, sampleOsu, type SampleOptions, text, utf8 } from '../testing/fixtures';
import type { Note } from '../types';
import { ChartEditor, type NoteEdit } from '../testing/editor';
import { parseOsu } from './parse';
import { OsuWriteError, setFields, writeOsu } from './write';

const open = (options?: SampleOptions) => new ChartEditor(parseOsu(utf8(sampleOsu(options))));
const at = (editor: ChartEditor, time: number, col: number): Note =>
  editor.chart.notes.find((n) => n.time === time && n.col === col)!;
const values = (notes: readonly Note[]) =>
  notes.map(({ col, time, end }) => [time, col, end]).sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]! || (a[2] ?? 0) - (b[2] ?? 0));

/** The hit object lines after an edit; checks that nothing outside of them moved. */
function objectsAfter(editor: ChartEditor, eol = '\r\n'): string[] {
  const [head, tail] = text(editor.bytes()).split(`[HitObjects]${eol}`);
  expect(head).toBe(text(editor.doc.original).split(`[HitObjects]${eol}`)[0]);
  return tail!.split(eol);
}

const OBJECTS = [...SAMPLE_OBJECTS, ''];
const replaced = (index: number, ...lines: string[]): string[] => OBJECTS.toSpliced(index, 1, ...lines);

describe('one edit changes one line', () => {
  it('adds a note in time order, after the ones at the same time', () => {
    const editor = open();
    const [note] = editor.apply({ add: [{ col: 5, time: 900 }] });
    expect(note).toMatchObject({ col: 5, time: 900, end: null, line: null });
    expect(objectsAfter(editor)).toEqual(OBJECTS.toSpliced(4, 0, '402,192,900,1,0,0:0:0:0:'));
  });

  it('adds before the first, after the last, and a long note', () => {
    const editor = open();
    editor.apply({ add: [{ col: 0, time: -20 }, { col: 1, time: 9000, end: 9500 }] });
    expect(objectsAfter(editor)).toEqual(['36,192,-20,1,0,0:0:0:0:', ...SAMPLE_OBJECTS, '109,192,9000,128,0,9500:0:0:0:0:', '']);
  });

  it('deletes a note', () => {
    const editor = open();
    editor.apply({ remove: [at(editor, 900, 3).id] });
    expect(objectsAfter(editor)).toEqual(OBJECTS.toSpliced(2, 1));
  });

  it('moves between columns and keeps the hitsounds', () => {
    const editor = open();
    editor.apply({ change: [{ id: at(editor, 500, 1).id, col: 6 }, { id: at(editor, 900, 6).id, col: 0 }] });
    expect(objectsAfter(editor)).toEqual(
      replaced(1, '475,192,500,5,8,2:3:1:70:clap.wav').toSpliced(3, 1, '36,100,900,1,0'),
    );
  });

  it('moves in time: in place when the order allows it, else the line moves', () => {
    const editor = open();
    const id = at(editor, 1301, 4).id;
    editor.apply({ change: [{ id, time: 1400 }] });
    expect(objectsAfter(editor)).toEqual(replaced(4, '329,192,1400,132,4,1800:2:2:3:40:end.wav'));
    editor.apply({ change: [{ id, time: 400 }] });
    expect(objectsAfter(editor)).toEqual(['329,192,400,132,4,800:2:2:3:40:end.wav', ...OBJECTS.toSpliced(4, 1)]);
  });

  it('changes length and kind, keeping new combo and hitsounds', () => {
    const editor = open();
    const long = at(editor, 1301, 4).id;
    const short = at(editor, 500, 1).id;
    const bare = at(editor, 900, 6).id;
    editor.apply({ change: [{ id: long, end: 1500 }] });
    expect(objectsAfter(editor)).toEqual(replaced(4, '329,192,1301,132,4,1500:2:2:3:40:end.wav'));
    editor.undo();
    editor.apply({ change: [{ id: long, end: null }, { id: short, end: 700 }, { id: bare, end: 950 }] });
    expect(objectsAfter(editor)).toEqual([
      OBJECTS[0],
      '109,192,500,132,8,700:2:3:1:70:clap.wav',
      OBJECTS[2],
      '475,100,900,128,0,950:0:0:0:0:',
      '329,192,1301,5,4,2:2:3:40:end.wav',
      ...OBJECTS.slice(5),
    ]);
  });

  it('leaves sliders, unreadable lines, comments and strange numbers alone', () => {
    const objects = ['36,192,100.0,1,0', '// a comment', '109,192,200,2,0,L|1:1,1,10', 'garbage', '182,192,300,1,0,0:0:0:0:   // tail'];
    const editor = open({ objects });
    editor.apply({ add: [{ col: 3, time: 200 }] });
    editor.apply({ change: [{ id: at(editor, 300, 2).id, time: 250 }] });
    expect(objectsAfter(editor)).toEqual([...objects.slice(0, 3), '256,192,200,1,0,0:0:0:0:', 'garbage', '182,192,250,1,0,0:0:0:0:   // tail', '']);
  });

  it('keeps bytes that are not UTF-8 in a line it rewrites', () => {
    const [a, b] = sampleOsu({ objects: ['36,192,100,1,0,0:0:0:0:@.wav'] }).split('@');
    const editor = new ChartEditor(parseOsu(Uint8Array.of(...utf8(a!), 0x83, 0x5c, ...utf8(b!))));
    editor.apply({ change: [{ id: 1, col: 1, time: 150, end: 180 }] });
    const wanted = a!.replace('36,192,100,1,0,', '109,192,150,128,0,180:');
    expect(editor.bytes()).toEqual(Uint8Array.of(...utf8(wanted), 0x83, 0x5c, ...utf8(b!)));
  });

  it('does not sort an unsorted file', () => {
    const objects = ['36,192,500,1,0', '36,192,100,1,0', '36,192,300,1,0'];
    const editor = open({ objects });
    editor.apply({ add: [{ col: 1, time: 200 }, { col: 1, time: 50 }] });
    expect(objectsAfter(editor)).toEqual(['109,192,50,1,0,0:0:0:0:', objects[0], objects[1], '109,192,200,1,0,0:0:0:0:', objects[2], '']);
  });

  it('writes a long note end again when the start moves past an end that came before it', () => {
    const editor = open({ objects: ['36,192,1000,128,0,500:0:0:0:0:'] });
    editor.apply({ change: [{ id: 1, time: 400, end: 1000 }] });
    expect(objectsAfter(editor)).toEqual(['36,192,400,128,0,1000:0:0:0:0:', '']);
  });
});

describe('line endings', () => {
  it.each(['\r\n', '\n', '\r'])('uses the ending of the file (%j)', (eol) => {
    for (const finalEol of [true, false]) {
      const editor = open({ eol, finalEol, bom: true });
      editor.apply({ add: [{ col: 0, time: 0 }, { col: 0, time: 99999 }] });
      expect(objectsAfter(editor, eol)).toEqual(['36,192,0,1,0,0:0:0:0:', ...SAMPLE_OBJECTS, '36,192,99999,1,0,0:0:0:0:', ...(finalEol ? [''] : [])]);
    }
  });

  it('adds the first note to an empty section, an open header, and no section at all', () => {
    const line = '36,192,5,1,0,0:0:0:0:';
    const add = (source: string): string => {
      const editor = new ChartEditor(parseOsu(utf8(source)));
      editor.apply({ add: [{ col: 0, time: 5 }] });
      return text(editor.bytes());
    };
    const empty = sampleOsu({ objects: [] });
    expect(add(empty)).toBe(`${empty}${line}\r\n`);
    expect(add(empty.trimEnd())).toBe(`${empty}${line}`);
    const none = empty.replace('[HitObjects]\r\n', '');
    expect(add(none)).toBe(`${none}[HitObjects]\r\n${line}\r\n`);
  });
});

describe('undo', () => {
  it('returns to the original bytes and forward again', () => {
    const editor = open();
    const original = editor.doc.original;
    expect(editor.bytes()).toBe(original);
    editor.apply({ add: [{ col: 2, time: 700 }], remove: [1], change: [{ id: 2, time: 600 }] });
    const edited = editor.bytes();
    expect(editor.isChanged).toBe(true);
    expect(editor.undo()).toBe(true);
    expect(editor.isChanged).toBe(false);
    expect(editor.bytes()).toBe(original);
    expect(editor.undo()).toBe(false);
    expect(editor.redo()).toBe(true);
    expect(editor.bytes()).toEqual(edited);
    editor.undo();
    editor.apply({ add: [{ col: 2, time: 701 }] });
    expect(editor.canRedo).toBe(false);
  });

  it('moving a note back by hand also gives the original bytes', () => {
    const editor = open({ objects: ['36,192,100.0,1,0', '36,192,200,128,0,'] });
    editor.apply({ change: [{ id: 1, time: 700, col: 4 }] });
    editor.apply({ change: [{ id: 1, time: 100, col: 0 }] });
    expect(editor.bytes()).toBe(editor.doc.original);
  });

  it('an edit without effect is no step, a bad one changes nothing', () => {
    const editor = open();
    editor.apply({ change: [{ id: 1, col: 0 }] });
    expect(editor.canUndo).toBe(false);
    const bad: NoteEdit[] = [
      { add: [{ col: 7, time: 0 }] },
      { add: [{ col: -1, time: 0 }] },
      { add: [{ col: 0, time: 0.5 }] },
      { add: [{ col: 0, time: NaN }] },
      { add: [{ col: 0, time: 3e9 }] },
      { add: [{ col: 0, time: 10, end: 10 }] },
      { remove: [99] },
      { remove: [1], change: [{ id: 1, col: 3 }] },
      { remove: [1], add: [{ col: 0, time: 10, end: 5 }] },
    ];
    const chart = editor.chart;
    for (const edit of bad) expect(() => editor.apply(edit)).toThrow(RangeError);
    expect(editor.chart).toBe(chart);
    expect(editor.canUndo).toBe(false);
  });
});

describe('refusing', () => {
  it('does not edit or write a view-only difficulty', () => {
    for (const options of [{ mode: 0 }, { keys: 4 }, { version: 4 }, { objects: ['36,192,0.5,1,0'] }]) {
      const editor = open(options);
      expect(editor.canEdit).toBe(false);
      expect(() => editor.apply({ add: [{ col: 0, time: 0 }] })).toThrow(OsuWriteError);
      expect(() => writeOsu(editor.doc, [{ id: 1, col: 0, time: 0, end: null, line: null }])).toThrow(OsuWriteError);
      expect(editor.bytes()).toBe(editor.doc.original);
    }
  });

  it('stops a file that would not read back the same', () => {
    const doc = parseOsu(utf8(sampleOsu()));
    const wrong = { ...doc, chart: { ...doc.chart, keys: 5 } };
    expect(() => writeOsu(wrong, [...doc.chart.notes, { id: 9, col: 4, time: 0, end: null, line: null }])).toThrow(/differs/);
  });
});

describe('metadata', () => {
  it('changes only the asked fields, and only then', () => {
    const bytes = utf8(sampleOsu({ bom: true }));
    const out = text(setFields(bytes, [
      { section: 'Metadata', key: 'BeatmapID', value: '0' },
      { section: 'Metadata', key: 'Version', value: '내 7K' },
      { section: 'General', key: 'PreviewTime', value: '-1' },
      { section: 'General', key: 'Countdown', value: '0' },
    ]));
    expect(out).toBe(
      text(bytes)
        .replace('BeatmapID:4321', 'BeatmapID:0')
        .replace('Version:7K Test', 'Version:내 7K')
        .replace('PreviewTime: 1234', 'PreviewTime: -1')
        .replace('SpecialStyle: 0', 'SpecialStyle: 0\r\nCountdown: 0'),
    );
    expect(() => setFields(bytes, [{ section: 'Metadata', key: 'Version', value: 'a\nb' }])).toThrow(OsuWriteError);
    expect(text(setFields(utf8('osu file format v14\n[Metadata]\nTitle:'), [{ section: 'Metadata', key: 'Version', value: 'x' }]))).toBe(
      'osu file format v14\n[Metadata]\nTitle:\nVersion:x',
    );
  });
});

describe('random editing', () => {
  const run = (seed: number): void => {
    const r = random(seed);
    const eol = r.pick(['\r\n', '\n', '\r']);
    const objects = Array.from({ length: r.int(40) }, () => {
      const time = r.int(50) * 100;
      const x = r.int(512);
      return r.pick([
        `${x},192,${time},1,${r.int(16)},0:0:0:0:`,
        `${x},${r.int(384)},${time},5,2,1:2:3:4:음.wav`,
        `${x},192,${time},1,0`,
        `${x},192,${time},128,0,${time + r.int(3) * 100}:0:0:0:0:`,
        `${x},192,${time},132,0,${time + 100}`,
        `${x},192,${time},2,0,L|1:1,1,10`,
        '// comment',
        '',
        'garbage,,,',
      ]);
    });
    if (r.chance(0.7)) objects.sort((a, b) => Number(a.split(',')[2]) - Number(b.split(',')[2]) || 0);
    const editor = open({ eol, objects, finalEol: r.chance(0.5), bom: r.chance(0.3), version: r.pick([5, 14, 128]) });
    const original = editor.doc.original;
    const otherLines = (bytes: Uint8Array): string[] => {
      const doc = parseOsu(bytes);
      const own = new Set(doc.chart.notes.map((n) => n.line));
      return text(bytes).split(eol).filter((l, i) => l !== '' && !own.has(i));
    };
    const untouched = otherLines(original);
    const history: Uint8Array[] = [original];

    for (let step = 0; step < 25; step++) {
      const ids = editor.chart.notes.map((n) => n.id).filter(() => r.chance(0.15));
      const split = r.int(ids.length + 1);
      const shift = r.pick([0, 1, -100, 250]);
      const depth = editor.canUndo;
      editor.apply({
        remove: ids.slice(0, split),
        change: ids.slice(split).map((id) => {
          const { time } = editor.note(id)!;
          return { id, time: time + shift, ...(r.chance(0.5) && { col: r.int(7) }), ...(r.chance(0.3) && { end: r.pick([null, time + shift + 1 + r.int(300)]) }) };
        }),
        add: Array.from({ length: r.int(4) }, () => {
          const time = r.int(5200);
          return { col: r.int(7), time, end: r.chance(0.3) ? time + 1 + r.int(400) : null };
        }),
      });
      const bytes = editor.bytes();
      const again = parseOsu(bytes);
      expect(values(again.chart.notes)).toEqual(values(editor.chart.notes));
      expect(again.chart.points.map((p) => ({ ...p, line: 0 }))).toEqual(editor.doc.chart.points.map((p) => ({ ...p, line: 0 })));
      expect(otherLines(bytes)).toEqual(untouched);
      // Lines of notes that were not touched keep every byte.
      const lines = new Set(text(bytes).split(eol));
      const source = text(original).split(eol);
      for (const note of editor.chart.notes)
        if (note.line !== null && note === editor.doc.chart.notes.find((n) => n.line === note.line)) expect(lines).toContain(source[note.line]!);
      if (editor.canUndo !== depth || !Object.is(history.at(-1), bytes)) history.push(bytes);
    }

    const end = editor.bytes();
    let undone = 0;
    while (editor.undo()) undone++;
    expect(editor.bytes()).toBe(original);
    while (editor.redo()) undone--;
    expect(undone).toBe(0);
    expect(editor.bytes()).toEqual(end);
    for (let i = 0; i < 30; i++) {
      if (r.chance(0.6)) editor.undo();
      else editor.redo();
      const bytes = editor.bytes();
      expect(history.some((h) => h.length === bytes.length && h.every((b, k) => b === bytes[k]))).toBe(true);
    }
  };
  it.each([0, 1, 2, 3])('survives any order of edits, undo and redo (batch %i)', (batch) => {
    for (let i = 0; i < 50; i++) run(batch * 1000 + i);
  });

  it('is quick on a long chart', () => {
    const objects = Array.from({ length: 8000 }, (_, i) => `${(i * 73) % 512},192,${i * 25},1,0,0:0:0:0:`);
    const editor = open({ objects });
    const start = performance.now();
    editor.apply({ change: editor.chart.notes.map((n) => ({ id: n.id, time: n.time + 7 })) });
    for (let i = 0; i < 100; i++) editor.apply({ add: [{ col: 0, time: i * 1000 + 3 }] });
    editor.bytes();
    expect(performance.now() - start).toBeLessThan(3000);
  });
});
