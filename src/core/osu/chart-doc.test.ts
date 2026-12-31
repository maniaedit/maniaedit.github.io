import { expect, it } from 'vitest';
import { random, sampleOsu, utf8 } from '../testing/fixtures';
import { ChartDoc } from '../time/history';
import { parseOsu } from './parse';
import { sameNote } from './render';
import { writeOsu } from './write';

it('writes what ChartDoc holds, and undoing everything gives the original bytes', () => {
  for (let seed = 0; seed < 40; seed++) {
    const r = random(seed);
    const objects = Array.from({ length: 60 }, (_, i) => (i % 7 ? `${r.int(512)},192,${i * 90},5,2,1:2:3:4:a.wav` : `36,192,${i * 90},128,8,${i * 90 + 50}:0:0:0:0:`));
    const file = parseOsu(utf8(sampleOsu({ objects })));
    const doc = new ChartDoc(file.chart);
    for (let step = 0; step < 20; step++) {
      doc.edit((g) => {
        for (const note of [...doc.notes.sorted].filter(() => r.chance(0.1))) {
          if (r.chance(0.3)) g.remove(note.id);
          else if (r.chance(0.5)) g.replace(note.id, { col: 6 - note.col });
          else g.replace(note.id, { time: note.time + 45, end: note.end === null ? null : note.end + 45 });
        }
        g.add({ col: r.int(7), time: r.int(6000), end: null });
      });
      if (r.chance(0.3)) doc.undo();
      const written = parseOsu(writeOsu(file, doc.notes.sorted)).chart.notes;
      expect(written).toHaveLength(doc.notes.sorted.length);
      expect(doc.notes.sorted.every((n) => written.some((w) => sameNote(n, w)))).toBe(true);
    }
    while (doc.undo());
    expect(writeOsu(file, doc.notes.sorted)).toBe(file.original);
  }
});
