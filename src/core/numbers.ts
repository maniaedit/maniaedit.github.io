/** The one table of numbers of the core. Screens and other modules add their own sections here. */

const MiB = 1024 * 1024;

export const OSU = {
  /** key counts that can be edited */
  editableKeys: { min: 4, max: 10 },
  maniaMode: 3,
  /** width of the playfield that `x` counts on; the row every mania note is written to */
  playfieldWidth: 512,
  noteY: 192,
  /** files older than this are shifted, and are view-only */
  firstUnshiftedVersion: 5,
  oldVersionShiftMs: 24,
  /** first version written by lazer; it keeps fractions of `x` */
  firstLazerVersion: 128,
  /** version of the charts made here */
  newVersion: 14,
  /** version assumed when the file has no "osu file format" line */
  versionWithoutHeader: 14,
  /** fields a file may leave out */
  defaultMeter: 4,
  defaultCircleSize: 5,
  defaultPreviewTime: -1,
  /** what lazer calls a difficulty without a Version line */
  defaultName: 'Normal',
  defaultDifficulty: 5,
  defaultSliderMultiplier: 1.4,
  defaultSliderTickRate: 1,
  /** limits lazer sets on what the file says */
  maxKeys: 18,
  maxDifficulty: 10,
  /** steps of HP and OD in lazer's editor, per 1 */
  difficultySteps: 10,
  /** longest text of one field; lazer has no limit, the name of a file in a zip has */
  maxFieldChars: 4000,
  minSliderMultiplier: 0.4,
  maxSliderMultiplier: 3.6,
  /** more keys than this are two stages of half as many */
  maxStageKeys: 10,
  /** a number beyond these makes the reader drop the line */
  maxNumber: 2147483647,
  maxCoordinate: 131072,
  typeBits: { circle: 1, slider: 2, spinner: 8, hold: 128 },
  finishBit: 4,
  effectBits: { kiai: 1, omitFirstBar: 8 },
  /** a slider with more repeats than this is dropped */
  maxRepeats: 9000,
  /** px per beat of a slider with SliderMultiplier 1 and SV 1 */
  sliderPxPerBeat: 100,
  /** sliders have a narrower SV range than scrolling */
  minSliderSV: 0.1,
  maxSliderSV: 10,
  /** a spinner this long becomes a long note, a shorter one a note */
  minSpinnerHoldMs: 100,
} as const;

export const ZIP = {
  maxArchiveBytes: 512 * MiB,
  maxEntries: 10_000,
  maxEntryBytes: 384 * MiB,
  maxTotalBytes: 1024 * MiB,
  /** a file larger than `bombMinBytes` that claims to shrink more than this is refused */
  bombRatio: 200,
  bombMinBytes: 16 * MiB,
  /** largest .osu that is opened */
  maxChartBytes: 32 * MiB,
  deflateLevel: 6,
  crcPolynomial: 0xedb88320,
  /** date of files the app adds: 1980-01-01, so the same content gives the same bytes */
  newFileDosDate: 0x0021,
} as const;

/** Beat snap grid (src/core/time/grid.ts). */
export const GRID = {
  /** order matters: a time belongs to the first divisor it fits */
  divisors: [1, 2, 3, 4, 6, 8, 12, 16],
  /** tick colour by role, the role being the reduced denominator of its place in the beat */
  colors: { 1: '#ffffff', 2: '#ff5252', 3: '#b574ff', 4: '#4d8dff', 6: '#b574ff', 8: '#ffd23f', 12: '#8a90a0', 16: '#8a90a0' },
  /** a time closer to a tick than this (exclusive) counts as on the grid */
  onGridMs: 1,
  /** a new note takes the time of a head or end in its row when that is no further than this from the tick: other programs' rounding */
  chordMs: 2,
  /** a tick closer than this before the next red line is that red line */
  seamMs: 2,
  /** rows closer together than this are thinned out (red lines with absurd BPM) */
  minRowMs: 4,
  /** every place on any snap is a whole number of these parts of a beat */
  finest: 48,
  /** counting beats across a red line: one that misses a quarter of a beat by no more than this stands on it */
  seamBeats: 1 / 16,
} as const;

