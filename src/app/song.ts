/** An opened file and the difficulties being edited in it. No DOM. */
import type { OsuDoc } from '../core/osu';
import { blankOsu, canSetFields, isUntouched, parseOsu, setFields, writeOsu } from '../core/osu';
import { renderNotes } from '../core/osu/render';
import { OSU } from '../core/numbers';
import { exportedNotes, starRating } from '../core/stars';
import type { Note } from '../core/types';
import { ChartDoc, NoteIndex, ScrollCache, SnapGrid } from '../core/time';
import { type Difficulty, exportOsz, fileNameOf, findFile, findStoryboard, nameKey, nameOf, openOsz, type OszSet, readEntry, storyboardNameOf } from '../core/zip';
import { EDIT, SAVE } from '../data/config';
import { EditView, type Fixed } from '../view/edit-view';
import type { PlayChart } from '../view/play-draw';
import { bpmRange, countChanges, marksOf, linesOf, measureCounter, omittedLines, onKeptLines } from './notes';
import { type Change, CHART_FIELDS, type ChartValues, fieldsFor, oneLine, type Problem, type Setting, Settings, SONG_FIELDS, type SongValues, valuesOf } from './settings';

const fixedIn = (doc: OsuDoc): Fixed[] =>
  doc.issues.flatMap(i => (i.time !== null && i.col !== null ? [{ col: i.col, time: i.time, end: i.end }] : []));

/** An edited chart as it is kept: its text, and the line of the opened file each note stands for. */
export interface KeptChart {
  bytes: Uint8Array;
  /** missing in records of the first builds */
  lines?: (number | null)[];
  /** notes that a smaller key count took away, on their lines of the opened file: they return with their lanes */
  beyond?: Omit<Note, 'id'>[];
}

export class OpenChart {
  readonly chart: ChartDoc;
  readonly grid: SnapGrid;
  readonly view: EditView;
  readonly measureAt: (time: number) => number;
  readonly marks;
  readonly editable: boolean;
  /** sliders and spinners of the file, as lazer plays them */
  fixed: readonly Fixed[];
  private readonly scrolls: ScrollCache;
  private readonly omitted: Set<number>;
  private songMs = 0;

  readonly doc: OsuDoc;

  constructor(
    readonly diff: Difficulty,
    /** the text kept from last time, if there is one */
    kept?: KeptChart,
  ) {
    const doc = (this.doc = diff.doc!);
    const { points } = doc.chart;
    const now = kept ? parseOsu(kept.bytes).chart : doc.chart;
    const notes = kept ? onKeptLines(doc.chart.notes, now.notes, kept.lines) : doc.chart.notes;
    this.editable = doc.readOnly.length === 0;
    this.chart = new ChartDoc({ keys: now.keys, points, notes }, undefined, doc.chart.notes, kept?.beyond);
    this.grid = new SnapGrid(points);
    this.measureAt = measureCounter(this.grid);
    this.marks = marksOf(points);
    this.omitted = omittedLines(doc);
    this.fixed = fixedIn(doc);
    this.scrolls = new ScrollCache(doc.sliderMultiplier);
    const beat = bpmRange(points, this.lastTime).common;
    this.view = new EditView(this.chart, this.grid, beat, 0, 1, this.fixed);
    this.updateRange();
    this.view.jump(this.firstTime);
  }

  /** HP and OD draw the lots for the lanes of spinners. */
  follow({ hp, od }: Partial<ChartValues>): void {
    if (!this.doc.issues.some(i => i.kind === 'spinner')) return;
    this.fixed = this.view.fixed = fixedIn(parseOsu(setFields(this.doc.original, fieldsFor(this.doc, { hp, od }))));
  }

  /** Of everything lazer plays, whether it can be edited here or not. */
  private get lastTime(): number | null {
    const ends = [this.chart.notes.lastTime(), ...this.fixed.map(f => f.end ?? f.time)].filter(t => t !== null);
    return ends.length ? ends.reduce((a, b) => Math.max(a, b)) : null;
  }
  /** An empty chart begins at its first red line. */
  private get firstTime(): number {
    const first = this.fixed.reduce((t, f) => Math.min(t, f.time), this.chart.notes.sorted[0]?.time ?? Infinity);
    return first === Infinity ? Math.max(0, this.grid.sections[0]?.time ?? 0) : first;
  }

