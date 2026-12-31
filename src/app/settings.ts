/** Settings of a difficulty and of the whole song: what the file says, what the mapper made of it. No DOM. */
import { type FieldChange, type OsuDoc, trim } from '../core/osu';
import { OSU } from '../core/numbers';

export interface ChartValues {
  name: string;
  hp: number;
  od: number;
}
/** The same for all difficulties of a set. */
export interface SongValues {
  title: string;
  titleUnicode: string;
  artist: string;
  artistUnicode: string;
  creator: string;
  source: string;
  tags: string;
  /** ms; -1 = none */
  preview: number;
}
export type Values = ChartValues & SongValues;

/** Why a value is not taken. The one before stays. */
export type Problem =
  /** a difficulty needs a name */
  | 'empty'
  /** another difficulty has this name, or one that gives the same file name: lazer's editor could save neither */
  | 'taken'
  /** Title and Artist: letters, digits and signs of ASCII only, like in lazer's editor */
  | 'not-romanised'
  | 'range'
  | 'too-long';

export interface Setting<T> {
  value: T;
  /** the value of the file; for the whole song, of its first difficulty */
  original: T;
  changed: boolean;
  /** the difficulties of the file do not agree on it */
  mixed: boolean;
}

export interface Change {
  field: keyof Values | 'keys';
  from: string | number;
  to: string | number;
}

export const valuesOf = ({ info }: OsuDoc): Values => ({
  name: info.difficulty,
  hp: info.hp,
  od: info.od,
  title: info.title,
  titleUnicode: info.titleUnicode,
  artist: info.artist,
  artistUnicode: info.artistUnicode,
  creator: info.creator,
  source: info.source,
  tags: info.tags,
  preview: info.previewTime,
});

const LINES: Record<keyof Values, [FieldChange['section'], string]> = {
  name: ['Metadata', 'Version'],
  hp: ['Difficulty', 'HPDrainRate'],
  od: ['Difficulty', 'OverallDifficulty'],
  title: ['Metadata', 'Title'],
  titleUnicode: ['Metadata', 'TitleUnicode'],
  artist: ['Metadata', 'Artist'],
  artistUnicode: ['Metadata', 'ArtistUnicode'],
  creator: ['Metadata', 'Creator'],
  source: ['Metadata', 'Source'],
  tags: ['Metadata', 'Tags'],
  preview: ['General', 'PreviewTime'],
};

/** The lines to write into this file. One that says the same already is left as it is, also `8.0` for 8. */
export function fieldsFor(doc: OsuDoc, values: Partial<Values>): FieldChange[] {
  const now = valuesOf(doc);
  return (Object.keys(values) as (keyof Values)[]).flatMap(k => {
    if (values[k] === undefined || values[k] === now[k]) return [];
    const [section, key] = LINES[k];
    return [{ section, key, value: k === 'preview' ? previewText(doc, values[k] as number) : String(values[k]) }];
  });
}

/** Files of old versions count from 24 ms earlier. There, 23 ms would be written as -1, which is "none". */
function previewText(doc: OsuDoc, ms: number): string {
  if (ms === OSU.defaultPreviewTime || doc.chart.version >= OSU.firstUnshiftedVersion) return String(ms);
  const text = ms - OSU.oldVersionShiftMs;
  return String(text === OSU.defaultPreviewTime ? text - 1 : text);
}

/** lazer's rule for Title and Artist: ASCII without control characters. */
export const isRomanised = (text: string): boolean => /^[\x20-\x7e]*$/.test(text);
/** What is left of a text there: lazer's fields do not take the other characters at all. */
export const romanised = (text: string): string => text.replace(/[^\x20-\x7e]/g, '');

/** As it can stand in one line of a file: pasted line breaks become spaces, and none at the ends. */
export const oneLine = (text: string): string => trim(text.replace(/[\0-\x1f\x7f]+/g, ' ').replace(/\p{Surrogate}/gu, ''));

