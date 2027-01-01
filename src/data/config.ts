/**
 * The one table of numbers of the screens. Units are in the names or comments: px are CSS px.
 * The numbers of the core (file limits, SV limits, clock) are in src/core/numbers.ts.
 */
import type { Divisor } from '../core/time';

export const EDIT = {
  /** px per beat (of the most common BPM) at 1.00x, independent of the snap. At a slow rate a pinch may go down to `least`; other rates: EditView.zoomMin */
  zoom: { start: 176, min: 44, max: 1056, least: 22 },
  snap: 4 as Divisor,
  snaps: [2, 3, 4, 6, 8, 12, 16] as Divisor[],
  /** where the anchor line rests, px above the chart's bottom edge */
  nowFromBottom: 78,
  /** thumbs land this much too low; the row is read this far above the touch */
  touchFixPx: 5,

  // --- tap or scroll ---
  slopPx: 10, // vertical travel beyond this starts a scroll at once ...
  confirmPx: 16, // ... which is only a real scroll once the finger has gone this far
  confirmMs: 350, // ... or has been down this long; lifted before both, it was a smeared tap
  restMs: 100, // a scrolling finger that moved less than restPx lately is resting: it no longer blocks the other thumb
  restPx: 4,
  keepMs: 200, // another finger younger and stiller than this survives a confirmed scroll ...
  keepPx: 10,
  keepMaxMs: 400, // ... if it also lifts within this time
  laneMovePx: 10, // the lane is fixed at touch-down; leaving it needs this much travel ...
  laneInsidePx: 8, // ... and this much depth
  slideDyPx: 20, // a finger that slid sideways: this much vertical travel is a scroll
  slideLanes: 1.2, // further than this many lanes writes nothing
  flingStopPx: 20, // a fling with less than this left to travel does not swallow a tap
  flingMinPx: 30, // a shorter scroll never flings
  missMs: 400, // how long the grey mark stays where a touch was swallowed
  dropDelMs: 600, // a finger resting on a note / on an empty cell this long lets go
  dropMs: 1500,
  fadeMs: 250,

  // --- pinch ---
  pinchPx: 20, // two fingers whose distance changed by more than this are a pinch
  pinchTogetherMs: 250, // landed this close together, one of them may stand still; else both must move beyond slopPx
  pinchEaseMs: 80, // the first px, which went by before the pinch was sure, are caught up with in this time

  // --- long note: press, wait, drag up. With SELECT on the same wait, then a rectangle ---
  ringFromMs: 120,
  holdWaitMs: 200,
  settlePx: 4, // a thumb still settling sideways starts the wait again with every so many px
  dragRowHyst: 0.6, // the end moves when the finger is this far (in rows) from it
  edge: { px: 30, dwellMs: 250, stepMs: 400, easeMs: 90, undoMs: 100, backPx: 6 }, // finger in the top edge: one row per step

  noteH: 14, // height of a note bar; less where rows are lower than noteH + noteGap
  noteGap: 2,
  noteMinH: 5,
  notePadX: 3,
  /** no new note this close (ms) to another one in its lane, however far the chart is zoomed in */
  minGapMs: 8,
  /** what FLIP, DEL or UNDO brings into sight comes this far in from the edge */
  insetPx: 66,
  echoAbovePx: 44,
  chipSidePx: 56,
  /** grid lines closer together than this are left out, the finest first */
  minLinePx: 8,
  /** labels of BPM and SV changes closer than this are left out */
  minLabelPx: 13,
  /** scrollable beats after the last note when the song's length is not known */
  tailBeats: 16,

  // --- SELECT ---
  select: {
    /** radius of a handle as it is drawn, and how wide and high it is for a finger; of a rectangle this middle part begins a new one */
    handlePx: 7,
    touchPx: 48,
    middle: 1 / 3,
    /** the corner goes to the next cell once the finger is this far in it */
    hystPx: 3,
    /** a finger this close to the top or bottom edge scrolls, by so many px a second: `fast` once it is `deep` px further on, beyond the chart. A page later than `lateMs` does not catch up */
    edge: { px: 30, deep: 60, slow: 120, fast: 1800, lateMs: 100 },
    /** what FLIP left out is shown for so long */
    leftOutMs: 800,
  },

  inertia: { tau: 0.2, settleTau: 0.09, minFlingSpeed: 150, maxSpeed: 6000, sampleMs: 100, stillMs: 80, tailPx: 60 },
  vibrate: { edit: 8, grow: 16 },
} as const;

