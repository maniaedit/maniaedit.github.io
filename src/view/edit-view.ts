/**
 * The editor's picture of a chart: plain time, px per beat, no SV. Geometry, what a touch hits, and how the view
 * moves. No DOM. The row of a tick is the band between the middles to its neighbours: what is drawn is what is hit.
 */
import type { Note } from '../core/types';
import type { ChartDoc, Divisor, SnapGrid, Tick } from '../core/time';
import { GRID, RATE } from '../core/numbers';
import { EDIT } from '../data/config';

/** Something in the file that is shown but cannot be edited; nothing can be placed on it. */
export interface Fixed {
  col: number;
  time: number;
  /** null = no body */
  end: number | null;
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const now = (): number => performance.now();

export class EditView {
  W = 0;
  H = 0;
  lineY = 0;
  /** the chosen snap; rows may be coarser, see divIn() */
  div: Divisor = EDIT.snap;
  /** the zoom at 1.00x, px per beat of `beat`. Another rate does not touch it. */
  base: number = EDIT.zoom.start;
  /** of PLAY, in hundredths: 75 is 0.75x */
  rate: number = RATE.one;
  /** time on the anchor line; the resting target of the view */
  line = 0;
  /** time drawn there right now (eases toward `line`) */
  view = 0;
  tau: number = EDIT.inertia.settleTau;
  flinging = false;
  /** a finger or the strip moves the view: it does not ease by itself */
  held = false;
  step: { from: number; t0: number } | null = null;

  constructor(
    readonly chart: ChartDoc,
    readonly grid: SnapGrid,
    /** ms: the beat the zoom counts in */
    readonly beat: number,
    public from: number,
    public to: number,
    public fixed: readonly Fixed[] = [],
  ) {
    this.line = this.view = this.snap(from).exact;
  }

  resize(W: number, H: number): void {
    this.W = W;
    this.H = H;
    this.lineY = Math.round(Math.max(H * 0.45, H - EDIT.nowFromBottom));
  }

  // ---- geometry ----
  /** follows the key count, also when an undo changes it */
  get lanes(): number {
    return this.chart.keys;
  }
  get laneW(): number {
    return this.W / this.lanes;
  }
  /**
   * px per beat as shown. A slower song is drawn that much larger, so that PLAY scrolls as many px in a real second at
   * every rate; EDIT has the picture of PLAY. Set, it is the zoom at this rate.
   */
  get ppb(): number {
    return this.base / (this.rate / RATE.one);
  }
  set ppb(px: number) {
    this.base = px * (this.rate / RATE.one);
  }
  /**
   * How far a pinch goes. Every zoom that can be set at one rate has its counterpart at all the others, so the scroll
   * is as fast at each of them: nothing is cut short when the rate changes. That is why 1.00x may show less than its
   * own limit, if that was set at a slower rate; a pinch goes on from there and not below it.
   */
  get zoomMin(): number {
    const rate = this.rate / RATE.one;
    return Math.min(this.ppb, rate < 1 ? Math.max(EDIT.zoom.min, EDIT.zoom.least / rate) : EDIT.zoom.min / rate);
  }
  get zoomMax(): number {
    return EDIT.zoom.max / (this.rate / RATE.one);
  }
  get pxPerMs(): number {
    return this.ppb / this.beat;
  }
  yOf(time: number, view = this.view): number {
    return this.lineY - (time - view) * this.pxPerMs;
  }
  timeAtY(y: number, view = this.view): number {
    return view + (this.lineY - y) / this.pxPerMs;
  }
  laneAt(x: number): number {
    return clamp(Math.floor(x / this.laneW), 0, this.lanes - 1);
  }
  laneCentre(lane: number): number {
    return (lane + 0.5) * this.laneW;
  }
  /**
   * The snap that counts in a section at this zoom: the finest one, on the way to the chosen one, whose lines are far
   * enough apart to be drawn. So nothing is ever written to a row that is not on the screen.
   */
  divIn(section: number): Divisor {
    const beatPx = this.grid.sections[section]!.beatLength * this.pxPerMs;
    let best: Divisor = 1;
    for (const d of GRID.divisors) if (this.div % d === 0 && beatPx / d >= EDIT.minLinePx) best = d;
    return best;
  }
  /** The rows on the screen. */
  ticks(from: number, to: number): Tick[] {
    const out: Tick[] = [];
    for (const t of this.grid.ticks(from, to, this.div)) {
      const div = this.divIn(t.section);
      if (div === t.div) out.push(t);
      else if (div % t.role === 0) out.push(this.grid.tick(t.section, (t.n * div) / t.div, div));
    }
    return out;
  }
  /** Height of the row around a tick. */
  rowPx(tick: Tick): number {
    const row = this.grid.rowOf(tick);
    return (row.to - row.from) * this.pxPerMs;
  }
  /**
   * Height of the ordinary rows on the line. Notes are drawn by it and must not blink while the chart runs: so neither
   * a lower last row before a red line counts, nor a section that is lower than a note.
   */
  get pitch(): number {
    const { sections } = this.grid;
    let { index } = this.grid.sectionAt(this.view);
    while (index > 0 && (sections[index]!.end - sections[index]!.time) * this.pxPerMs < EDIT.noteH) index--;
    return (sections[index]!.beatLength * this.pxPerMs) / this.divIn(index);
  }
  /** Bars never reach out of their row, so a bar on the grid is always inside the cell that hits it. */
  noteH(rowPx: number = this.pitch): number {
    return clamp(rowPx - EDIT.noteGap, EDIT.noteMinH, EDIT.noteH);
  }