  setSongLength(ms: number): void {
    this.songMs = ms;
    this.updateRange();
  }
  /** Where the view may go: from 0 (or an earlier first note) to the end of the song (or a later last note). */
  updateRange(): void {
    const last = this.lastTime ?? 0;
    const tail = this.songMs ? 0 : EDIT.tailBeats * this.view.beat;
    this.view.setRange(Math.min(0, this.firstTime), Math.max(this.songMs, last + tail));
  }
  get endTime(): number {
    return Math.max(this.songMs, this.lastTime ?? 0);
  }

  playChart(): PlayChart {
    const { notes, points } = this.chart;
    const last = this.lastTime;
    const others = this.fixed.map((f, i): Note => ({ ...f, id: -1 - i, line: null }));
    return {
      lanes: this.chart.keys,
      notes: others.length ? new NoteIndex([...notes.sorted, ...others]) : notes,
      scroll: this.scrolls.get(points, last),
      measures: this.grid.playMeasures(this.firstTime, last ?? this.endTime, this.omitted),
    };
  }

  /** Its text with notes and key count, unchecked, which is a quarter of the work: for autosaving between two taps. */
  draft(): KeptChart {
    const { notes: { sorted }, beyond, keys } = this.chart;
    return {
      bytes: renderNotes(this.doc, sorted, keys), lines: linesOf(sorted),
      ...(beyond.length && { beyond: beyond.map(({ col, time, end, line }) => ({ col, time, end, line })) }),
    };
  }
  /** Compared with the file that was opened, not with the last visit. */
  changes(): { added: number; removed: number } {
    return countChanges(this.doc.chart.notes, this.chart.notes.sorted);
  }
  get untouched(): boolean {
    return this.chart.keys === this.doc.chart.keys && isUntouched(this.doc, this.chart.notes.sorted);
  }
}

/** A difficulty made here: the text it began with. What was done to it since is kept as for any other. */
export interface MadeChart {
  index: number;
  bytes: Uint8Array;
}

/** Everything about a song that is not in the opened file. */
export interface KeptSong {
  /** difficulties with other notes or another key count */
  charts: ({ index: number } & KeptChart)[];
  /** changed name, HP and OD */
  settings: ({ index: number } & Partial<ChartValues>)[];
  /** changed values of the whole song */
  info: Partial<SongValues>;
  made: MadeChart[];
  /** where a chart was last left in EDIT */
  place: { index: number; time: number } | null;
}

/** What exporting would change in one difficulty, or that it is new. */
export interface ChartSummary {
  index: number;
  /** its name now */
  name: string;
  made: boolean;
  /** compared with the file, or with what a made one began with */
  added: number;
  removed: number;
  /** all notes there are now */
  notes: number;
  /** name, HP, OD and key count */
  changes: Change[];
}

export class Song {
  readonly set: OszSet;
  readonly charts = new Map<number, OpenChart>();
  /** the difficulties of the file, then the ones made here; `entry.index` is their key everywhere */
  readonly difficulties: Difficulty[];
  /** Title, Artist, ... of all difficulties together */
  readonly info: Settings<SongValues>;
  private readonly own = new Map<number, Settings<ChartValues>>();
  private readonly made = new Map<number, Uint8Array>();
  private readonly rated = new WeakMap<OsuDoc, { state: string; stars: number | null }>();
  private edits = 0;
  private lastOpened: number | null = null;
  private keptPlace: KeptSong['place'];

  constructor(
    readonly name: string,
    readonly bytes: Uint8Array,
    readonly key: string,
    kept: Partial<KeptSong> = {},
  ) {
    this.set = openOsz(bytes);
    this.info = new Settings<SongValues>(() => this.songValues(), SONG_FIELDS, kept.info, () => this.edits++);
    this.difficulties = [...this.set.difficulties];
    for (const { index, bytes: text } of kept.made ?? []) this.addMade(index, text);
    for (const { index, ...values } of kept.settings ?? []) this.newSettings(index, values);
    for (const c of kept.charts ?? []) {
      const diff = this.find(c.index);
      if (diff?.doc) this.charts.set(c.index, this.newChart(diff, c));
    }
    this.keptPlace = kept.place && this.find(kept.place.index) ? kept.place : null;
  }

  /** What the song is called on the screens, with the changes made here: as written in its own language, else romanised, else as the file. */
  get heading(): { title: string; artist: string; creator: string } {
    const now = (field: 'title' | 'titleUnicode' | 'artist' | 'artistUnicode' | 'creator'): string => this.info.get(field).value;
    return {
      title: now('titleUnicode') || now('title') || this.name.replace(/\.(osz|olz)$/i, ''),
      artist: now('artistUnicode') || now('artist'),
      creator: now('creator'),
    };
  }