export const PLAY = {
  /** as in lazer: 1 to 40 by 0.1, 8 at first; held down it goes from one whole number to the next */
  speed: { start: 8, min: 1, max: 40, step: 0.1, repeatMs: 110, repeatAfterMs: 400 },
  /** the rate, held down, rests a while on the ones that are wanted most, in hundredths */
  rate: { restAt: [50, 75, 100, 125, 150] as readonly number[], restMs: 350 },
  /** the flash of a hit, the smaller one of a release, and the light in the lane, real ms at any rate */
  hitMs: 170,
  releaseMs: 110,
  laneMs: 130,
  /** height of the lane light, share of the lane */
  beam: 0.42,
  /** the song ends this long after its last sound or note, real ms */
  endMs: 700,
  tickTimerMs: 50,
  /**
   * A drag of the chart while it plays begins after so many px up or down within so long. Not after px that add up for
   * minutes, as in a thumb that rests and creeps: the song stops for it, and that cannot be taken back as in EDIT.
   */
  drag: { startPx: 16, withinMs: 600, glideEndPx: 4, /** the glide takes this share of the time it takes in EDIT: the song waits for it */ glideTime: 0.5 },
  /** playing starts this much before the line, so a note on it still sounds */
  startEarlyMs: 2,
  /** After the buttons changed places, a press this soon and this near is the second one of a double tap: it does nothing. */
  guardMs: 400,
  guardPx: 56,
  /** On the first screen it waits for such a rest between two taps, and no longer than this. See guardTaps(). */
  home: { restMs: 700, mostMs: 1500 },
  /** After - or +, a press so soon on the top edge of the buttons below and this near (guardPx) was meant for it: it does nothing. */
  edgeMs: 500,
  edgePx: 10,
  /** the audio clock has to run within this time, else the song plays without sound */
  startWaitMs: 1200,
  /** the sound is looked at for this long to see whether it is really there */
  listenMs: 2500,
  listenPeak: 0.0005,
  tick: { freq: 1900, ms: 22, gain: 0.55 },
} as const;

/** Earphones: how long the picture stands still at the start, so that it begins in the moment the sound is heard. ms. */
export const WAIT = {
  min: 0, max: 800, step: 5,
  /** what the phone reports about its delay counts once it has not moved by more than sameMs for steadyMs */
  steadyMs: 200,
  sameMs: 16,
  /** an audio clock that began to run less than this ago is a cold start: PLAY waits for a steady report ... */
  coldMs: 1000,
  /** ... but no longer than this */
  coldMaxMs: 1200,
  /** the report is looked at this often while playing */
  lookMs: 250,
  /** the report is written down once more this long after PLAY */
  againMs: 1000,
} as const;

/** The volumes of this app, 0 to 100 each; all at 100 is as loud as it gets. */
export const VOLUME = { max: 100, start: { master: 100, music: 100, effect: 100 } } as const;

/** What goes out to the phone. */
export const SOUND_OUT = {
  /** gain of the song at Music 100 */
  songGain: 0.7,
  /** samples above this are bent toward 1: song and ticks together may be louder than 1. Not below songGain. */
  knee: 0.7,
  /** the limiter takes samples up to this; its table has so many points, an odd number */
  range: 2.5,
  points: 8001,
  /** a volume closes in on its new value with this time constant, so that it does not crackle */
  glideSec: 0.007,
  /**
   * Keeps the output of the phone awake while a chart is open: earphones go to sleep in silence, and the first sound
   * after that comes later than the others. 20 Hz at -74 dBFS: not heard, but not zero in 16 bit either, and below the
   * -72 dBFS from where Chrome calls a page audible.
   */
  awake: { hz: 20, gain: 0.0002 },
} as const;