/** Scrolling of the play view (src/core/time/scroll.ts, points.ts). Limits are lazer's. */
export const SCROLL = {
  minSV: 0.01,
  /** a measure line this much after the next red line still counts as on it (floating point) */
  barSlackMs: 1e-7,
  maxSV: 10,
  minBeatLength: 6,
  maxBeatLength: 60_000,
  /** beat length where no red line applies */
  defaultBeatLength: 1000,
  /** beat lengths are grouped to 1/this ms when looking for the most common one */
  commonBeatLengthSteps: 1000,
  /** relative slack of position lookups, so nothing on the edge of the screen is lost to rounding */
  positionSlack: 1e-12,
  /** ms a note takes to cross the whole length at scroll speed 1 */
  maxTimeRangeMs: 11_485,
} as const;

/** Song clock and tick sounds (src/core/time/clock.ts, ticker.ts). */
export const CLOCK = {
  /** sound starts this long after play is pressed, so the start is never late */
  startLeadSec: 0.05,
  /** tick sounds are handed to the audio clock this far ahead: a page that stands still for less loses none */
  tickAheadSec: 0.5,
  /** a tick sound later than this is skipped instead of played late */
  tickLateSec: 0.02,
  /**
   * Smoothing of the audio clock, in seconds: the error is corrected with the time constant `slow`, right after a start
   * with `quick`. An error that no steps of the clock explain (`far`) is corrected quickly again, a `jump` at once.
   */
  smoothSec: { quick: 0.15, slow: 0.5, far: 0.06, jump: 0.15 },
  /** changes of the rate the clock remembers: the picture is behind the sound by the wait for the earphones */
  ratesKept: 64,
} as const;

export const HISTORY = {
  /** undo steps kept */
  maxSteps: 2000,
} as const;

/** Star rating (src/core/stars/). All of it is lazer's: another number here is another rating. */
export const STARS = {
  multiplier: 0.018,
  /** the hardest moment of every section counts, each one less than the next harder one */
  sectionMs: 400,
  sectionWeight: 0.9,
  /** share of the strain that is left after a second: of one lane, and of all together */
  laneDecay: 0.125,
  allDecay: 0.3,
  laneStrain: 2,
  allStrain: 1,
  /** notes within another long note */
  heldFactor: 1.25,
  /** times this close, in ms, are the same */
  sameMs: 1,
  /** an end that crosses another long note counts more, half of it when the nearest other end is this far away */
  releaseMs: 30,
  releaseSlope: 0.27,
  /** the old .NET sort gives up halving after this many rounds */
  sortDepth: 32,
} as const;

/** Colours of a star rating: the rating a colour stands at, and between two of them a blend. */
export const STAR_COLORS = {
  spectrum: [
    [0.1, '#aaaaaa'], [0.1, '#4290fb'], [1.25, '#4fc0ff'], [2, '#4fffd5'], [2.5, '#7cff4f'], [3.3, '#f6f05c'], [4.2, '#ff8068'],
    [4.9, '#ff4e6f'], [5.8, '#c645b8'], [6.7, '#6563de'], [7.7, '#18158e'], [9, '#000000'], [10, '#000000'],
  ],
  /** what is written on it: dark, from `lightFrom` on this yellow, from `blendFrom` on a spectrum of its own */
  dark: 'rgba(0, 0, 0, 0.75)',
  lightFrom: 6.5,
  light: '#ffd966',
  blendFrom: 9,
  textSpectrum: [[9, '#f6f05c'], [9.9, '#ff8068'], [10.6, '#ff4e6f'], [11.5, '#c645b8'], [12.4, '#6563de']],
} as const;

