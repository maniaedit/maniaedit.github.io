/**
 * SELECT: a finger that was held draws a rectangle of cells, as in a spreadsheet, and the buttons copy, paste, mirror
 * and delete. What is selected, and where the next paste goes. What the fingers mean is in gestures.ts. No DOM.
 */
import type { Note } from '../core/types';
import type { Changed, Tick } from '../core/time';
import { EDIT } from '../data/config';
import { beatsOf, type Cells, type Clip, copy, flip, lopsided, type Made, mirrored, notesIn, type Paste, paste, planPaste, type Spot, spanOf } from './clip';
import { clamp, type EditView } from './edit-view';

interface Cell {
  lane: number;
  tick: Tick;
}
/** `still` stays where it is, the finger moves the other one. */
interface Corners {
  still: Cell;
  moved: Cell;
}
/** A finger on a handle: the corner it moves, and how far that corner's cell is from the finger. */
export interface Grip {
  corners: Corners;
  dx: number;
  dy: number;
}
interface Drag {
  grip: Grip | null;
  y: number;
  /** how far from the top and the bottom edge the chart scrolls: a finger that landed there has to push on first */
  room: { top: number; bottom: number };
}

const S = EDIT.select;
/** Keeps the last answer until what it depends on changes. */
function kept<K extends readonly unknown[], T>(make: (...on: K) => T): (...on: K) => T {
  let last: { on: K; is: T } | null = null;
  return (...on) => (last && on.every((x, i) => x === last!.on[i]) ? last : (last = { on, is: make(...on) })).is;
}

export class Select {
  on = false;
  clip: Clip | null = null;
  /** where PASTE puts the clip, drawn there; without it PASTE only brings it to the first selected cell */
  ghost: Spot | null = null;
  /** what is selected, or where the clip under the ghost was copied */
  private corners: Corners | null = null;
  /** the finger that draws */
  private drag: Drag | null = null;
  /** while a finger only holds a cell: what that replaced */
  private before: { corners: Corners | null; ghost: Spot | null } | null = null;
  /** first note of each paste and where it went, so that UNDO and REDO take the ghost along */
  private readonly pasted = new Map<number, Spot>();
  /** the last FLIP left notes out: pressed again right after, for the same cells, it brings them back */
  private flipped: { revision: number; corners: Corners | null } | null = null;
  /** they are shown for a moment */
  left: { notes: readonly Made[]; t: number } | null = null;

  constructor(private readonly v: EditView) {}

  // ---- what is there ----
  get dragging(): boolean {
    return this.drag !== null;
  }
  get cells(): Cells | null {
    return this.corners && this.cellsOf(this.corners);
  }
  private readonly cellsOf = kept(({ still: a, moved: b }: Corners): Cells => {
    const [low, high] = a.tick.exact <= b.tick.exact ? [a.tick, b.tick] : [b.tick, a.tick];
    return { left: Math.min(a.lane, b.lane), right: Math.max(a.lane, b.lane), low, high };
  });
  get beats(): number {
    return this.cells ? beatsOf(this.v, this.cells) : 0;
  }
  /** The notes that begin in the selected cells. */
  get notes(): readonly Note[] {
    return this.cells ? this.notesOf(this.cells, this.v.chart.revision) : [];
  }
  private readonly notesOf = kept((c: Cells, _revision: number) => notesIn(this.v, c));
  /** What PASTE would do where the ghost is. */
  get plan(): Paste | null {
    const { v, clip, ghost } = this;
    return clip && ghost && this.planOf(clip, ghost, v.chart.revision, v.from, v.to);
  }
  private readonly planOf = kept((clip: Clip, ghost: Spot, _revision: number, _from: number, _to: number) => planPaste(this.v, clip, ghost));
  /** The edges of the ghost: lanes, and ms. */
  get box(): { left: number; right: number; from: number; to: number } | null {
    const { clip, ghost, v } = this;
    if (!clip || !ghost) return null;
    const low = ghost.beat - clip.half;
    return { left: ghost.lane, right: ghost.lane + clip.width - 1, from: v.grid.placeOf(low).exact, to: v.grid.placeOf(low + clip.beats).exact };
  }

  /** Where PASTE writes, else what is selected, ms. */
  get span(): { from: number; to: number } | null {
    return this.box ?? (this.cells && spanOf(this.v, this.cells));
  }

