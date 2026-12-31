/**
 * Songs with changed settings and key counts and with new difficulties, exported by the app.
 * Usage: node gen.mjs <out folder> [folder with .osu files to make blank charts and copies from, read in place]
 * Writes every .osu before and after, `list.txt` for files/dump, `index.json` for compare.mjs and `sets/*.osz` for import/runner.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Song } from '../../../src/app/song';
import { fieldsFor, SONG_FIELDS, type SongValues } from '../../../src/app/settings';
import { blankOsu, canSetFields, parseOsu, writeOsu, xOfColumn } from '../../../src/core/osu';
import { random, sampleOsu, utf8 } from '../../../src/core/testing/fixtures';
import { openOsz, readEntry, writeZip } from '../../../src/core/zip';

const [out, maps] = [process.argv[2]!, process.argv[3]];
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/osu`, { recursive: true });
mkdirSync(`${out}/sets`);
const list: string[] = [];
const index: object[] = [];
const put = (name: string, bytes: Uint8Array): number => {
  writeFileSync(`${out}/osu/${name}`, bytes);
  return list.push(`${out}/osu/${name}`) - 1;
};

const TEXTS = ['', 'a: b', '곡 이름 // 끝', '日本語：題', 'a,b "c"', '[x]', 'ソ表 😀', '0', '한글: [7K] / 끝?', '// x'];
const ASCII = ['', 'Some: Title', '// x', 'a [b] "c"', '~!@#$%^&*()'];
const drop = (s: string, key: string): string => s.replace(new RegExp(`^${key}:.*\r?\n`, 'm'), '');

function made(seed: number): void {
  const r = random(seed);
  const files: Record<string, Uint8Array> = {};
  const count = 1 + r.int(3);
  for (let i = 0; i < count; i++) {
    const keys = 4 + r.int(7);
    const taken = new Set<string>();
    const objects = Array.from({ length: 5 + r.int(40) }, () => {
      const [col, time] = [r.int(keys), r.int(60) * 125];
      if (taken.has(`${col},${time}`)) return '';
      taken.add(`${col},${time}`);
      const x = r.chance(0.5) ? xOfColumn(col, keys) : Math.ceil((col * 512) / keys) + r.int(Math.floor(512 / keys) - 1);
      const sound = r.int(16);
      const extra = r.pick(['0:0:0:0:', '2:3:1:70:clap.wav', '1:2:0:40:음.wav', '3:0:5:0:']);
      return r.chance(0.3) ? `${x},192,${time},${r.pick([128, 132])},${sound},${time + 60}:${extra}` : r.chance(0.2) ? `${x},192,${time},1,${sound}` : `${x},${r.int(384)},${time},${r.pick([1, 5])},${sound},${extra}`;
    }).filter(Boolean);
    let s = sampleOsu({ difficulty: `D${i}`, keys, objects, version: r.pick([14, 14, 14, 128, 9, 5, 4, 3]), mode: r.pick([3, 3, 3, 3, 0, 1, 2]), eol: r.pick(['\r\n', '\n']), bom: r.chance(0.2), finalEol: r.chance(0.8) });
    for (const key of ['Title', 'TitleUnicode', 'ArtistUnicode', 'Source', 'Tags', 'PreviewTime', 'HPDrainRate', 'OverallDifficulty', 'CircleSize', 'BeatmapID']) if (r.chance(0.08)) s = drop(s, key);
    if (r.chance(0.2)) s = s.replace('HPDrainRate:8', 'HPDrainRate :  8.25 // note');
    if (r.chance(0.2)) s = s.replace('Creator:', 'Creator:   ');
    if (r.chance(0.1)) s = s.replace(/\[Difficulty\][^[]*/, '');
    // every second set was never uploaded
    s = s.replace('BeatmapID:4321', `BeatmapID:${seed % 2 ? 0 : 4321 + i}`).replace('BeatmapSetID:987', `BeatmapSetID:${seed % 2 ? -1 : 987}`);
    files[`d${i}.osu`] = utf8(s);
  }
  const bytes = writeZip(null, new Map(), Object.entries({ ...files, 'audio.mp3': utf8(`sound ${seed}`), 'bg.jpg': utf8(`picture ${seed}`) }).map(([name, data]) => ({ name, data })));
  const song = new Song(`${seed}.osz`, bytes, 'k');
  const from = new Map<number, number>(song.difficulties.map(d => [d.entry.index, d.entry.index]));

  const change = (): void => {
    for (const f of song.info.fields) {
      if (!r.chance(0.4)) continue;
      const v = f === 'preview' ? r.pick([-1, 0, 23, 24, 5000, 123_456]) : r.pick(f === 'title' || f === 'artist' ? ASCII : TEXTS);
      if (song.info.set(f, v as never)) throw new Error(`${f} ${v}`);
    }
    for (const { entry: { index: i } } of song.difficulties) {
      const own = song.settings(i);
      if (own && r.chance(0.6)) own.set('hp', r.int(101) / 10);
      if (own && r.chance(0.6)) own.set('od', r.int(101) / 10);
      if (own && r.chance(0.4)) own.set('name', r.pick(TEXTS));
      if (r.chance(0.6)) song.setKeys(i, 4 + r.int(7));
    }
  };
  change();
  for (let n = r.int(3); n > 0; n--) {
    const source = r.pick(song.difficulties).entry.index;
    if (r.chance(0.5) && song.canCopy(source)) from.set(song.copy(source, song.suggestName(source, 'copy')), from.get(source)!);
    else {
      const keys = 4 + r.int(7);
      from.set(song.blank(source, keys, song.suggestName(source, 'blank', keys)), -1);
    }
  }
  change();
  const exported = openOsz(song.export());
  if (seed < 40) {
    writeFileSync(`${out}/sets/${seed}.before.osz`, bytes);
    writeFileSync(`${out}/sets/${seed}.after.osz`, exported.zip.bytes);
  }
  const before = song.set.difficulties.map(d => put(`${seed}.${d.entry.index}.before.osu`, d.doc!.original));
  song.difficulties.forEach((d, k) => {
    const i = d.entry.index;
    const doc = d.doc!;
    const chart = song.charts.get(i)?.chart;
    const after = put(`${seed}.${i}.after.osu`, readEntry(exported.difficulties[k]!.entry as never));
    const values = Object.fromEntries(SONG_FIELDS.map(f => [f, song.info.get(f).changed ? song.info.get(f).value : doc.info[f === 'preview' ? 'previewTime' : f]]));
    if (doc.chart.version < 5 && values['preview'] === 23) values['preview'] = 22;
    const own = song.settings(i);
    index.push({
      set: seed, before: from.get(i) === -1 ? null : before[from.get(i)!], after, name: song.nameOf(i), file: exported.difficulties[k]!.entry.name, ...values, changed: song.info.changes().map(c => c.field),
      hp: own?.get('hp').value ?? null, od: own?.get('od').value ?? null, mania: doc.chart.mode === 3, keys: doc.chart.mode === 3 ? song.keys(i).value : null, made: song.isMade(i),
      // what is there must be there in lazer with its sounds; in other modes everything
      notes: doc.chart.mode === 3 ? (chart?.notes.sorted ?? doc.chart.notes).map(n => [n.col, n.time, n.end]) : null,
    });
  });
}
for (let seed = 0; seed < Number(process.env['SEEDS'] ?? 400); seed++) made(seed);