  /** Of every difficulty that the info of the song goes into, new ones too: one made from a file that is left alone may say other things. */
  private songValues(): SongValues[] {
    const docs = this.difficulties.flatMap(d => d.doc ?? []);
    const open = docs.filter(canSetFields);
    const values: SongValues[] = (open.length ? open : docs).map(valuesOf);
    return values.length ? values : [{ title: '', titleUnicode: '', artist: '', artistUnicode: '', creator: '', source: '', tags: '', preview: OSU.defaultPreviewTime }];
  }
  private find(index: number): Difficulty | undefined {
    return this.difficulties.find(d => d.entry.index === index);
  }
  private docOf(index: number): OsuDoc {
    const doc = this.find(index)?.doc;
    if (!doc) throw new RangeError(`no chart ${index}`);
    return doc;
  }
  private newChart(diff: Difficulty, kept?: KeptChart): OpenChart {
    const chart = new OpenChart(diff, kept);
    chart.follow(this.own.get(diff.entry.index)?.values ?? {});
    return chart;
  }
  private at(index: number): OpenChart {
    let c = this.charts.get(index);
    if (!c) {
      this.docOf(index);
      c = this.newChart(this.find(index)!);
      this.charts.set(index, c);
    }
    return c;
  }

  /** The chart for EDIT and PLAY; from then on it is the one that `place` tells of. */
  chart(index: number): OpenChart {
    const c = this.at(index);
    this.lastOpened = index;
    return c;
  }
  /** Where a chart was last left in EDIT, also on an earlier visit: the row there, for PLAY may stop between two. Never before 0. */
  get place(): KeptSong['place'] {
    if (this.lastOpened === null) return this.keptPlace;
    const { view } = this.charts.get(this.lastOpened)!;
    return { index: this.lastOpened, time: Math.max(0, Math.round(view.snap(view.line).exact)) };
  }

  /** Goes up with every edit of anything: compare it to know whether something changed. */
  get revision(): number {
    let sum = this.edits;
    for (const c of this.charts.values()) sum += c.chart.revision;
    return sum;
  }

  // ---- settings ----
  /** Name, HP and OD of a mania difficulty; null where they cannot be changed. */
  settings(index: number): Settings<ChartValues> | null {
    const doc = this.docOf(index);
    if (!canSetFields(doc) || doc.chart.mode !== OSU.maniaMode) return null;
    return this.own.get(index) ?? this.newSettings(index, {});
  }
  private newSettings(index: number, kept: Partial<ChartValues>): Settings<ChartValues> | null {
    const doc = this.find(index)?.doc;
    if (!doc) return null;
    const settings: Settings<ChartValues> = new Settings<ChartValues>(() => [valuesOf(doc)], CHART_FIELDS, kept, () => {
      this.edits++;
      this.charts.get(index)?.follow(settings.values);
    }, (field, value) => (field === 'name' ? this.checkName(value as string, index) : null));
    this.own.set(index, settings);
    return settings;
  }
  /** The difficulties of the file that the settings of the whole song cannot be written into. */
  get leftAlone(): Difficulty[] {
    return this.set.difficulties.filter(d => !d.doc || !canSetFields(d.doc));
  }

  /** The name of a difficulty as it is now. */
  nameOf(index: number): string {
    return this.own.get(index)?.get('name').value ?? this.docOf(index).info.difficulty;
  }
  /** Whether a difficulty (or a new one) may be called this. Its own old name is only refused when another one took it. */
  checkName(name: string, index: number | null = null): Problem | null {
    const text = oneLine(name);
    const back = index !== null && text === this.docOf(index).info.difficulty;
    const taken = this.difficulties.some(d => {
      const other = d.entry.index;
      if (!d.doc || other === index || fileKey(this.nameOf(other)) !== fileKey(text)) return false;
      return !back || this.made.has(other) || this.own.get(other)?.get('name').changed === true;
    });
    if (taken) return 'taken';
    return text === '' && !back ? 'empty' : text.length > OSU.maxFieldChars ? 'too-long' : null;
  }
  /** Names that more than one difficulty has already in the file. lazer imports them, but its editor may refuse to save them. */
  get sameNames(): string[] {
    const names = this.difficulties.flatMap(d => (d.doc ? [this.nameOf(d.entry.index)] : []));
    const twice = names.filter((n, i) => names.findIndex(o => fileKey(o) === fileKey(n)) !== i);
    return [...new Set(twice)];
  }