  get can(): { copy: boolean; paste: boolean; flip: boolean; del: boolean } {
    const { notes, plan, clip, cells, ghost } = this;
    return {
      copy: notes.length > 0,
      paste: plan ? plan.add.length > 0 : clip !== null && cells !== null,
      flip: ghost ? this.clipTurns(clip!) : this.turnsBack || (notes.length > 0 && this.notesTurn(notes, cells!)),
      del: notes.length > 0,
    };
  }
  private readonly clipTurns = kept((clip: Clip) => lopsided(clip.notes, clip.width));
  private readonly notesTurn = kept((notes: readonly Note[], c: Cells) =>
    lopsided(notes.map(n => ({ lane: n.col - c.left, at: n.time, end: n.end })), c.right - c.left + 1));

  private get turnsBack(): boolean {
    return this.flipped?.revision === this.v.chart.revision && this.flipped.corners === this.corners;
  }

  // ---- the buttons ----
  turn(on: boolean): void {
    this.on = on;
    this.forget();
  }
  private forget(): void {
    this.corners = this.ghost = this.drag = this.before = this.left = null;
  }
  /** The ghost stands right behind what was copied. */
  copy(): void {
    const { cells, notes, v } = this;
    if (!cells || !notes.length) return;
    this.clip = copy(v, cells, notes);
    this.ghost = { beat: v.grid.beatOf(cells.low) + this.clip.beats, lane: cells.left };
    this.pasted.clear();
  }
  /** The ghost goes on behind what was pasted. Without one it comes first, so that nothing is written unseen. */
  paste(): Changed | null {
    const { clip, cells, ghost, plan, v } = this;
    if (clip && cells && !ghost) this.goTo(this.spotAt(clip, cells.left, cells.low));
    const change = ghost && plan && paste(v, plan);
    if (!change) return null;
    this.pasted.set(change.added[0]!.id, ghost);
    this.goTo(this.after(ghost));
    return change;
  }
  /** What was copied or selected is no longer marked: it may be far away by now, and DEL would take it. */
  private goTo(ghost: Spot): void {
    this.ghost = ghost;
    this.corners = null;
  }
  private after(spot: Spot): Spot {
    return { beat: spot.beat + this.clip!.beats, lane: spot.lane };
  }
  /** Mirrors the ghost, else the selected notes. Null when nothing in the chart changed. */
  flip(): Changed | null {
    const { clip, cells, notes, v } = this;
    if (this.ghost) {
      this.clip = mirrored(clip!);
      return null;
    }
    this.left = null;
    if (this.turnsBack) return v.chart.undo();
    if (!cells) return null;
    const { change, out } = flip(v, cells, notes);
    this.flipped = out.length ? { revision: v.chart.revision, corners: this.corners } : null;
    if (out.length) this.left = { notes: out, t: performance.now() };
    return change;
  }
  del(): Changed | null {
    const { notes } = this;
    return this.v.chart.edit(g => {
      for (const n of notes) g.remove(n.id);
    });
  }
  /** After UNDO or REDO: the ghost goes back with its paste, and on again. Other lanes are other cells. */
  travelled(change: Changed, forward: boolean): void {
    this.left = null;
    if (change.keys) this.forget();
    const [came, went] = forward ? [change.added, change.removed] : [change.removed, change.added];
    const first = came[0]?.id ?? -1;
    const spot = this.pasted.get(first);
    const at = this.before ?? this;
    if (spot && at.ghost && !went.some(n => n.id === first)) at.ghost = forward ? this.after(spot) : spot; // else it was a FLIP of them
  }