if (maps) {
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith('.osu') ? [`${dir}/${e.name}`] : []));
  walk(maps).forEach((file, n) => {
    const doc = parseOsu(new Uint8Array(readFileSync(file)));
    if (doc.readOnly.includes('refused')) return;
    const source = put(`map${n}.osu`, doc.original);
    let blank: Uint8Array;
    try {
      blank = blankOsu(doc, 4 + (n % 7));
    } catch (e) {
      index.push({ map: file, error: String(e) });
      return;
    }
    index.push({ map: file, source, blank: put(`map${n}.blank.osu`, blank), keys: 4 + (n % 7) });
    if (!canSetFields(doc)) return;
    const values = { titleUnicode: '곡: 日本', tags: 'x', preview: 77_777, title: 'T', ...(doc.chart.mode === 3 ? { name: '새 이름', hp: 3.3, od: 9.9 } : {}) } satisfies Partial<SongValues> & object;
    index.push({ map: file, source, fields: put(`map${n}.fields.osu`, writeOsu(doc, doc.chart.notes, { fields: fieldsFor(doc, values) })), values });
    const to = 4 + ((n + 3) % 7);
    if (doc.readOnly.length || doc.issues.some(i => i.kind === 'slider' || i.kind === 'spinner')) return;
    const stay = doc.chart.notes.filter(x => x.col < to);
    index.push({ map: file, source, rekeyed: put(`map${n}.keys.osu`, writeOsu(doc, stay, { keys: to })), keys: to, notes: stay.length });
  });
}
writeFileSync(`${out}/list.txt`, list.join('\n') + '\n');
writeFileSync(`${out}/index.json`, JSON.stringify(index));
console.log(`${list.length} files, ${index.length} cases`);