/** Songs at other rates than 1.00x (src/app/song-sound.ts). */
export const RATE_SOUND = {
  /** in place of CLOCK.startLeadSec: the first of the sound has to be made first */
  startLeadSec: 0.1,
  /** a new rate counts from so long after the press: time to make the first of its sound */
  leadSec: 0.05,
  /** the first of it has to be ready so long before its moment; else the moment is put off, up to longestLeadSec from now */
  spareSec: 0.015,
  longestLeadSec: 0.2,
  /** this much is made at once then, and later so much at a time, until there is aheadSec of it: a busy page is not heard */
  firstSec: 0.3,
  turnSec: 0.2,
  /** ... but on a slow phone no more than what takes so long; leastSec there has to be */
  turnMs: 5,
  leastSec: 0.1,
  aheadSec: 1,
  timerMs: 50,
  /** sound is made in pieces of so many samples */
  pieceFrames: 2048,
  /** after a longer stop of the page the sound goes on this much later than now */
  lateSec: 0.02,
  /** sound is made for this long after the end of the song */
  tailSec: 0.1,
  /** after a song was opened so many pieces are made at each of these rates and thrown away */
  warm: { rates: [90, 50, 110, 200], pieces: 8, pauseMs: 20 },
} as const;

/** The sliders of the sound panel. The panel does not scroll. */
export const SLIDER = { slopPx: 6, flat: 1 } as const;

/** The strip for jumping. Nothing starts within edgePx of the screen's sides: that is Android's back gesture. */
export const STRIP = {
  height: 44, edgePx: 32, barTop: 8, barBottom: 8, bucketPx: 3,
  /** the stretch that SELECT is at work on is at least this wide */
  markPx: 3,
  /** the lowest px do nothing: a thumb that aims at the top row of the chart lands there now and then */
  inertPx: 10,
} as const;

/** The settings screens. They scroll, so nothing there may change under a finger that only passes. */
export const FORM = {
  /** sideways, from here on a finger drags the slider ... */
  slopPx: 8,
  /** ... if it goes this many times further sideways than up or down */
  flat: 2,
  /** further up or down than sideways: it is on its way past. Once it has dragged this far, only beyond this as well */
  surePx: 24,
  /** - and + step by 0.1, with a smeared tap too as on the chart (EDIT.confirmPx, confirmMs); held down they go from one half to the next */
  hold: { grid: 0.5, afterMs: 400, everyMs: 250 },
  /** the visible part of the page is lower than the page by more than this: a keyboard is open */
  keyboardPx: 60,
  /** of a blank chart made from another mode */
  newKeys: 7,
} as const;

export const SAVE = {
  /** an edit is written this long after it, or at most maxMs after the first unwritten one */
  quietMs: 350,
  maxMs: 850,
  /** opened files kept on the phone; those with edits stay, however many there are */
  keep: 4,
  dbName: 'chart7-file-trial',
  dbVersion: 1,
  format: 3,
  /** index of the first difficulty made here: above that of any file of an archive */
  madeFrom: 100_000,
  prefsKey: 'chart7-file-trial',
  /** the spare copy written while the page is being closed. Builds up to format 2 use the old key and cannot read a newer one. */
  spareKey: 'chart7-file-trial-spare-3',
  oldSpareKey: 'chart7-file-trial-spare',
  /** no answer from the storage for this long: not saved */
  openWaitMs: 8000,
} as const;

/** The background picture of a song. A picture is cut to the widest and narrowest shape that is needed, around its middle, and never enlarged. */
export const PICTURE = {
  /** what is not even decoded: 8K is 33 megapixels, and one pixel takes four bytes */
  maxBytes: 32 * 1024 * 1024,
  maxSide: 16_384,
  maxPixels: 40_000_000,
  /** of the open song, on top of its screens: as wide as a phone needs it to look sharp */
  cover: { minRatio: 5 / 4, maxRatio: 12 / 5, width: 1080 },
  /** of a row on the first screen; both are kept with the song */
  small: { minRatio: 1, maxRatio: 16 / 9, width: 640 },
  /** behind everything: so small that it is a matter of a moment, blurred and darkened once, and then only stretched */
  back: { width: 96, height: 54, margin: 6, filter: 'blur(2px) saturate(0.75) brightness(0.2)' },
  quality: 0.8,
} as const;

/** The screens around the editor. Their colours and sizes are in tokens.css and look.css. */
export const LOOK = {
  /** the slide in of a screen is over after this, ms */
  enterMs: 300,
  /** the rating on a field of its colour, as long as that is a light one */
  starInk: '#000',
} as const;

export const EXPORT = {
  suffix: '-edit',
  /** the host may take a minute to say whether files can be saved */
  waitMs: 75_000,
  /** a save without an answer for this long no longer blocks the next one */
  hungMs: 90_000,
  maxNameChars: 120,
  /** the bytes of a download stay in memory this long: the browser does not say when it has them */
  linkMs: 60_000,
} as const;

