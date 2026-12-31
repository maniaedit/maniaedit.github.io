/** Shared plain types of the core. Nothing here knows about files, screens or sound. */

export interface TimingPoint {
  /** ms, may be fractional */
  time: number;
  /** ms per beat for a red line; the raw negative (or NaN) value for a green line */
  beatLength: number;
  meter: number;
  /** true = red line (BPM), false = green line (SV) */
  uninherited: boolean;
  /** effects bit 1 */
  kiai?: boolean;
  /** false = its line stands before `Mode: 3`, where lazer takes no SV from it */
  scrolls?: boolean;
  /** index of its line in the .osu file */
  line: number;
}

export interface Note {
  id: number;
  /** 0-based column */
  col: number;
  /** ms, exactly as in the file */
  time: number;
  /** end time of a long note, null for a normal note */
  end: number | null;
  /** index of its line in the .osu file, null when it is not in the file yet */
  line: number | null;
}

export interface Chart {
  keys: number;
  mode: number;
  version: number;
  points: TimingPoint[];
  notes: Note[];
}