  /** Whether one of the others has its name. */
  sharesName(index: number): boolean {
    const key = fileKey(this.nameOf(index));
    return this.difficulties.some(d => d.doc && d.entry.index !== index && fileKey(this.nameOf(d.entry.index)) === key);
  }
  isMania(index: number): boolean {
    return this.docOf(index).chart.mode === OSU.maniaMode;
  }
  /** All notes a difficulty has now. */
  notesOf(index: number): readonly Note[] {
    return this.charts.get(index)?.chart.notes.sorted ?? this.docOf(index).chart.notes;
  }

  /**
   * The star rating lazer gives a difficulty as it would be exported now; null for other modes and what lazer, or this
   * app, cannot open. Computed again only after an edit of that chart, so a list may ask on every drawing.
   */
  stars(index: number): number | null {
    const doc = this.find(index)?.doc;
    if (!doc) return null;
    const chart = this.charts.get(index)?.chart;
    // HP and OD draw the lots for the lanes of spinners; nothing else but notes and key count matters
    const { hp, od } = (doc.issues.some(i => i.kind === 'spinner') && this.own.get(index)?.values) || {};
    const state = [chart?.revision ?? 0, hp, od].join();
    const known = this.rated.get(doc);
    if (known?.state === state) return known.stars;
    const now = hp === undefined && od === undefined ? doc : { ...doc, issues: parseOsu(setFields(doc.original, fieldsFor(doc, { hp, od }))).issues };
    const notes = exportedNotes(now, this.notesOf(index));
    const stars = notes && starRating(notes, this.keys(index).value);
    this.rated.set(doc, { state, stars });
    return stars;
  }

  // ---- key count ----
  keys(index: number): Setting<number> {
    const original = this.docOf(index).chart.keys;
    const value = this.charts.get(index)?.chart.keys ?? original;
    return { value, original, changed: value !== original, mixed: false };
  }
  /** Not in view-only charts, nor with sliders or spinners: those lines cannot be written for another key count. */
  canSetKeys(index: number): boolean {
    const doc = this.docOf(index);
    return doc.readOnly.length === 0 && !doc.issues.some(i => i.kind === 'slider' || i.kind === 'spinner');
  }
  /** How many notes setKeys() would delete. */
  notesLost(index: number, keys: number): number {
    return this.at(index).chart.notesBeyond(keys);
  }
  /** One undo step of the chart. Notes keep their lanes; those without one are deleted. */
  setKeys(index: number, keys: number): boolean {
    const { min, max } = OSU.editableKeys;
    if (!this.canSetKeys(index) || !Number.isInteger(keys) || keys < min || keys > max) return false;
    const chart = this.at(index);
    if (!chart.chart.setKeys(keys)) return false;
    chart.updateRange();
    return true;
  }