/** Playing a song slower or faster with its pitch kept (src/core/rate/). Rates are whole hundredths. ms are of real sound unless said otherwise. */
export const RATE = {
  min: 25,
  max: 200,
  step: 5,
  one: 100,
  /** length of a fade from one place of the song to another, and the shortest one where attacks are close together */
  fadeMs: 8,
  shortFadeMs: 2,
  /** the sound before a fade that is compared too */
  contextMs: 4,
  /** an attack is heard at its moment or up to this much beside it, if that fits better; what such a shift costs */
  attackSlackMs: 1.5,
  attackSlackCost: 0.15,
  /** an attack that comes this close to its moment without a fade is left alone */
  attackNearMs: 0.5,
  /** a fade is over this long before an attack; from an attack on nothing is touched for holdMs; a repeat starts no nearer to it than guardMs (of the song) */
  beforeMs: 1,
  holdMs: 14,
  guardMs: 12,
  /** jumps to another place, ms of the song, and how far the sound may get away from the clock between attacks */
  jumpMs: { min: 6, max: 30 },
  leadMs: 15,
  /** this far from the clock it goes back to it, whatever there is in the way */
  lostMs: 60,
  /** the way to an attack may begin this much earlier, and so many places for that are compared */
  approachMs: 120,
  approachTries: 16,
  fillTries: 4,
  /** a repeat (slow rates) may come this much later if the wave fits better there, and so many places are compared */
  repeatLateMs: 20,
  repeatTries: 8,
  /** ... or so much later than the sound should have left its place */
  fillMs: 20,
  /** cost of a jump to a louder place, per dB from freeDb on */
  louderCost: 0.06,
  /** the same counts for the high sounds alone, from this share of the whole on: else a hi-hat comes twice beside a bass */
  edgeShare: 0.01,
  freeDb: 1.5,
  /** a louder piece begins as loud as the one before it, but no softer than leastGain, and gets louder by so many dB per ms; less than sameGain is not worth it */
  louderDb: 0.1,
  leastGain: 0.25,
  sameGain: 0.9,
  /** cost of a loud place, per dB: a fade is heard least where it is quiet */
  loudCost: 0.008,
  /** the plan of this much past sound stays, for a change of the rate that counts from a moment already made */
  keepMs: 4000,
  /** the first look for the best place is at every so many samples */
  coarse: 8,
} as const;

/** Finding attacks in a song. */
export const ATTACK = {
  blockMs: 250,
  /** the filters run this long before a block, and the block is looked at this far beyond its ends */
  warmMs: 60,
  marginMs: 60,
  stepMs: 0.25,
  /** split frequencies; for the bands between them: ms of sound taken as "now", and the rise in dB that is an attack */
  splitHz: [150, 400, 1000, 2500, 6000],
  nowMs: [12, 6, 4, 3, 2, 2],
  riseDb: [5.6, 3.6, 3.2, 3.2, 3.2, 3.2],
  /** share of that rise which is enough at slow rates */
  slowShare: 0.6,
  /** "before" is the loudest stretch of this time */
  pastMs: 30,
  /** bands from this one on: so much louder than in the last moment is an attack too */
  suddenFrom: 4,
  recentMs: 8,
  suddenDb: 6,
  suddenShare: 0.03,
  /** a soft attack may begin this long before it is clearly one: where its band is so much louder than before */
  softMs: 10,
  beginDb: 2,
  /** ... or where it stops to climb by this much a step, if it came out of something louder */
  climb: 0.88,
  /** its beginning is looked for in the bands that rise at least this share as much (in dB) as the one that rises most */
  clearShare: 0.7,
  /** the loudest one of this neighbourhood counts */
  apartMs: 20,
  /** energy that counts as nothing: of the whole sound around, and at all (-66 dBFS) */
  shareOfAll: 0.003,
  silence: 2.5e-7,
} as const;
