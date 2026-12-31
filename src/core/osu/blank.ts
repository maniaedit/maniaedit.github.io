/** A new mania chart without notes, made from another chart of the set, which may be of any mode. */
import { OSU } from '../numbers';
import type { TimingPoint } from '../types';
import { concatBytes, decodeText, encodeText } from './lines';
import { enumOf, EVENTS, type OsuDoc, parseOsu } from './parse';
import { OsuWriteError } from './write';

/** What osu! knows of [General]. Lines under an unknown header count as General too and are left behind. */
const GENERAL = [
  'AudioFilename', 'AudioLeadIn', 'PreviewTime', 'Countdown', 'SampleSet', 'SampleVolume', 'StackLeniency', 'Mode', 'LetterboxInBreaks', 'UseSkinSprites', 'AlwaysShowPlayfield',
  'OverlayPosition', 'SkinPreference', 'EpilepsyWarning', 'CountdownOffset', 'SpecialStyle', 'WidescreenStoryboard', 'SamplesMatchPlaybackRate',
];

/**
 * Taken over as lazer does for a new difficulty: song, metadata, bookmarks, picture, video and storyboard, red lines,
 * kiai, and SV when the source is mania too; no breaks. Unlike lazer also HP, OD, the rest of the settings, and
 * the volume and samples on the timing lines.
 */
export function blankOsu(doc: OsuDoc, keys: number): Uint8Array {
  if (doc.readOnly.includes('refused')) throw new OsuWriteError('read-only');
  const { info } = doc;
  const value = (section: string, key: string): string | undefined => doc.fields.get(`${section}.${key}`)?.value;
  const number = (key: string, or: number | string): string => value('Difficulty', key) || String(or);

  const general = GENERAL.flatMap((key) => {
    if (key === 'Mode') return [`Mode: ${OSU.maniaMode}`];
    // read, because files of old versions count from another zero
    if (key === 'PreviewTime') return [`PreviewTime: ${info.previewTime}`];
    const own = value('General', key);
    return own === undefined ? [] : [`${key}: ${own}`];
  });
  const editor = [...doc.fields].filter(([key]) => key.startsWith('Editor.')).map(([key, f]) => `${key.slice('Editor.'.length)}: ${f.value}`);
  // without a line lazer says "Unknown", with an empty one nothing
  const metadata = ['Title', 'TitleUnicode', 'Artist', 'ArtistUnicode', 'Creator', 'Source', 'Tags'].flatMap((key) => {
    const own = value('Metadata', key);
    return own === undefined ? [] : [`${key}:${own}`];
  });
  const od = number('OverallDifficulty', OSU.defaultDifficulty);
  const head = [
    `osu file format v${OSU.newVersion}`, '',
    '[General]', ...general, '',
    '[Editor]', ...editor, '',
    '[Metadata]',
    ...metadata, `Version:${info.difficulty}`, 'BeatmapID:0', `BeatmapSetID:${info.beatmapSetId ?? -1}`, '',
    '[Difficulty]',
    `HPDrainRate:${number('HPDrainRate', OSU.defaultDifficulty)}`, `CircleSize:${keys}`, `OverallDifficulty:${od}`, `ApproachRate:${number('ApproachRate', od)}`,
    `SliderMultiplier:${number('SliderMultiplier', OSU.defaultSliderMultiplier)}`, `SliderTickRate:${number('SliderTickRate', OSU.defaultSliderTickRate)}`, '',
  ].map(encodeText);

  // The bytes themselves: a name in them may be no proper UTF-8.
  const variables = linesOf(doc, 'Variables');
  const events = linesOf(doc, 'Events').filter((line) => enumOf(decodeText(line).split(',')[0]!, EVENTS) !== EVENTS.indexOf('Break'));
  const empty = new Uint8Array(0);
  const lines = [
    ...head,
    ...(variables.length ? [encodeText('[Variables]'), ...variables, empty] : []),
    encodeText('[Events]'), ...events, empty,
    encodeText('[TimingPoints]'), ...timing(doc).map(encodeText), empty, empty,
    encodeText('[HitObjects]'),
  ];
  const eol = encodeText('\r\n');
  const bytes = concatBytes(lines.flatMap((line) => [line, eol]));
  const made = parseOsu(bytes);
  if (made.readOnly.length > 0 || made.chart.keys !== keys || reds(made) !== reds(doc)) throw new OsuWriteError('verify');
  return bytes;
}

const reds = (doc: OsuDoc): number => doc.chart.points.filter((p) => p.uninherited).length;

/** The lines of all sections of this name, without empty ones. */
function linesOf(doc: OsuDoc, name: string): Uint8Array[] {
  return doc.sections.flatMap((s, i) => {
    if (s.name !== name) return [];
    const until = doc.sections[i + 1]?.line ?? doc.lines.length;
    return doc.lines.slice(s.line + 1, until).filter((l) => l.end > l.start).map((l) => doc.source.subarray(l.start, l.end));
  });
}

function timing(doc: OsuDoc): string[] {
  const mania = doc.chart.mode === OSU.maniaMode;
  const shifted = doc.chart.version < OSU.firstUnshiftedVersion;
  const written = (p: TimingPoint, sv: boolean): string => {
    const { start, end } = doc.lines[p.line]!;
    const [time, beat, ...rest] = decodeText(doc.source.subarray(start, end)).split(',');
    return [shifted ? String(p.time) : time!, sv ? beat! : '-100', ...rest].join(',');
  };
  if (mania) return doc.chart.points.map((p) => written(p, p.uninherited || p.scrolls !== false));
  // Green lines of other modes are SV of sliders: only those that switch kiai say something here. At one time the last
  // green line counts, whatever the red ones there say, else the first red one.
  const groups = new Map<number, TimingPoint[]>();
  for (const p of [...doc.chart.points].sort((a, b) => a.time - b.time || a.line - b.line)) groups.set(p.time, [...(groups.get(p.time) ?? []), p]);
  let kiai = false;
  return [...groups.values()].flatMap((group) => {
    const reds = group.filter((p) => p.uninherited);
    const green = group.findLast((p) => !p.uninherited);
    if (reds[0]) kiai = reds[0].kiai === true;
    const switches = green !== undefined && (green.kiai === true) !== kiai;
    if (switches) kiai = !kiai;
    return [...reds.map((p) => written(p, true)), ...(switches ? [written(green, false)] : [])];
  });
}
