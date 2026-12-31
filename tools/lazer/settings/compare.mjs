// Usage: node compare.mjs <out folder of gen> <out.jsonl of files/dump>
import { readFileSync } from 'node:fs';

const [dir, dump] = process.argv.slice(2);
const index = JSON.parse(readFileSync(`${dir}/index.json`, 'utf8'));
const lazer = readFileSync(dump, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const counts = {};
let bad = 0;
const check = (what, c, a, b) => {
  counts[what] = (counts[what] ?? 0) + 1;
  const [x, y] = [JSON.stringify(a), JSON.stringify(b)];
  if (x !== y && ++bad <= 25) console.log('DIFFERS', what, c.map ?? `${c.set} ${c.name}`, '\n  lazer:', x?.slice(0, 400), '\n  want: ', y?.slice(0, 400));
};
const byPlace = notes => notes.slice().sort((a, b) => a[1] - b[1] || a[0] - b[0] || (a[2] ?? 0) - (b[2] ?? 0) || (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
/** kiai over time: only where it changes */
const kiai = o => o.effect.reduce((l, [t, , k]) => ((l.at(-1)?.[1] ?? false) === k ? l : [...l, [t, k]]), []);
const speed = o => o.effect.reduce((l, [t, s]) => ((l.at(-1)?.[1] ?? 1) === s ? l : [...l, [t, s]]), []);
const same = (c, a, b, except = []) => {
  for (const k of ['version', 'ruleset', 'misc', 'timing', 'effect', 'difficulty', 'sample', 'story']) if (!except.includes(k)) check(`the rest: ${k}`, c, a[k], b[k]);
  check('no new unreadable line', c, a.dropped.length, b.dropped.length);
};

for (const c of index) {
  if (c.error) { console.log('not made', c.map, c.error); continue; }
  if (c.map) {
    const was = lazer[c.source];
    if (was.error) { counts['source refused by lazer'] = (counts['source refused by lazer'] ?? 0) + 1; continue; }
    const now = lazer[c.blank ?? c.fields ?? c.rekeyed];
    check('opens', c, now.error, undefined);
    if (now.error) continue;
    if ('blank' in c) {
      check('blank: keys', c, [now.keys, now.ruleset, now.version, now.notes?.length], [c.keys, 3, 14, 0]);
      check('blank: red lines', c, now.timing, was.timing);
      check('blank: kiai', c, kiai(now), kiai(was));
      check('blank: SV', c, speed(now), was.ruleset === 3 ? speed(was) : []);
      // it gets its own name later
      check('blank: metadata', c, { ...now.meta, BeatmapID: 0, Version: '' }, { ...was.meta, BeatmapID: 0, Version: '', SetID: was.meta.SetID ?? -1 });
      check('blank: ID', c, now.meta.BeatmapID, 0);
      check('blank: difficulty', c, { ...now.diff, CircleSize: 0 }, { ...was.diff, CircleSize: 0 });
      check('blank: settings', c, { ...now.misc, Breaks: 0 }, { ...was.misc, Breaks: 0 });
      check('blank: no breaks', c, now.misc.Breaks, []);
      check('blank: storyboard', c, now.story, was.story);
      check('blank: all readable', c, now.dropped, []);
    } else if ('fields' in c) {
      const v = c.values;
      check('fields: metadata', c, now.meta, { ...was.meta, Title: v.title, TitleUnicode: v.titleUnicode, Tags: v.tags, PreviewTime: v.preview, ...(v.name ? { Version: v.name } : {}) });
      // AR, which mania does not use, is OD where it has no line
      if (now.diff.ApproachRate === now.diff.OverallDifficulty) now.diff.ApproachRate = was.diff.ApproachRate;
      check('fields: difficulty', c, now.diff, { ...was.diff, ...(v.name ? { DrainRate: v.hp, OverallDifficulty: v.od } : {}) });
      check('fields: objects', c, now.raw, was.raw);
      same(c, now, was);
    } else {
      check('keys: count', c, [now.keys, now.notes.length], [c.keys, c.notes]);
      check('keys: lanes, times, sounds', c, byPlace(now.notes), byPlace(was.notes.filter(n => n[0] < c.keys)));
      check('keys: metadata', c, now.meta, was.meta);
      same(c, now, was);
    }
    continue;
  }
  const now = lazer[c.after];
  check('opens', c, now.error, undefined);
  if (now.error) continue;
  const m = now.meta;
  // without a line for it lazer says "Unknown", the app nothing; an empty value is not written into such a file
  for (const [k, key] of [['title', 'Title'], ['artist', 'Artist']]) if (c[k] === '' && m[key] === 'Unknown') m[key] = '';
  check('names, tags, preview', c, [m.Title, m.TitleUnicode, m.Artist, m.ArtistUnicode, m.Creator, m.Source, m.Tags, m.PreviewTime, m.Version], [c.title, c.titleUnicode, c.artist, c.artistUnicode, c.creator, c.source, c.tags, c.preview, c.name]);
  if (c.hp !== null) check('HP, OD', c, [now.diff.DrainRate, now.diff.OverallDifficulty], [c.hp, c.od]);
  if (c.mania) check('keys', c, now.keys, c.keys);
  if (c.made) check('IDs of a new one', c, [m.BeatmapID, now.ruleset === 3 || c.before !== null], [0, true]);
  if (c.before === null) {
    check('blank: empty', c, [now.notes.length, now.version, now.dropped.length], [0, 14, 0]);
    continue;
  }
  const was = lazer[c.before];
  same(c, now, was);
  if (!c.mania) { check('objects of other modes', c, now.raw, was.raw); continue; }
  const left = c.notes.map(n => JSON.stringify(n));
  const stay = was.notes.filter(n => { const i = left.indexOf(JSON.stringify([n[0], n[1], n[2]])); if (i >= 0) left.splice(i, 1); return i >= 0; });
  check('lanes, times, sounds', c, byPlace(now.notes), byPlace(stay));
  check('no note left over', c, left, []);
}
console.log(counts);
console.log(bad ? `${bad} differ` : 'all the same');
process.exitCode = bad ? 1 : 0;