/** When pictures are drawn (src/view/frames.ts). */
export const FRAMES = {
  /** the worker's ticks are taken if their gap is less than this share of the gap between the page's frames ... */
  faster: 0.6,
  /** ... and that is no longer than this: a page with fewer than 60 a second is late itself, and more pictures make it later */
  pageMs: 18,
  /**
   * Ticks that turned out too slow (the phone cannot draw so many, or the screen has fewer now) are not tried again
   * before: each try is a hitch. Twice as long each time, unless they went well for as long as that.
   */
  againMs: 2000,
  againMaxMs: 60_000,
  /** gaps that count: the mean of the worker's, the median of the page's */
  count: 12,
  pageCount: 5,
  /** no tick at so many looks in a row, one every alarmMs: back to the page's frames */
  alarmMs: 100,
  quiet: 2,
  /** a tick that seems further away than this from the page's clock is taken as now */
  clockMs: 100,
  /** the time in the top bar is written no more often than this while it runs */
  textMs: 90,
} as const;

export const PAINT = {
  /** pictures that are drawn on both canvases before the upper one goes */
  handOver: 3,
} as const;

/** `late`: a gap of so many times the median. */
export const LOG = { maxErrors: 8, maxFrames: 1200, late: 1.5 } as const;

/** The built-in practice song: everything in it is computed. */
export const DEMO = {
  /** what its keys begin with */
  key: 'practice-',
  sampleRate: 22_050,
  leadMs: 1000,
  bpm: [150, 180],
  /** beats at the first and at the second BPM */
  beats: [64, 40],
  tailMs: 1200,
} as const;

export const SOUND = {
  touch: { f: 1500, ms: 12, type: 'sine', gain: 0.04 },
  add: { f: 880, ms: 45, type: 'triangle', gain: 0.16 },
  del: { f: 330, f2: 200, ms: 70, type: 'square', gain: 0.06 },
  step: { f: 2100, ms: 10, type: 'square', gain: 0.03 },
  grow: { f: 1320, ms: 60, type: 'sine', gain: 0.14 },
  err: { f: 170, ms: 110, type: 'sine', gain: 0.1 },
} as const satisfies Record<string, { f: number; f2?: number; ms: number; type: OscillatorType; gain: number }>;

export type SoundName = keyof typeof SOUND;

export const COLOR = {
  /** the chart, black as in the game */
  bg: '#000000',
  laneEdge: 'rgba(255,255,255,0.08)',
  measure: 'rgba(255,255,255,0.62)',
  beat: 'rgba(255,255,255,0.34)',
  /** added to a snap colour for its grid lines */
  lineAlpha: '55',
  number: 'rgba(255,255,255,0.45)',
  outside: 'rgba(0,0,0,0.45)',
  anchor: 'rgba(111,140,255,0.55)',
  anchorLine: 'rgba(111,140,255,0.22)',
  rowLit: 'rgba(245,197,66,0.20)',
  rowLong: 'rgba(95,224,255,0.24)',
  laneLit: 'rgba(245,197,66,0.07)',
  badge: '#ffd23f',
  badgeText: '#14161c',
  long: '#5fe0ff',
  grey: '#555c6e',
  red: '#ff5252',
  bpm: '#ff7a7a',
  sv: '#63d18c',
  /** the strip: what was played and what is to come, the line they stand on, what is on the screen, and now */
  stripPassed: 'rgba(255,255,255,0.95)',
  stripAhead: 'rgba(255,255,255,0.42)',
  stripFloor: 'rgba(255,255,255,0.30)',
  stripView: 'rgba(255,255,255,0.22)',
  stripLine: '#ffd336',
  /** notes by lane: outer, inner and middle lanes; and those of a chart that can only be looked at */
  lanes: ['#ffffff', '#37c9ff', '#ffd336'],
  lanesView: ['#c9ced9', '#329ec6', '#c7a738'],
  select: '#ff66ab',
  selectFill: 'rgba(255,102,171,0.16)',
  receptor: 'rgba(255,255,255,0.20)',
  judge: 'rgba(255,255,255,0.55)',
  playMeasure: 'rgba(255,255,255,0.20)',
} as const;

export const FONT = 'system-ui, -apple-system, "Noto Sans KR", sans-serif';