  /** The nearest tick that can be scrolled to and written on. */
  snap(time: number): Tick {
    const at = clamp(time, this.from, this.to);
    const section = this.grid.sectionAt(at).index;
    let t = this.grid.nearest(at, this.divIn(section));
    if (t.section !== section) t = this.grid.tick(t.section, 0, this.divIn(t.section));
    if (t.exact < this.from - 1e-6) t = this.grid.step(t, 1);
    else if (t.exact > this.to + 1e-6) {
      const back = this.grid.step(t, -1);
      if (back.exact >= this.from - 1e-6) t = back;
    }
    return t;
  }
  /** Before the first row or after the last one: no cell there. */
  outside(time: number): boolean {
    const t = this.snap(time);
    const row = this.grid.rowOf(t);
    return time < row.from || time >= row.to;
  }

  // ---- what is where ----
  private reach(tick: Tick): number {
    return Math.max(this.noteH(this.rowPx(tick)) / 2 / this.pxPerMs, this.gapAt(tick));
  }
  /** Nearer than this (ms) to a note on this row there is no room for another one in its lane. */
  gapAt(tick: Tick): number {
    const row = this.grid.rowOf(tick);
    return Math.min(EDIT.minGapMs, (row.to - row.from) / 2);
  }
  /** What lies in a lane between two times, long notes that only pass included. */
  between(col: number, from: number, to: number): { notes: Note[]; fixed: boolean } {
    return {
      notes: this.chart.notes.inColumn(col, from, to),
      fixed: this.fixed.some(f => f.col === col && f.time <= to && (f.end ?? f.time) >= from),
    };
  }
  /** The note that takes this cell: its head, its tail or its body lies on the line. */
  occupant(col: number, tick: Tick): Note | null {
    const r = this.reach(tick);
    let best: Note | null = null;
    let bestD = Infinity;
    for (const n of this.chart.notes.inColumn(col, tick.exact - r, tick.exact + r)) {
      const d = distance(n, tick.exact);
      if (d < bestD) [best, bestD] = [n, d];
    }
    return best;
  }
  blocked(col: number, tick: Tick): boolean {
    const r = this.reach(tick);
    return this.fixed.some(f => f.col === col && distance(f, tick.exact) <= r);
  }
  /**
   * The note a finger at this time means, or null for the empty cell. A note on the line owns its whole row. One off
   * the line (another snap, or off the grid) is hit where the finger is nearer to it than to the empty line.
   */
  hit(col: number, time: number, tick: Tick): Note | null {
    const row = this.grid.rowOf(tick);
    const bar = this.noteH(this.rowPx(tick)) / 2 / this.pxPerMs;
    const own = Math.abs(time - tick.exact);
    let best = this.occupant(col, tick);
    let bestD = best ? Math.min(own, distance(best, time)) : own;
    for (const n of this.chart.notes.inColumn(col, row.from - bar, row.to + bar)) {
      if (n === best) continue;
      const d = distance(n, time);
      const inRow = n.time >= row.from && n.time < row.to;
      if ((inRow || d <= bar) && d < bestD) [best, bestD] = [n, d];
    }
    return best;
  }

