/** The understanding layer: reads a .osu the way lazer does, and never changes a byte. */
import { OSU } from '../numbers';
import { sliderPace } from '../time/points';
import type { Chart, Note, TimingPoint } from '../types';
import { decodeText, type LineRange, sameBytes, splitLines } from './lines';
import { byTime, renderNotes } from './render';
import { isSample, readSlider, type Settings, type Slider, sliderEnd, spinnerColumns } from './convert';
import { columnOfX, readBeatLength, readDecimal, readFloat, readInteger, roundHalfEven, trim, trimEnd, trimStart } from './values';

export type ReadOnlyReason =
  /** lazer cannot open or play this difficulty at all */
  | 'refused'
  /** Mode is not 3 */
  | 'not-mania'
  /** mania, but with more or fewer keys than can be edited */
  | 'key-count'
  /** a note starts or ends between two milliseconds */
  | 'fractional-time'
  /** file version below 5 (or unreadable) */
  | 'old-version'
  /** UTF-16 text */
  | 'encoding'
  /** writing the file back did not give the same bytes */
  | 'rewrite';

export type IssueKind =
  | 'slider'
  | 'spinner'
  | 'unreadable-object'
  | 'unreadable-timing'
  /** two kinds of object in one: the reason for `refused` */
  | 'mixed-object';

/** Something in the file that is kept as it is and cannot be edited. */
export interface OsuIssue {
  kind: IssueKind;
  /** index of the line, from 0 */
  line: number;
  text: string;
  /** where lazer puts it; null when there is nothing to show */
  time: number | null;
  col: number | null;
  /** end of the long note it becomes, null when it becomes a note */
  end: number | null;
}

export interface OsuInfo {
  title: string;
  titleUnicode: string;
  artist: string;
  artistUnicode: string;
  creator: string;
  /** name of the difficulty */
  difficulty: string;
  /** null when the line is missing */
  beatmapId: number | null;
  beatmapSetId: number | null;
  /** path inside the set with '/' separators, '' when missing */
  audio: string;
  background: string;
  previewTime: number;
  source: string;
  tags: string;
  /** as written (8.3, not the 32-bit number lazer makes of it), within lazer's limits */
  hp: number;
  od: number;
}

export interface OsuDoc {
  /** the file exactly as it was given */
  original: Uint8Array;
  /** what the lines point into: the same bytes, or a UTF-8 copy of a UTF-16 file */
  source: Uint8Array;
  lines: LineRange[];
  /** bytes before the first line (0 or 3, the BOM) */
  bodyStart: number;
  /** the headers in file order, by the name lazer takes them for: an unknown one counts as General */
  sections: { name: string; line: number }[];
  /** `Section.Key` of General, Editor, Metadata and Difficulty: the line that counts (the last one) and its value */
  fields: Map<string, { line: number; value: string }>;
  /** line of the first [HitObjects], null when there is none */
  objectsHeader: number | null;
  /** every readable object, in file order */
  objects: { line: number; time: number }[];
  /** points are in file order; notes are sorted by time, then by line */
  chart: Chart;
  /** the speed of the play view when no timing line applies */
  sliderMultiplier: number;
  info: OsuInfo;
  issues: OsuIssue[];
  /** empty = can be edited */
  readOnly: ReadOnlyReason[];
}

const COMMA = 44;
const LETTER_S = 83;
const DIGIT_4 = 52;
const VIDEO = /\.(mp4|mov|avi|flv|mpg|wmv|m4v)$/i;

/** File names in [Events]: `\` is a separator, quotes around it are dropped. */
function cleanFileName(text: string): string {
  return text.replace(/\\\\/g, '\\').replace(/^"+|"+$/g, '').replace(/\\/g, '/');
}

const FIELD_SECTIONS = new Set(['General', 'Editor', 'Metadata', 'Difficulty']);
const SECTIONS = ['General', 'Editor', 'Metadata', 'Difficulty', 'Events', 'TimingPoints', 'Colours', 'HitObjects', 'Variables', 'Fonts', 'CatchTheBeat', 'Mania'];
export const EVENTS = ['Background', 'Video', 'Break', 'Colour', 'Sprite', 'Sample', 'Animation'];
/** A name, its number, or several names whose numbers are joined, as .NET reads an enum. Null = none of them. */
export function enumOf(text: string, names: readonly string[]): number | null {
  const wanted = trim(text);
  if (/^[+-]?\d+$/.test(wanted)) return readInteger(wanted);
  let value = 0;
  for (const part of wanted.split(',')) {
    const i = names.indexOf(trim(part));
    if (i < 0) return null;
    value |= i;
  }
  return value;
}