  // ---- new difficulties ----
  /** A copy can be made of everything whose lines can be changed, view-only charts and other modes too. */
  canCopy(index: number): boolean {
    const doc = this.find(index)?.doc;
    return !!doc && canSetFields(doc);
  }
  /** A blank mania chart can be made from everything lazer opens. */
  canBlank(index: number): boolean {
    const doc = this.find(index)?.doc;
    return !!doc && !doc.readOnly.includes('refused');
  }
  /** Lowest free one of "name", "name (1)", ... like in lazer: "Hard (copy)", and "7K" for a blank chart. */
  suggestName(index: number, kind: 'copy' | 'blank', keys: number = this.keys(index).value): string {
    const name = kind === 'copy' ? `${this.nameOf(index)} (copy)` : `${keys}K`;
    for (let n = 0; ; n++) {
      const text = n ? `${name} (${n})` : name;
      if (this.checkName(text) !== 'taken') return text;
    }
  }
  /**
   * A new difficulty with everything another one has now. Returns its index. The name must have passed checkName().
   * Other `keys` are its first undo step: what goes with them can still come back.
   */
  copy(index: number, name: string, keys: number = this.keys(index).value): number {
    // Settings of the whole song stay outside, as with every other difficulty: they can still be taken back.
    const made = this.make(name, this.write(this.docOf(index), index, {}));
    this.setKeys(made, keys);
    return made;
  }
  /** A new mania difficulty without notes: song, timing and settings of another one, which may be of any mode. */
  blank(index: number, keys: number, name: string): number {
    const doc = this.docOf(index);
    const { name: _, ...values } = this.own.get(index)?.values ?? {};
    const bytes = blankOsu(doc, keys);
    return this.make(name, setFields(bytes, fieldsFor(parseOsu(bytes), values)));
  }
  private make(name: string, bytes: Uint8Array): number {
    const problem = this.checkName(name);
    if (problem) throw new RangeError(`name: ${problem}`);
    // lazer takes the ID of the set from its first .osu
    const setId = this.set.difficulties[0]?.doc?.info.beatmapSetId ?? -1;
    const text = setFields(bytes, [
      { section: 'Metadata', key: 'Version', value: oneLine(name) },
      { section: 'Metadata', key: 'BeatmapID', value: '0' },
      { section: 'Metadata', key: 'BeatmapSetID', value: String(setId) },
    ]);
    const index = Math.max(SAVE.madeFrom, ...this.difficulties.map(d => d.entry.index + 1));
    this.addMade(index, text.slice());
    this.edits++;
    return index;
  }
  private addMade(index: number, bytes: Uint8Array): void {
    const doc = parseOsu(bytes);
    this.made.set(index, bytes);
    this.difficulties.push({
      entry: { index, name: '' }, doc, error: null, nested: false,
      audio: findFile(this.set, doc.info.audio), background: findFile(this.set, doc.info.background),
    });
  }
  isMade(index: number): boolean {
    return this.made.has(index);
  }
  /** Deletes a difficulty made here, for good. Those of the file stay. */
  remove(index: number): boolean {
    if (!this.made.delete(index)) return false;
    this.edits += 1 + (this.charts.get(index)?.chart.revision ?? 0);
    this.difficulties.splice(this.difficulties.findIndex(d => d.entry.index === index), 1);
    this.charts.delete(index);
    this.own.delete(index);
    if (this.lastOpened === index) this.lastOpened = null;
    if (this.keptPlace?.index === index) this.keptPlace = null;
    this.info.tidy();
    return true;
  }

  // ---- keeping and exporting ----
  /** What to keep on the phone. */
  keep(): KeptSong {
    const own = [...this.own].map(([index, s]) => ({ index, ...s.values }));
    return {
      charts: [...this.charts].filter(([, c]) => !c.untouched || c.chart.beyond.length).map(([index, c]) => ({ index, ...c.draft() })),
      settings: own.filter(s => Object.keys(s).length > 1),
      info: this.info.values,
      made: [...this.made].map(([index, bytes]) => ({ index, bytes })),
      place: this.place,
    };
  }

  /** What exporting would change, per difficulty. The settings of the whole song are in `info.changes()`. */
  summary(): ChartSummary[] {
    return this.difficulties.flatMap(({ entry: { index }, doc }) => {
      if (!doc) return [];
      const chart = this.charts.get(index);
      const { added, removed } = chart?.changes() ?? { added: 0, removed: 0 };
      const keys = this.keys(index);
      const changes: Change[] = [...(this.own.get(index)?.changes() ?? []), ...(keys.changed ? [{ field: 'keys' as const, from: keys.original, to: keys.value }] : [])];
      const made = this.made.has(index);
      if (!made && !added && !removed && !changes.length) return [];
      return [{ index, name: this.nameOf(index), made, added, removed, notes: chart?.chart.notes.size ?? doc.chart.notes.length, changes }];
    });
  }
  /** False when exporting gives back the opened file. */
  get changed(): boolean {
    return this.summary().length > 0 || this.info.changes().length > 0;
  }

  /** One .osu as it is now, read back and compared. */
  private write(doc: OsuDoc, index: number, info: Partial<SongValues>): Uint8Array {
    if (!canSetFields(doc)) return doc.original;
    const chart = this.charts.get(index)?.chart;
    const values = { ...info, ...this.own.get(index)?.values };
    return writeOsu(doc, chart?.notes.sorted ?? doc.chart.notes, { keys: chart?.keys, fields: fieldsFor(doc, values) });
  }