/** The next value on the scale of HP and OD, also from one between two steps. */
export function stepOf(value: number, direction: 1 | -1): number {
  const at = value * OSU.difficultySteps;
  const next = direction > 0 ? Math.floor(at + 1e-6) + 1 : Math.ceil(at - 1e-6) - 1;
  return Math.min(OSU.maxDifficulty, Math.max(0, next / OSU.difficultySteps));
}

function clean(field: keyof Values, value: string | number): string | number {
  if (typeof value === 'string') return oneLine(value);
  return field === 'preview' ? Math.round(value) + 0 : Math.round(value * OSU.difficultySteps) / OSU.difficultySteps + 0;
}

function problemOf(field: keyof Values, value: string | number): Problem | null {
  if (typeof value === 'number') {
    const [low, high] = field === 'preview' ? [OSU.defaultPreviewTime, OSU.maxNumber] : [0, OSU.maxDifficulty];
    return value >= low && value <= high ? null : 'range'; // NaN too
  }
  if (value.length > OSU.maxFieldChars) return 'too-long';
  if (field === 'name' && value === '') return 'empty';
  return (field === 'title' || field === 'artist') && !isRomanised(value) ? 'not-romanised' : null;
}

/** Values over those of one chart, or of several that shall agree. Nothing is kept for a value that is their own. */
export class Settings<V extends Partial<Values>> {
  private own: Partial<V>;

  constructor(
    /** the values without any change; the first one counts as the original. Asked anew, for charts come and go. */
    private readonly charts: () => readonly V[],
    /** the fields it is about */
    readonly fields: readonly (keyof V & keyof Values)[],
    kept: Partial<V> = {},
    private readonly touched: () => void = () => {},
    /** rules that need to know the other difficulties */
    private readonly refuses: (field: keyof V, value: V[keyof V]) => Problem | null = () => null,
  ) {
    this.own = Object.fromEntries(fields.filter(f => kept[f] !== undefined).map(f => [f, kept[f]])) as Partial<V>;
  }

  private allHave(field: keyof V & keyof Values, value: unknown): boolean {
    return this.charts().every(c => c[field] === value);
  }
  /** Charts have come or gone: what they all say by themselves is no change any more. */
  tidy(): void {
    for (const f of this.fields) if (this.own[f] !== undefined && this.allHave(f, this.own[f])) delete this.own[f];
  }

  get<K extends keyof V & keyof Values>(field: K): Setting<V[K]> {
    const original = this.charts()[0]![field];
    const own = this.own[field];
    return {
      value: own === undefined ? original : (own as V[K]),
      original,
      changed: own !== undefined,
      mixed: !this.allHave(field, original),
    };
  }

  /** What would stand against a value. */
  check<K extends keyof V & keyof Values>(field: K, value: V[K]): Problem | null {
    const v = clean(field, value as string | number);
    return problemOf(field, v) ?? this.refuses(field, v as V[K]);
  }

  /** Counts at once. Null when it is taken; else nothing has changed. Spaces at the ends do not count. */
  set<K extends keyof V & keyof Values>(field: K, value: V[K]): Problem | null {
    const v = clean(field, value as string | number) as V[K];
    if (this.allHave(field, v)) return this.reset(field);
    const problem = this.check(field, value);
    if (problem || this.own[field] === v) return problem;
    this.own[field] = v;
    this.touched();
    return null;
  }

  /** Back to the file's value. Only a name can be refused: when another difficulty has it by now. */
  reset(field: keyof V & keyof Values): Problem | null {
    if (this.own[field] === undefined) return null;
    const problem = this.refuses(field, this.charts()[0]![field]);
    if (problem) return problem;
    delete this.own[field];
    this.touched();
    return null;
  }

  /** The changed values. */
  get values(): Partial<V> {
    return { ...this.own };
  }

  changes(): Change[] {
    return this.fields.filter(f => this.own[f] !== undefined).map(field => {
      const { value, original } = this.get(field);
      return { field, from: original as string | number, to: value as string | number };
    });
  }
}

export const CHART_FIELDS: readonly (keyof ChartValues)[] = ['name', 'hp', 'od'];
export const SONG_FIELDS: readonly (keyof SongValues)[] = ['title', 'titleUnicode', 'artist', 'artistUnicode', 'creator', 'source', 'tags', 'preview'];