  /**
   * The heads and ends in any lane that are part of a chord at this place, the nearest first. Notes that sound together
   * must have one time, and programs do not agree on how to round: so what is already there decides. Only rounding is
   * evened out: one further from the place than GRID.chordMs is no part of this chord.
   */
  chordAt(exact: number, from = -Infinity, to = Infinity): number[] {
    const off = (t: number): number => Math.abs(t - exact);
    return [...this.chart.notes.visible(exact - GRID.chordMs, exact + GRID.chordMs), ...this.fixed]
      .flatMap(n => [n.time, n.end ?? n.time])
      .filter(t => t >= from && t < to && Number.isInteger(t) && off(t) <= GRID.chordMs)
      .sort((a, b) => off(a) - off(b) || a - b);
  }
  /** The time a new note of this lane gets on a tick from a chord that is there; null when there is none. */
  private chordTime(col: number, tick: Tick, head: number | null): number | null {
    const row = this.grid.rowOf(tick);
    const gap = this.gapAt(tick);
    const free = (t: number): boolean => {
      const there = this.between(col, head ?? t - gap, t + gap);
      return there.notes.length === 0 && !there.fixed;
    };
    return this.chordAt(tick.exact, row.from, row.to).find(free) ?? null;
  }
  /** Head and end of a new note; one put back in the place of a note of the file gets the times of that one. */
  timesFor(col: number, start: Tick, end: Tick | null): { time: number; end: number | null } {
    const gone = this.chart.goneNote(col, start.time);
    const time = this.chordTime(col, start, null) ?? gone?.time ?? start.time;
    if (!end) return { time, end: null };
    const own = gone?.end != null && Math.abs(gone.end - end.time) <= GRID.onGridMs ? gone.end : end.time;
    return { time, end: this.chordTime(col, end, time) ?? own };
  }

  // ---- long notes ----
  /** Rows from a tick to a time, with fraction. */
  rowsTo(start: Tick, time: number): number {
    let cur = start;
    let next = this.grid.step(cur, 1);
    let rows = 0;
    while (next.exact <= time) {
      cur = next;
      next = this.grid.step(cur, 1);
      rows++;
    }
    return rows + (time - cur.exact) / (next.exact - cur.exact);
  }
  endOf(start: Tick, rows: number): Tick {
    return this.grid.step(start, rows);
  }
  /** May a long note from this tick span so many rows? Not into the next note of its lane. */
  canSpan(col: number, start: Tick, rows: number): boolean {
    if (rows <= 0) return true;
    const end = this.endOf(start, rows);
    if (end.exact > this.to + 1e-6) return false;
    const next = this.chart.notes.nextHead(col, start.time);
    const gap = Math.min(EDIT.minGapMs, (end.exact - this.grid.step(end, -1).exact) / 2);
    if (next && next.time < end.exact + gap) return false;
    return !this.fixed.some(f => f.col === col && f.time > start.time && f.time < end.exact + gap);
  }
  spanUpTo(col: number, start: Tick, rows: number): number {
    let r = Math.max(0, rows);
    while (r > 0 && !this.canSpan(col, start, r)) r--;
    return r;
  }