/** A command of a storyboard (` F,0,0,1000,1`): in [Events] it says nothing about the chart. */
function isCommand(source: Uint8Array, start: number, end: number): boolean {
  let i = start;
  while (i < end && (source[i] === 32 || source[i] === 95)) i++;
  return i > start && source[i]! > 57 && source[i + 1] === COMMA;
}

function toUtf8(bytes: Uint8Array): Uint8Array | null {
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null;
  return encoding ? new TextEncoder().encode(new TextDecoder(encoding).decode(bytes)) : null;
}

export function parseOsu(source: Uint8Array): OsuDoc {
  const converted = toUtf8(source);
  if (converted) {
    const doc = parseUtf8(converted);
    return { ...doc, original: source, readOnly: [...doc.readOnly, 'encoding'] };
  }
  return parseUtf8(source);
}

function parseUtf8(source: Uint8Array): OsuDoc {
  const bodyStart = source[0] === 0xef && source[1] === 0xbb && source[2] === 0xbf ? 3 : 0;
  const lines = splitLines(source, bodyStart);

  let version: number | null = null;
  let refused = false;
  let section: string | undefined = 'General';
  const sections: OsuDoc['sections'] = [];
  const fields: OsuDoc['fields'] = new Map();
  let objectsHeader: number | null = null;
  let mode = 0;
  const settings: Settings = {
    drainRate: OSU.defaultDifficulty,
    circleSize: OSU.defaultCircleSize,
    overallDifficulty: OSU.defaultDifficulty,
    approachRate: OSU.defaultDifficulty,
    sliderMultiplier: OSU.defaultSliderMultiplier,
  };
  let hasApproachRate = false;
  const timing: [number, string, boolean][] = [];
  const objectLines: [number, string][] = [];
  const info: OsuInfo = {
    title: '',
    titleUnicode: '',
    artist: '',
    artistUnicode: '',
    creator: '',
    difficulty: OSU.defaultName,
    beatmapId: null,
    beatmapSetId: null,
    audio: '',
    background: '',
    previewTime: OSU.defaultPreviewTime,
    source: '',
    tags: '',
    hp: OSU.defaultDifficulty,
    od: OSU.defaultDifficulty,
  };

  for (let i = 0; i < lines.length; i++) {
    const range = lines[i]!;
    // Storyboards can have hundreds of thousands of lines; those that say nothing here are not even decoded.
    if (section === 'Events' && version !== null) {
      const first = source[range.start];
      if (info.background && (first === LETTER_S || first === DIGIT_4)) continue;
      if (isCommand(source, range.start, range.end)) continue;
    }
    let text = decodeText(source.subarray(range.start, range.end));
    if (version === null && trim(text) !== '') {
      const line = trim(text);
      // lazer compares in a way that does not see these characters
      const header = /^osu file format v/.test(line.replace(/^[\u00ad\u200b-\u200f\u2060\ufeff]+/, ''));
      const given = header ? readInteger(line.split('v').at(-1)) : OSU.versionWithoutHeader;
      // not a number, or the format of another kind of file
      if (given === null || (!header && line.startsWith('{'))) refused = true;
      version = given ?? 0;
    }
    if (isSkipped(text)) continue;
    if (section !== 'Metadata') text = stripComment(text);
    text = trimEnd(text);
    if (text.startsWith('[') && text.endsWith(']')) {
      // what lazer does not know counts as [General]
      section = SECTIONS[enumOf(text.slice(1, -1), SECTIONS) ?? 0];
      if (section) sections.push({ name: section, line: i });
      if (section === 'HitObjects') objectsHeader ??= i;
      continue;
    }
    if (section && FIELD_SECTIONS.has(section)) {
      const [key, value] = keyValue(text);
      fields.set(`${section}.${key}`, { line: i, value });
    }
    switch (section) {
      case 'General': {
        const [key, value] = keyValue(text);
        if (key === 'AudioFilename') info.audio = value.replace(/\\/g, '/');
        else if (key === 'Mode') mode = [0, 1, 2, 3].find((m) => m === readInteger(value)) ?? mode;
        else if (key === 'PreviewTime') info.previewTime = readInteger(value) ?? info.previewTime;
        break;
      }
      case 'Metadata':
        readMetadata(info, ...keyValue(text));
        break;
      case 'Difficulty': {
        const [key, value] = keyValue(text);
        const written = value.replace(/,/g, ''); // thousands
        const number = readFloat(written);
        if (number === null) break;
        if (key === 'CircleSize') settings.circleSize = number;
        else if (key === 'HPDrainRate') {
          settings.drainRate = number;
          info.hp = readDecimal(written) ?? info.hp;
        } else if (key === 'OverallDifficulty') {
          settings.overallDifficulty = number;
          info.od = readDecimal(written) ?? info.od;
          if (!hasApproachRate) settings.approachRate = number;
        } else if (key === 'ApproachRate') {
          settings.approachRate = number;
          hasApproachRate = true;
        } else if (key === 'SliderMultiplier') settings.sliderMultiplier = readDecimal(written) ?? settings.sliderMultiplier;
        break;
      }
      case 'Events': {
        const split = text.split(',');
        const kind = enumOf(split[0]!, EVENTS);
        const file = split[kind === EVENTS.indexOf('Sprite') ? 3 : 2];
        if (kind === null || file === undefined) break;
        const name = cleanFileName(file);
        if (EVENTS[kind] === 'Background') info.background = name;
        // Some very old files list the picture as a video, or only as a sprite.
        else if (EVENTS[kind] === 'Video' && !VIDEO.test(name)) info.background = name;
        else if (EVENTS[kind] === 'Sprite') info.background ||= name;
        break;
      }
      case 'TimingPoints':
        timing.push([i, text, mode === OSU.maniaMode]);
        break;
      case 'HitObjects':
        objectLines.push([i, text]);
        break;
    }
  }

  version ??= 0;
  const shift = version < OSU.firstUnshiftedVersion ? OSU.oldVersionShiftMs : 0;
  if (shift && info.previewTime !== OSU.defaultPreviewTime) info.previewTime += shift;
  const mania = mode === OSU.maniaMode;
  const within = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));
  settings.circleSize = within(settings.circleSize, 1, OSU.maxKeys);
  for (const key of ['drainRate', 'overallDifficulty', 'approachRate'] as const) settings[key] = within(settings[key], 0, OSU.maxDifficulty);
  info.hp = within(info.hp, 0, OSU.maxDifficulty);
  info.od = within(info.od, 0, OSU.maxDifficulty);
  settings.sliderMultiplier = within(settings.sliderMultiplier, OSU.minSliderMultiplier, OSU.maxSliderMultiplier);
  let keys = roundHalfEven(settings.circleSize);
  if (keys > OSU.maxStageKeys) keys = 2 * Math.floor(keys / 2);
  const issues: OsuIssue[] = [];
  const nowhere = { time: null, col: null, end: null };

  const points: TimingPoint[] = [];
  for (const [line, text, scrolls] of timing) {
    const point = readTimingPoint(text, line, shift, scrolls);
    if (point) points.push(point);
    else issues.push({ kind: 'unreadable-timing', line, text, ...nowhere });
  }

  let mixed = false;
  const notes: Note[] = [];
  const others: ReadObject[] = [];
  const objects: OsuDoc['objects'] = [];
  // Objects of other modes are not looked at.
  for (const [line, text] of mania ? objectLines : []) {
    const object = readObject(text, line, keys, shift, version);
    if (!object) {
      issues.push({ kind: 'unreadable-object', line, text, ...nowhere });
      continue;
    }
    const { kind, col, time, end } = object;
    objects.push({ line, time });
    if (object.mixed) {
      mixed = true;
      issues.push({ kind: 'mixed-object', line, text, ...nowhere });
    }
    if (kind === 'note') notes.push({ id: notes.length + 1, col, time, end, line });
    else others.push(object);
  }
  if (others.length > 0) {
    const pace = sliderPace(points);
    const columnFor = spinnerColumns(settings, keys);
    // lazer goes through them in order of time
    for (const { line, text, time, end, slider, finish, ...o } of others.sort((a, b) => a.time - b.time || a.line - b.line)) {
      if (slider) issues.push({ kind: 'slider', line, text, time, col: o.col, end: sliderEnd(time, slider, settings, pace(time)) });
      else {
        const until = Math.trunc(end!);
        const col = columnFor(finish, until - time);
        issues.push({ kind: 'spinner', line, text, time, col, end: until - time >= OSU.minSpinnerHoldMs ? until : null });
      }
    }
    issues.sort((a, b) => a.line - b.line);
  }
  notes.sort(byTime);

  const readOnly: ReadOnlyReason[] = [];
  if (refused || mixed) readOnly.push('refused');
  if (!mania) readOnly.push('not-mania');
  else if (keys < OSU.editableKeys.min || keys > OSU.editableKeys.max) readOnly.push('key-count');
  if (version < OSU.firstUnshiftedVersion) readOnly.push('old-version');
  if (notes.some((n) => !Number.isInteger(n.time) || (n.end !== null && !Number.isInteger(n.end))))
    readOnly.push('fractional-time');

  const doc: OsuDoc = {
    original: source,
    source,
    lines,
    bodyStart,
    sections,
    fields,
    objectsHeader,
    objects,
    chart: { keys, mode, version, points, notes },
    sliderMultiplier: settings.sliderMultiplier,
    info,
    issues,
    readOnly,
  };
  if (!sameBytes(renderNotes(doc, notes), source)) readOnly.push('rewrite');
  return doc;
}