  // ---- the finger ----
  private cellAt(x: number, y: number): Cell {
    return { lane: this.v.laneAt(x), tick: this.v.snap(this.v.timeAtY(y)) };
  }
  private spotAt(clip: Clip, lane: number, tick: Tick): Spot {
    return { beat: this.v.grid.beatOf(tick), lane: clamp(lane, 0, Math.max(0, this.v.lanes - clip.width)) };
  }
  /** The round handles: bottom left and top right. None under a ghost. */
  get handles(): { x: number; y: number }[] {
    const { cells, v, ghost } = this;
    if (!cells || ghost) return [];
    const { from, to } = spanOf(v, cells);
    const at = (x: number, time: number): { x: number; y: number } => ({ x: clamp(x, S.handlePx + 1, v.W - S.handlePx - 1), y: v.yOf(time) });
    return [at(cells.left * v.laneW, from), at((cells.right + 1) * v.laneW, to)];
  }
  /**
   * The handle under a finger, the nearer one: each is felt some way around it, and at the edge of the screen further in.
   * The middle of a rectangle so small that they reach it stays free for a new one.
   */
  gripAt(x: number, touchY: number): Grip | null {
    const { cells, v } = this;
    const y = touchY - EDIT.touchFixPx;
    const [low, high] = this.handles;
    if (!cells || !low || !high) return null;
    const half = S.touchPx / 2;
    const inside = (at: number, a: number, b: number): boolean => Math.abs(at - (a + b) / 2) <= (Math.abs(a - b) * S.middle) / 2;
    if (inside(x, low.x, high.x) && inside(y, low.y, high.y)) return null;
    /** px from a handle, which near the edge of the screen is a stretch that goes as far in as its touch area would go out */
    const off = (at: number, d: number, end: number): number => {
      const shown = clamp(d, half, end - half);
      return at - clamp(at, Math.min(d, shown), Math.max(d, shown));
    };
    const felt = [low, high].map(d =>
      d.y > -half && d.y < v.H + half && Math.hypot(off(x, d.x, v.W), off(y, d.y, v.H)) <= half ? Math.hypot(x - d.x, y - d.y) : Infinity);
    const near = Math.min(...felt);
    if (near === Infinity) return null;
    const first = { lane: cells.left, tick: cells.low };
    const last = { lane: cells.right, tick: cells.high };
    const corners = felt[0] === near ? { still: last, moved: first } : { still: first, moved: last };
    return { corners, dx: v.laneCentre(corners.moved.lane) - x, dy: v.yOf(corners.moved.tick.exact) - y };
  }

  /** A finger has held a cell long enough: that one is selected, unless the finger only rests. */
  hold(lane: number, tick: Tick): void {
    this.before = { corners: this.corners, ghost: this.ghost };
    this.ghost = null;
    this.one(lane, tick);
  }
  /** It moves now, having landed at this height: from the cell it held, or with a handle. */
  begin(y: number, grip: Grip | null): void {
    const room = (px: number): number => Math.min(S.edge.px, px - EDIT.slopPx);
    this.drag = { grip, y, room: { top: room(y), bottom: room(this.v.H - y) } };
    this.ghost = this.before = null;
    if (grip) this.corners = grip.corners;
  }
  /** The corner goes to the cell the finger is on. Also called when the chart moved under it. */
  follow(x: number, y: number): void {
    const { drag, corners, v } = this;
    if (!drag || !corners) return;
    drag.y = y;
    if (y > S.edge.px && y < v.H - S.edge.px) drag.room = { top: S.edge.px, bottom: S.edge.px };
    const { grip } = drag;
    const [px, py] = grip ? [x + grip.dx, y + grip.dy] : [x, y - EDIT.touchFixPx];
    const { lane, tick } = corners.moved;
    // on the border of two cells it does not flicker: it has to come a little way into the next one
    const over = this.cellAt(px, py);
    const back = (d: number): number => Math.sign(d) * S.hystPx;
    const moved = this.cellAt(px + back(lane - over.lane), py + back(over.tick.exact - tick.exact));
    if (moved.lane !== lane || moved.tick.exact !== tick.exact || moved.tick.div !== tick.div) this.corners = { still: corners.still, moved };
  }
  /** px per second the chart goes down for a finger near the top edge, negative near the bottom one. */
  get edgeSpeed(): number {
    const { drag, v } = this;
    if (!drag) return 0;
    const { deep, slow, fast } = S.edge;
    const top = drag.room.top - drag.y;
    const bottom = drag.room.bottom - (v.H - drag.y);
    const into = Math.max(top, bottom);
    if (into <= 0) return 0;
    const speed = slow + (fast - slow) * Math.min(1, into / deep) ** 2;
    return top > bottom ? speed : -speed;
  }
  /** Lifted, or taken away by the phone: what is drawn is selected. */
  end(): void {
    this.drag = this.before = null;
  }
  /** What was copied stands there, for PASTE; with nothing copied yet the cell is selected. */
  tap(lane: number, tick: Tick): void {
    if (this.clip) this.goTo(this.spotAt(this.clip, lane, tick));
    else this.one(lane, tick);
  }
  private one(lane: number, tick: Tick): void {
    this.corners = { still: { lane, tick }, moved: { lane, tick } };
  }
  /** The finger only rested, or meant something else: what was selected before is selected again. */
  cancel(): void {
    if (this.before) ({ corners: this.corners, ghost: this.ghost } = this.before);
    this.end();
  }
}