  // ---- motion ----
  jump(time: number): void {
    this.line = this.view = this.snap(time).exact;
    this.flinging = false;
    this.step = null;
  }
  /** Playing stopped here: the picture stays as it is, on a row or not, until something moves it. */
  rest(time: number): void {
    this.line = this.view = clamp(time, this.from, this.to);
    this.flinging = false;
    this.step = null;
  }
  setDiv(div: Divisor): void {
    this.div = div;
    if (!this.held) this.settle(this.line);
  }
  settle(time: number = this.view): void {
    this.line = this.snap(time).exact;
    this.tau = EDIT.inertia.settleTau;
    this.flinging = false;
  }
  setRange(from: number, to: number): void {
    this.from = from;
    this.to = to;
    if (!this.held && (this.line < from || this.line > to)) this.settle(this.line);
  }
  /** A touch during a fling stops it on the nearest row. True if there was a real fling to stop. */
  stopFling(): boolean {
    const far = this.flinging && Math.abs(this.line - this.view) * this.pxPerMs > EDIT.flingStopPx;
    if (far) this.settle();
    this.flinging = false;
    return far;
  }
  /** The finger let go at this speed (px/s). */
  release(speed: number): void {
    const I = EDIT.inertia;
    this.held = false;
    if (Math.abs(speed) < I.minFlingSpeed) {
      this.settle();
      return;
    }
    this.line = this.snap(this.view + (speed * I.tau) / this.pxPerMs).exact;
    this.tau = I.tau;
    this.flinging = true;
  }
  /** One row up, eased over a moment, then still again. */
  stepRow(): void {
    this.step = { from: this.view, t0: now() };
    this.line = this.snap(this.grid.step(this.snap(this.line), 1).exact).exact;
    this.flinging = false;
  }
  stepBack(): void {
    this.settle(this.grid.step(this.snap(this.line), -1).exact);
    this.step = null;
  }
  /** After undo/redo the view moves only if the changed row is really out of sight, and then just far enough. */
  reveal(time: number): void {
    if (this.inSight(time)) return;
    const y = this.yOf(time);
    const inset = Math.min(EDIT.insetPx, this.H / 2);
    const want = y < 0 ? inset : this.H - inset;
    this.step = null;
    this.settle(time - (this.lineY - want) / this.pxPerMs);
  }
  private inSight(time: number): boolean {
    const half = EDIT.noteH / 2;
    const y = this.yOf(time);
    return y >= -half && y <= this.H + half;
  }
  /**
   * A stretch comes into sight, as much of it as fits above the middle of the chart: what stands before it stays in
   * sight below. Nothing moves when it is there already.
   */
  showSpan(from: number, to: number): void {
    const low = this.yOf(from);
    const high = this.yOf(to);
    const want = Math.min(EDIT.insetPx + low - high, this.H / 2);
    if (low <= this.H && (high >= 0 || low >= want - 1)) return;
    this.step = null;
    this.settle(this.view + (want - low) / this.pxPerMs);
  }
  /** Shows one of several places: none when one is in sight already, else the nearest. */
  revealOne(times: readonly number[]): void {
    if (times.length === 0 || times.some(t => this.inSight(t))) return;
    this.reveal(times.reduce((a, b) => (Math.abs(b - this.view) < Math.abs(a - this.view) ? b : a)));
  }
  /** Moves the view on; true while it is still moving. */
  advance(dt: number): boolean {
    if (this.step) {
      const f = Math.min(1, (now() - this.step.t0) / EDIT.edge.easeMs);
      this.view = this.step.from + (this.line - this.step.from) * (1 - (1 - f) ** 2);
      if (f >= 1) {
        this.view = this.line;
        this.step = null;
      }
      return true;
    }
    if (this.held || this.view === this.line) return false;
    const I = EDIT.inertia;
    const d = this.line - this.view;
    const px = Math.abs(d) * this.pxPerMs;
    const tau = Math.min(this.tau, I.settleTau + (this.tau - I.settleTau) * Math.min(1, px / I.tailPx));
    if (px < 0.4) {
      this.view = this.line;
      this.flinging = false;
    } else this.view += d * (1 - Math.exp(-dt / tau));
    return true;
  }
}

/** ms from a time to a note: 0 inside a long note. */
function distance(n: Pick<Note, 'time' | 'end'>, time: number): number {
  if (time < n.time) return n.time - time;
  return Math.max(0, time - Math.max(n.time, n.end ?? n.time));
}