function isSkipped(text: string): boolean {
  return trim(text) === '' || trimStart(text).startsWith('//');
}

function stripComment(text: string): string {
  const at = text.indexOf('//');
  return at > 0 ? text.slice(0, at) : text;
}

function keyValue(text: string): [string, string] {
  const at = text.indexOf(':');
  return at < 0 ? [trim(text), ''] : [trim(text.slice(0, at)), trim(text.slice(at + 1))];
}

function readMetadata(info: OsuInfo, key: string, value: string): void {
  if (key === 'Title') info.title = value;
  else if (key === 'TitleUnicode') info.titleUnicode = value;
  else if (key === 'Artist') info.artist = value;
  else if (key === 'ArtistUnicode') info.artistUnicode = value;
  else if (key === 'Creator') info.creator = value;
  else if (key === 'Version') info.difficulty = value;
  else if (key === 'Source') info.source = value;
  else if (key === 'Tags') info.tags = value;
  else if (key === 'BeatmapID') info.beatmapId = readInteger(value) ?? info.beatmapId;
  else if (key === 'BeatmapSetID') info.beatmapSetId = readInteger(value) ?? info.beatmapSetId;
}

function readTimingPoint(text: string, line: number, shift: number, scrolls: boolean): TimingPoint | null {
  const split = text.split(',');
  const time = readDecimal(trim(split[0]!));
  const beatLength = readBeatLength(trim(split[1] ?? ''));
  if (time === null || beatLength === null) return null;
  let meter: number | null = OSU.defaultMeter;
  if (split.length > 2 && !split[2]!.startsWith('0')) meter = readInteger(split[2]);
  if (meter === null || meter < 1) return null;
  // Sample set, sample index and volume are not used, but a broken one drops the line.
  for (const field of split.slice(3, 6)) if (readInteger(field) === null) return null;
  if (split.length > 6 && split[6] === '') return null;
  const uninherited = split.length > 6 ? split[6]!.startsWith('1') : true;
  const effects = split.length > 7 ? readInteger(split[7]) : 0;
  if (effects === null) return null;
  if (uninherited && Number.isNaN(beatLength)) return null;
  const point: TimingPoint = { time: time + shift, beatLength, meter, uninherited, line };
  if (effects & OSU.effectBits.kiai) point.kiai = true;
  if (!scrolls) point.scrolls = false;
  return point;
}