  /** The new file, opened again and compared before anyone gets it. */
  export(): Uint8Array {
    const now = new Map<number, Uint8Array>();
    for (const { entry, doc } of this.difficulties) if (doc) now.set(entry.index, this.write(doc, entry.index, this.info.values));
    const files = this.fileNames();
    const old = this.set.zip.entries;
    const add = [...this.made.keys()].map(index => ({ name: files.get(index)!, data: now.get(index)! }));
    const charts = new Map([...now].filter(([index]) => !this.made.has(index)));
    const rename = new Map([...files].filter(([index]) => !this.made.has(index)));
    const out = exportOsz(this.set, charts, add, rename);
    if (out === this.bytes) return out;

    const again = openOsz(out);
    const same = again.zip.entries.length === old.length + add.length && again.zip.entries.every((e, i) => {
      const was = old[i];
      if (!was) return e.name === add[i - old.length]!.name && equal(readEntry(e), add[i - old.length]!.data);
      const text = charts.get(i);
      return e.name === (rename.get(i) ?? nameOf(this.set, was)) && (text ? equal(readEntry(e), text) : e.crc === was.crc && equal(e.packed, was.packed));
    });
    if (!same || again.clashes.length !== this.set.clashes.length || !this.readsBack(again)) throw new Error('export differs');
    return out;
  }
  /** Whether every difficulty of a written file says what is on the screens. */
  private readsBack(again: OszSet): boolean {
    const read = again.difficulties.slice();
    return again.difficulties.length === this.difficulties.length && this.difficulties.every(({ entry: { index }, doc }, i) => {
      const got = read[i]!.doc;
      if (!doc || !canSetFields(doc)) return !doc === !got;
      if (!got || got.chart.keys !== this.keys(index).value || got.chart.notes.length !== (this.charts.get(index)?.chart.notes.size ?? doc.chart.notes.length)) return false;
      const wanted = { ...valuesOf(doc), ...this.info.values, ...this.own.get(index)?.values };
      // Writing it all once more changes nothing.
      return writeOsu(got, got.chart.notes, { fields: fieldsFor(got, wanted) }) === got.original;
    });
  }
  /**
   * Names of the files to add and to rename. A file goes with the name of its difficulty and with the info of the song,
   * as in lazer's editor, if its name was osu!'s own. That editor cannot save a difficulty while another one lies in
   * the file it wants, so such a one makes room; and the storyboard of the set is only found under the names of now.
   */
  private fileNames(): Map<number, string> {
    const { set } = this;
    const old = new Map(set.zip.entries.filter(e => !e.directory).map(e => [e.index, nameOf(set, e)]));
    const wanted = new Map<number, string>();
    const want = (index: number, name: string): void => {
      wanted.set(index, name);
      old.delete(index);
    };
    const charts = this.difficulties.flatMap(({ entry: { index }, doc }) => {
      if (!doc) return [];
      const info = canSetFields(doc) ? this.info.values : {};
      return [{ index, own: set.root + fileNameOf(doc.info), name: set.root + fileNameOf({ ...doc.info, ...info, difficulty: this.nameOf(index) }) }];
    });
    const needed = new Set<string>();
    for (const { index, own, name } of charts) {
      if (this.made.has(index) || (old.get(index) === own && name !== own)) want(index, name);
      if (wanted.has(index) || this.own.get(index)?.get('name').changed) needed.add(nameKey(name));
    }
    for (const { index, name } of charts) if (old.has(index) && needed.has(nameKey(old.get(index)!)) && !needed.has(nameKey(name))) want(index, name);

    const taken = new Set([...old.values()].map(nameKey));
    for (const [index, file] of wanted) {
      let free = file;
      for (let n = 1; taken.has(nameKey(free)); n++) free = file.replace(/\.osu$/, ` (${n}).osu`);
      taken.add(nameKey(free));
      wanted.set(index, free);
    }
    const { storyboard } = this;
    if (storyboard && !taken.has(nameKey(storyboard.name))) wanted.set(storyboard.index, storyboard.name);
    return wanted;
  }
  /** The storyboard of the whole set and the name lazer will look for, when that is another one now. */
  private get storyboard(): { index: number; name: string } | null {
    const found = findStoryboard(this.set);
    if (!found || !canSetFields(found.doc)) return null;
    const name = this.set.root + storyboardNameOf(found.doc, this.info.values);
    return nameKey(name) === nameKey(nameOf(this.set, found.entry)) ? null : { index: found.entry.index, name };
  }
  /** It cannot get that name, for another file has it: lazer will take that one. */
  get losesStoryboard(): boolean {
    const { storyboard } = this;
    return storyboard !== null && !this.fileNames().has(storyboard.index);
  }
}

/** Two names with the same key give the same file name, in which lazer does not tell capitals apart. */
const fileKey = (name: string): string => nameKey(fileNameOf({ artist: '', title: '', creator: '', difficulty: name }));

function equal(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