interface ReadObject {
  line: number;
  text: string;
  kind: 'note' | 'slider' | 'spinner';
  col: number;
  time: number;
  /** of a slider: not known here */
  end: number | null;
  slider: Slider | null;
  /** a finish hitsound */
  finish: boolean;
  /** says it is more than one kind of object */
  mixed: boolean;
}

function readObject(text: string, line: number, keys: number, shift: number, version: number): ReadObject | null {
  const split = text.split(',');
  const x = readFloat(split[0], OSU.maxCoordinate);
  const y = readFloat(split[1], OSU.maxCoordinate);
  const start = readDecimal(split[2]);
  const type = readInteger(split[3]);
  const sound = readInteger(split[4]);
  if (x === null || y === null || start === null || type === null || sound === null) return null;
  const whole = version >= OSU.firstLazerVersion ? (v: number): number => v : Math.trunc;
  const inField = (v: number): number => whole(Math.min(OSU.playfieldWidth, Math.max(0, v)));
  const { circle, slider, spinner, hold } = OSU.typeBits;
  const kinds = [circle, slider, spinner, hold].filter((bit) => type & bit);
  const time = start + shift;
  const object = {
    line, text, time, end: null, slider: null,
    col: columnOfX(inField(x), keys),
    finish: (sound & OSU.finishBit) !== 0,
    mixed: kinds.length > 1,
  };
  switch (kinds[0]) {
    case circle:
      return isSample(split[5]) ? { ...object, kind: 'note' } : null;
    case slider: {
      const read = readSlider(split, [inField(x), inField(y)], whole);
      return read && { ...object, kind: 'slider', slider: read };
    }
    case spinner: {
      const end = readDecimal(split[5]);
      return end !== null && isSample(split[6]) ? { ...object, kind: 'spinner', end: Math.max(time, end + shift) } : null;
    }
    case hold: {
      const [endText, ...sample] = split[5]?.split(':') ?? [];
      const end = endText || sample.length > 0 ? readDecimal(endText) : start;
      if (end === null || !isSample(sample.join(':'))) return null;
      // The start already carries the shift of an old file when lazer compares them.
      return { ...object, kind: 'note', end: Math.max(time, end) + shift };
    }
    default:
      return null;
  }
}
