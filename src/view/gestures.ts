/**
 * Touches on the chart, as settled in trial 3, plus the pinch. One finger = one gesture = one undo step.
 *
 * mode: 'pending'  may still write (a "writer")
 *       'scroll'   moves the chart; until `confirmed` it may still turn out to be a smeared tap
 *       'held'     wants to scroll but may not yet: another finger scrolls or drags a long note
 *       'rested'   scrolled, then stood still while the other thumb went on; moving again, it scrolls again
 *       'idle'     writes nothing but may still scroll
 *       'pinch'    one of the two fingers that zoom
 *       'select'   draws a rectangle of cells (select.ts); all others only scroll then
 *       'dead'     called off for good
 *
 * While SELECT is on nothing is written: a tap and a completed hold go to select.ts, and everything else is the same.
 */
import type { Note } from '../core/types';
import type { Changed, Tick } from '../core/time';
import { EDIT, type SoundName } from '../data/config';
import { clamp, type EditView } from './edit-view';
import { type Grip, Select } from './select';

export interface Stretch {
  lane: number;
  start: Tick;
  rows: number;
  travelled: boolean;
  grown: boolean;
  zone: { since: number; top: number; low: number; paused: boolean } | null;
  /** coming back from the top edge: the end waits until the finger has reached it */
  cap: number | null;
  stepAt: number;
  stepRows: number;
}

type Mode = 'pending' | 'scroll' | 'held' | 'rested' | 'idle' | 'pinch' | 'select' | 'dead';
type Timer = 'armTimer' | 'ringTimer' | 'confirmTimer' | 'keepTimer' | 'fadeTimer' | 'dropTimer';
const TIMERS: readonly Timer[] = ['armTimer', 'ringTimer', 'confirmTimer', 'keepTimer', 'fadeTimer', 'dropTimer'];

export interface Finger {
  id: number;
  x0: number;
  y0: number;
  x: number;
  y: number;
  /** when it landed: by the event's clock, and when the page got to it */
  t0: number;
  w0: number;
  maxDx: number;
  maxDy: number;
  maxR: number;
  samples: { t: number; y: number }[];
  lane: number;
  mode: Mode;
  writer: boolean;
  confirmed: boolean;
  slide: boolean;
  tick: Tick | null;
  hit: Note | null;
  /** SELECT: the handle it landed on */
  grip: Grip | null;
  stretch: Stretch | null;
  armed: boolean;
  kept: boolean;
  yArm: number;
  xWait: number;
  waitFrom: number;
  dropAt: number;
  yRest: number | null;
  view0: number;
  line0: number;
  ref: { y: number; time: number };
  timers: Partial<Record<Timer, ReturnType<typeof setTimeout>>>;
}

export type Plan =
  | { type: 'none'; lane: number; tick: Tick }
  | { type: 'del'; lane: number; tick: Tick; old: Note }
  /** `time` and `end` are what is written: a chord may be a ms beside its line */
  | { type: 'add'; lane: number; tick: Tick; start: Tick; rows: number; time: number; end: number | null };

interface Pair {
  a: Finger;
  b: Finger;
  d0: number;
  /** `live`: not scrolling for sure yet, and not called off; `drags`: it was already dragging a long note */
  at: Map<Finger, { x: number; y: number; live: boolean; drags: boolean }>;
  /** landed at the same moment: one of them may stand still, and until one thing is sure nothing is written */
  together: boolean;
  /** the second one landed while the other one was scrolling */
  joined: boolean;
  /** the beat under their middle when the second one landed */
  time: number;
}

interface Pinch {
  a: Finger;
  b: Finger;
  /** at this distance the zoom is `ppb` */
  d: number;
  ppb: number;
  /** the beat that stays under their middle */
  time: number;
  /** The first px went by before it was sure that this is a pinch. They are caught up with over a moment. */
  t0: number;
  ratio: number;
  shift: number;
}

export interface GestureEvents {
  sound(name: SoundName): void;
  buzz(ms: number): void;
  redraw(): void;
  edited(change: Changed): void;
  /** a finger tried to write where nothing may be written */
  refused(): void;
  zoomed(): void;
}

export interface TouchInfo {
  id: number;
  /** px inside the chart */
  x: number;
  y: number;
  /** performance clock */
  t: number;
}

const now = (): number => performance.now();
const SLOP = EDIT.slopPx;

export class Gestures {
  readonly fingers = new Map<number, Finger>();
  /** finger that moves the chart */
  scroller: Finger | null = null;
  private pair: Pair | null = null;
  pinch: Pinch | null = null;
  miss: { x: number; y: number; t: number } | null = null;
  readonly select: Select;
  /** the last picture of a chart that a selecting finger scrolls at its edge */
  private edgeAt = 0;
  private edged = false;
  readonly counts = { touches: 0, added: 0, deleted: 0, long: 0, scrolls: 0, pinches: 0, smears: 0, keptTaps: 0, refused: 0 };

  constructor(
    readonly v: EditView,
    readonly writable: boolean,
    private readonly on: GestureEvents,
  ) {
    this.select = new Select(v);
  }

  // ---- lookups ----
  writers(): Finger[] {
    return [...this.fingers.values()].filter(p => p.writer && p.mode === 'pending' && p.tick);
  }
  private clear(p: Finger, ...names: Timer[]): void {
    for (const n of names.length ? names : TIMERS) clearTimeout(p.timers[n]);
  }
  private here(p: Finger): boolean {
    return this.fingers.get(p.id) === p;
  }

  /** What lifting this finger would do right now. Drawn as the ghost, and done by commit(). */
  plan(p: Finger): Plan {
    const v = this.v;
    const s = p.stretch;
    const tick = p.tick!;
    if (p.lane >= v.lanes) return { type: 'none', lane: p.lane, tick }; // it went while the finger was down
    if (s) {
      if (v.occupant(s.lane, s.start) || v.blocked(s.lane, s.start) || !v.canSpan(s.lane, s.start, s.rows)) {
        return { type: 'none', lane: s.lane, tick: s.start };
      }
      const end = v.endOf(s.start, s.rows);
      return { type: 'add', lane: s.lane, tick: end, start: s.start, rows: s.rows, ...v.timesFor(s.lane, s.start, s.rows > 0 ? end : null) };
    }
    if (p.hit) {
      return p.lane === p.hit.col && v.chart.notes.get(p.hit.id) === p.hit
        ? { type: 'del', lane: p.lane, tick, old: p.hit }
        : { type: 'none', lane: p.lane, tick };
    }
    if (v.occupant(p.lane, tick) || v.blocked(p.lane, tick)) return { type: 'none', lane: p.lane, tick };
    return { type: 'add', lane: p.lane, tick, start: tick, rows: 0, ...v.timesFor(p.lane, tick, null) };
  }

  private commit(p: Finger): void {
    if (this.select.on) {
      this.pick(p);
      return;
    }
    const plan = this.plan(p);
    if (plan.type === 'none') {
      this.on.sound('err');
      return;
    }
    const change = this.v.chart.edit(g => {
      if (plan.type === 'del') g.remove(plan.old.id);
      else {
        const { lane: col, time, end } = plan;
        g.add({ col, time, end, line: this.v.chart.goneNote(col, time)?.line ?? null });
      }
    });
    if (!change) return;
    if (plan.type === 'del') this.counts.deleted++;
    else {
      this.counts.added++;
      if (plan.rows > 0) this.counts.long++;
    }
    this.on.sound(plan.type === 'del' ? 'del' : 'add');
    this.on.buzz(EDIT.vibrate.edit);
    this.on.edited(change);
  }

  private callOff(p: Finger, loud: boolean): void {
    p.mode = 'dead';
    this.clear(p);
    if (p.armed && this.select.on) {
      p.armed = false;
      this.select.cancel();
    }
    if (loud) this.on.sound('err');
  }

  // ---- the wait for a long note ----
  /** May this finger still become a long note? A thumb may settle sideways, not up or down. */
  canArm(p: Finger): boolean {
    if (!p.writer || p.mode !== 'pending' || !p.tick || p.hit || p.kept || p.maxDy > SLOP) return false;
    if (this.select.on) return !p.grip && !this.pair?.together; // two that landed together zoom or scroll
    return !this.v.occupant(p.lane, p.tick) && !this.v.blocked(p.lane, p.tick);
  }
  private startWait(p: Finger): void {
    this.clear(p, 'ringTimer', 'armTimer');
    p.waitFrom = now();
    p.xWait = p.x;
    p.timers.ringTimer = setTimeout(this.on.redraw, EDIT.ringFromMs);
    p.timers.armTimer = setTimeout(() => {
      if (!this.here(p)) return;
      if (this.select.on && this.pair?.together) this.startWait(p); // the other one of the two may lift and leave it alone
      if (!this.canArm(p)) return;
      p.armed = true;
      p.yArm = p.y;
      if (this.select.on) {
        this.dropHolds(p);
        this.select.hold(p.lane, p.tick!);
      }
      this.on.redraw();
    }, EDIT.holdWaitMs);
  }
  /** A thumb that just stays on the glass was not tapping: its ghost fades, and lifting it does nothing. */
  private startRest(p: Finger): void {
    const ms = p.hit ? EDIT.dropDelMs : EDIT.dropMs;
    p.dropAt = now() + ms;
    p.timers.fadeTimer = setTimeout(this.on.redraw, ms - EDIT.fadeMs);
    p.timers.dropTimer = setTimeout(() => {
      if (!this.here(p) || p.mode !== 'pending' || p.stretch) return;
      this.callOff(p, false);
      this.on.redraw();
    }, ms);
  }
  ghostAlpha(p: Finger, t: number): number {
    return p.stretch ? 1 : clamp((p.dropAt - t) / EDIT.fadeMs, 0, 1);
  }

  /** The end follows the finger's own row, never past the next note. In the top edge it is a counter: see edgeStep(). */
  private updateStretch(p: Finger, s: Stretch): void {
    const v = this.v;
    const before = s.rows;
    const c = EDIT.edge;
    const hyst = EDIT.dragRowHyst;
    if (p.yArm - p.y >= hyst * v.rowPx(s.start)) s.travelled = true;
    if (!s.travelled) return;
    const exact = v.rowsTo(s.start, v.timeAtY(p.y, v.line));
    const own = Math.max(0, Math.round(exact));
    if (p.y <= c.px) {
      const z = s.zone;
      if (!z) {
        // entering the edge: never above the topmost row that is fully visible
        const full = Math.max(0, Math.floor(v.rowsTo(s.start, v.timeAtY(0, v.line)) - 0.5 + 1e-6));
        s.rows = v.spanUpTo(s.lane, s.start, Math.min(own, full));
        s.zone = { since: now(), top: p.y, low: p.y, paused: false };
      } else if (!z.paused) {
        z.top = Math.min(z.top, p.y);
        if (p.y >= z.top + c.backPx) {
          z.paused = true; // backing away: stop at once
          z.low = p.y;
        }
      } else {
        z.low = Math.max(z.low, p.y);
        if (p.y <= z.low - c.backPx) {
          z.paused = false; // pushing up again: go on
          z.top = p.y;
        }
      }
    } else {
      if (s.zone) {
        s.zone = null;
        s.cap = s.rows;
      }
      if (s.cap !== null && exact <= s.cap + 0.2) s.cap = null;
      if (s.cap === null && Math.abs(exact - s.rows) > hyst) s.rows = v.spanUpTo(s.lane, s.start, own);
    }
    if (s.rows !== before) this.stretched(s);
  }
  private startStretch(p: Finger): void {
    p.stretch = { lane: p.lane, start: p.tick!, rows: 0, travelled: false, grown: false, zone: null, cap: null, stepAt: 0, stepRows: 0 };
    this.updateStretch(p, p.stretch);
  }
  private stretched(s: Stretch): void {
    if (!s.grown && s.rows > 0) {
      s.grown = true;
      this.on.sound('grow');
      this.on.buzz(EDIT.vibrate.grow);
    } else this.on.sound('step');
  }
  /** A long note pushed into the top edge moves the chart by exactly one row, then waits. True while one is due. */
  private edgeStep(p: Finger): boolean {
    const s = p.stretch;
    const z = p.mode === 'pending' && s ? s.zone : null;
    const t = now();
    if (!s || !z || z.paused || !this.v.canSpan(s.lane, s.start, s.rows + 1)) return false;
    if (t - z.since < EDIT.edge.dwellMs || (s.stepAt && t - s.stepAt < EDIT.edge.stepMs)) return true;
    s.stepAt = t;
    s.rows++;
    s.stepRows = s.rows;
    this.v.stepRow();
    this.stretched(s);
    return true;
  }
  /** Called once per frame, before the view moves. */
  tick(): boolean {
    let busy = false;
    for (const p of this.fingers.values()) if (p.mode === 'select' ? this.selectStep(p) : this.edgeStep(p)) busy = true;
    if (this.pinch && this.pinch.ratio !== 1) {
      this.pinchMove();
      busy = true;
    }
    return busy;
  }

  // ---- SELECT ----
  /** Only one finger holds a cell: the last one that did something. */
  private dropHolds(but: Finger): void {
    for (const q of this.writers()) if (q !== but && q.armed) this.onlyScrolls(q);
  }
  private onlyScrolls(p: Finger): void {
    this.clear(p);
    if (p.armed) this.select.cancel();
    p.mode = 'idle';
    p.writer = p.armed = false;
  }
  /** Lifted without having drawn. A handle that was held and not moved stays where it is. */
  private pick(p: Finger): void {
    this.dropHolds(p);
    if (p.armed) this.select.end();
    else if (!p.grip || now() - p.w0 < EDIT.holdWaitMs) this.select.tap(p.lane, p.tick!);
  }
  /** After a hold, or from a handle: it draws until it lifts, and the others can only move the chart. */
  private startDraw(p: Finger): void {
    this.clear(p);
    for (const q of this.writers()) if (q !== p) this.onlyScrolls(q);
    p.mode = 'select';
    p.writer = false;
    this.select.begin(p.y0, p.grip);
    this.select.follow(p.x, p.y);
  }
  /** The corner stays under the finger while the chart moves, and near an edge the chart goes on by itself. True while it does. */
  private selectStep(p: Finger): boolean {
    const { select, v } = this;
    if (!select.dragging) return false;
    const speed = this.scroller || v.flinging ? 0 : select.edgeSpeed;
    const t = now();
    const dt = this.edgeAt ? Math.min(t - this.edgeAt, EDIT.select.edge.lateMs) / 1000 : 0;
    const to = clamp(v.view + (speed * dt) / v.pxPerMs, v.from, v.to);
    this.edgeAt = speed ? t : 0;
    if (speed) {
      v.view = v.line = to;
      this.edged = true;
    }
    select.follow(p.x, p.y);
    return speed > 0 ? to < v.to : speed < 0 && to > v.from;
  }
  private endSelect(): void {
    this.select.end();
    if (this.edged && !this.scroller && !this.v.flinging) this.v.settle();
    this.edged = false;
    this.edgeAt = 0;
  }
  /** A button of SELECT was pressed: what a thumb has lit or drawn so far is what is selected, and that thumb is done. One that scrolls goes on. */
  finish(): void {
    this.endSelect();
    for (const p of this.writers()) this.onlyScrolls(p);
    for (const p of this.fingers.values()) {
      p.writer = p.armed = false;
      if (p.mode === 'select') p.mode = 'dead';
    }
  }

  // ---- scrolling ----
  /** The chart starts to follow at once. Whether it is a scroll is decided a little later. */
  private startScroll(p: Finger, t: number, slop: number = SLOP): void {
    this.clear(p);
    const age = t - p.t0;
    this.miss = null;
    const blocked = this.scroller !== null || this.pinch !== null || this.writers().some(q => q !== p && q.stretch);
    p.mode = blocked ? 'held' : 'scroll';
    if (!blocked) {
      this.grab(p);
      const from = p.yRest ?? p.y0;
      const d = p.y - from; // everything beyond the slop counts, also when a busy phone delivers the swipe as one move
      if (Math.abs(d) > slop) p.ref.y = from + Math.sign(d) * slop;
    }
    if (p.maxR >= EDIT.confirmPx || age >= EDIT.confirmMs || !p.writer) this.confirm(p);
    else
      p.timers.confirmTimer = setTimeout(() => {
        this.confirm(p);
        this.on.redraw();
      }, EDIT.confirmMs - age);
  }
  private grab(p: Finger): void {
    const v = this.v;
    p.mode = 'scroll';
    this.scroller = p;
    p.view0 = v.view;
    p.line0 = v.line;
    p.ref = { y: p.y, time: v.view };
    v.held = true;
    v.flinging = false;
    v.step = null;
  }
  private letGo(p: Finger, speed: number): void {
    if (this.scroller !== p) return;
    this.scroller = null;
    this.v.release(speed);
  }
  /** A scroll that turned out to be none: the chart goes back to where it was. */
  private takeBack(p: Finger): void {
    if (this.scroller !== p) return;
    this.scroller = null;
    const v = this.v;
    v.held = false;
    v.line = p.line0;
    v.tau = EDIT.inertia.settleTau;
    v.flinging = false;
  }
  /** Is this scrolling finger really moving, or only lying on the glass? */
  private isMoving(p: Finger): boolean {
    const from = now() - EDIT.restMs;
    let y0 = p.y0;
    for (const s of p.samples) if (s.t <= from) y0 = s.y;
    return p.samples.some(s => s.t > from && Math.abs(s.y - y0) >= EDIT.restPx);
  }
  private rest(p: Finger): void {
    this.clear(p);
    this.letGo(p, 0);
    p.mode = 'rested';
    p.writer = false;
    p.yRest = p.y;
  }
  /** 16 px or 350 ms: it is a scroll. It writes nothing; what the other fingers were about to write mostly survives. */
  private confirm(p: Finger): void {
    if (!this.here(p) || p.confirmed || (p.mode !== 'scroll' && p.mode !== 'held')) return;
    this.clear(p, 'confirmTimer');
    const others = [...this.fingers.values()].filter(q => q !== p && q.writer);
    if (this.pinch || others.some(q => q.mode === 'pending' && q.stretch) || (this.scroller && this.scroller !== p)) {
      this.takeBack(p); // a growing long note, or the other scroll, wins
      p.mode = 'dead';
      return;
    }
    if (p.mode === 'held') this.grab(p);
    p.confirmed = true;
    if (p.maxR < EDIT.confirmPx && others.length && !this.isMoving(p)) {
      this.rest(p); // a gripping thumb that slipped a little
      return;
    }
    this.counts.scrolls++;
    const t = now();
    for (const q of others) {
      if (q.mode !== 'pending' && q.mode !== 'held') continue;
      const age = t - q.w0;
      if (q.mode === 'pending' && age < EDIT.keepMs && q.maxR < EDIT.keepPx) {
        this.clear(q);
        q.kept = true;
        q.timers.keepTimer = setTimeout(() => {
          if (!this.here(q) || q.mode !== 'pending') return;
          this.callOff(q, false);
          this.on.redraw();
        }, EDIT.keepMaxMs - age);
      } else this.callOff(q, false);
    }
  }
  private scrollMove(p: Finger): void {
    const v = this.v;
    v.view = clamp(p.ref.time + (p.y - p.ref.y) / v.pxPerMs, v.from, v.to);
    v.line = v.snap(v.view).exact;
    const t = now();
    p.samples.push({ t, y: p.y });
    while (p.samples.length > 2 && t - p.samples[0]!.t > EDIT.inertia.sampleMs) p.samples.shift();
  }
  private speed(p: Finger): number {
    const I = EDIT.inertia;
    const a = p.samples[0];
    const b = p.samples.at(-1);
    if (!a || !b || a === b || now() - b.t > I.stillMs) return 0; // the finger rested before lifting
    const dt = (b.t - a.t) / 1000;
    return dt < 0.005 ? 0 : clamp((b.y - a.y) / dt, -I.maxSpeed, I.maxSpeed);
  }

  // ---- pinch ----
  private newPair(): void {
    this.pair = null;
    if (this.fingers.size !== 2 || this.pinch) return;
    const [a, b] = [...this.fingers.values()] as [Finger, Finger];
    const at = new Map(
      [a, b].map(p => {
        const live = p.mode === 'pending' || p.mode === 'idle' || ((p.mode === 'scroll' || p.mode === 'held') && !p.confirmed);
        return [p, { x: p.x, y: p.y, live, drags: p.stretch !== null }] as const;
      }),
    );
    const sure = this.select.on && (a.armed || b.armed); // the cell is lit already: that one selects
    const together = !sure && Math.abs(a.t0 - b.t0) <= EDIT.pinchTogetherMs && [...at.values()].every(s => s.live && !s.drags);
    this.pair = { a, b, d0: Math.hypot(a.x - b.x, a.y - b.y), at, together, joined: a.confirmed || b.confirmed, time: this.v.timeAtY((a.y + b.y) / 2) };
  }
  /**
   * Two fingers down whose distance changed by more than 20 px. Both must have moved, or have landed together: a thumb
   * that only grips the phone while the other one scrolls is no pinch. Never while a long note or a rectangle is being
   * dragged; a long note that has not begun to grow gives way.
   */
  private maybePinch(): boolean {
    const q = this.pair;
    if (!q || this.select.dragging || [q.a, q.b].some(p => p.stretch && (p.stretch.grown || q.at.get(p)!.drags))) return false;
    const v = this.v;
    const d = Math.hypot(q.a.x - q.b.x, q.a.y - q.b.y);
    const mid = (q.a.y + q.b.y) / 2;
    if (Math.abs(d - q.d0) <= EDIT.pinchPx) return false;
    if (!q.together && [q.a, q.b].some(p => Math.hypot(p.x - q.at.get(p)!.x, p.y - q.at.get(p)!.y) < SLOP)) {
      q.d0 = d - Math.sign(d - q.d0) * EDIT.pinchPx; // what one finger did alone is no part of a later pinch
      q.time = v.timeAtY(mid);
      return false;
    }
    for (const p of [q.a, q.b]) {
      this.clear(p);
      p.mode = 'pinch';
      p.writer = p.armed = false;
      p.stretch = null;
    }
    this.select.cancel();
    this.scroller = null;
    this.miss = null;
    this.pair = null;
    v.held = true;
    v.flinging = false;
    v.step = null;
    // Counted from where the fingers landed, so that bringing them back brings the zoom back. The chart may have
    // followed one finger a little: the beat that was under them stays the one that is meant.
    // Not so when the second one joined a scroll: that may be one thumb taking over from the other.
    if (q.joined) [q.d0, q.time] = [d, v.timeAtY(mid)];
    const target = clamp((v.ppb * d) / q.d0, v.zoomMin, v.zoomMax);
    this.pinch = { a: q.a, b: q.b, d: q.d0, ppb: v.ppb, time: q.time, t0: now(), ratio: v.ppb / target, shift: v.timeAtY(mid) - q.time };
    this.counts.pinches++;
    return true;
  }
  /** The beat under the middle of the two fingers stays under it. */
  private pinchMove(): void {
    const z = this.pinch!;
    const v = this.v;
    const d = Math.max(1, Math.hypot(z.a.x - z.b.x, z.a.y - z.b.y));
    const want = (z.ppb * d) / z.d;
    const ppb = clamp(want, v.zoomMin, v.zoomMax);
    if (ppb !== want) [z.d, z.ppb] = [d, ppb]; // at the limit: turning back works at once
    const left = 1 - clamp((now() - z.t0) / EDIT.pinchEaseMs, 0, 1);
    if (left === 0) [z.ratio, z.shift] = [1, 0];
    v.ppb = clamp(ppb * z.ratio ** left, v.zoomMin, v.zoomMax);
    v.view = z.time + z.shift * left - (v.lineY - (z.a.y + z.b.y) / 2) / v.pxPerMs;
    v.line = v.view;
  }
  private endPinch(lifted: Finger): void {
    const z = this.pinch!;
    z.t0 = -Infinity;
    this.pinchMove();
    this.pinch = null;
    const other = z.a === lifted ? z.b : z.a;
    this.v.held = false;
    this.v.settle();
    // the finger left on the glass may scroll, never write; lifting it is no tap either
    Object.assign(other, { mode: 'idle', x0: other.x, y0: other.y, maxDx: 0, maxDy: 0, maxR: SLOP, t0: now(), w0: now(), samples: [], yRest: null, confirmed: false });
    this.on.zoomed();
  }

  // ---- events ----
  down(e: TouchInfo): void {
    const v = this.v;
    const { x, y } = e;
    const p: Finger = {
      id: e.id, x0: x, y0: y, x, y, t0: e.t, w0: now(), maxDx: 0, maxDy: 0, maxR: 0, samples: [], lane: v.laneAt(x),
      mode: 'idle', writer: false, confirmed: false, slide: false, tick: null, hit: null, grip: null, stretch: null, armed: false, kept: false,
      yArm: 0, xWait: x, waitFrom: 0, dropAt: Infinity, yRest: null, view0: v.view, line0: v.line, ref: { y, time: v.view }, timers: {},
    };
    this.fingers.set(p.id, p);
    this.counts.touches++;
    this.on.redraw();
    if (this.pinch) return;
    let busy = this.scroller;
    if (busy?.confirmed && !this.isMoving(busy)) {
      this.rest(busy);
      busy = null;
    }
    const stopped = !busy && v.stopFling();
    // A first finger that has only smeared a few px has not scrolled yet: aim is taken where the chart stood before.
    const view = busy && !busy.confirmed ? busy.view0 : v.view;
    const time = v.timeAtY(y - EDIT.touchFixPx, view);
    const drawn = this.select.dragging;
    if (!drawn && !stopped) p.grip = this.select.gripAt(x, y);
    if (drawn || stopped || (v.outside(time) && !p.grip) || busy?.confirmed) {
      if (this.writable && !drawn) this.miss = { x, y, t: now() };
    } else if (this.writable) {
      p.writer = true;
      p.mode = 'pending';
      p.tick = v.snap(time);
      if (!this.select.on) p.hit = v.hit(p.lane, time, p.tick);
      if (!p.hit && !p.grip) this.startWait(p);
      if (!p.grip) this.startRest(p);
      this.on.sound('touch');
    }
    this.newPair();
  }

  move(e: TouchInfo): void {
    const p = this.fingers.get(e.id);
    if (!p) return;
    p.x = e.x;
    p.y = e.y;
    const dx = Math.abs(p.x - p.x0);
    const dy = Math.abs(p.y - p.y0);
    p.maxDx = Math.max(p.maxDx, dx);
    p.maxDy = Math.max(p.maxDy, dy);
    p.maxR = Math.max(p.maxR, Math.hypot(dx, dy));
    if (this.pinch || this.maybePinch()) {
      if (p.mode === 'pinch') this.pinchMove();
      this.on.redraw();
      return;
    }
    if (p.mode === 'pending' || p.mode === 'idle') this.movePending(p, dx, dy, e.t);
    else if (p.mode === 'rested') {
      if (Math.abs(p.y - (p.yRest ?? p.y0)) > SLOP) {
        p.confirmed = false;
        this.startScroll(p, e.t);
      }
    } else if ((p.mode === 'scroll' || p.mode === 'held') && !p.confirmed && p.maxR >= EDIT.confirmPx) this.confirm(p);
    else if (p.mode === 'select') this.select.follow(p.x, p.y);
    if (p.mode === 'scroll') this.scrollMove(p);
    this.on.redraw();
  }

  private movePending(p: Finger, dx: number, dy: number, t: number): void {
    const v = this.v;
    if (!p.writer) {
      // may only scroll; a clear swipe takes the chart over from the other thumb
      const over = this.scroller?.confirmed ? this.scroller : null;
      const slop = over ? EDIT.confirmPx : SLOP;
      if (p.maxDy > slop) {
        if (over) this.rest(over);
        this.startScroll(p, t, slop);
      }
      return;
    }
    if (p.stretch) {
      this.updateStretch(p, p.stretch); // a long note being dragged: lane-locked
      return;
    }
    if (this.select.on && (p.armed || (p.grip && !this.pair?.together))) {
      if ((p.armed ? Math.hypot(p.x - p.xWait, p.y - p.yArm) : p.maxR) > SLOP) this.startDraw(p);
      return;
    }
    if (p.armed) {
      if (this.pair?.together) {
        // One of the two alone may be half of a slow pinch. Both upwards, side by side: two long notes.
        const two = [this.pair.a, this.pair.b];
        if (two.every(q => q.armed && !q.stretch && q.yArm - q.y > SLOP)) for (const q of two) this.startStretch(q);
        return;
      }
      // Up = a long note. Down = never mind, only before a long note has begun to grow.
      if (p.y - p.yArm > SLOP) this.callOff(p, true);
      else if (p.yArm - p.y > SLOP) this.startStretch(p);
      else if (dx > EDIT.slideLanes * v.laneW) this.callOff(p, true);
      return;
    }
    if (!p.slide) {
      if (p.maxDy > SLOP) {
        this.startScroll(p, t);
        return;
      }
      if (dx > SLOP && (dx >= 2 * dy || v.laneAt(p.x) !== v.laneAt(p.x0))) p.slide = true; // clearly flatter than tall
    } else if (dy > SLOP && (dy > dx || dy > EDIT.slideDyPx)) {
      this.startScroll(p, t); // it turned vertical after all
      return;
    }
    if (p.maxR > EDIT.slideLanes * v.laneW) {
      this.clear(p); // a swipe, not a tap
      p.writer = false;
      p.mode = 'idle';
      return;
    }
    if (!p.hit && dx > SLOP && Math.abs(p.x - p.xWait) >= EDIT.settlePx) this.startWait(p);
    // The lane stays the one touched, unless the finger really goes and stands in another.
    if (p.maxR < EDIT.confirmPx && t - p.t0 <= EDIT.confirmMs) return;
    const l = v.laneAt(p.x);
    const into = Math.min(
      l === 0 && p.x < 0 ? Infinity : p.x - l * v.laneW,
      l === v.lanes - 1 && p.x > v.W ? Infinity : (l + 1) * v.laneW - p.x,
    );
    if (l !== p.lane && dx > EDIT.laneMovePx && into >= EDIT.laneInsidePx) p.lane = l;
  }

  up(id: number, t: number, cancelled = false): void {
    const p = this.fingers.get(id);
    if (!p) return;
    this.clear(p);
    if (this.pinch && p.mode === 'pinch') {
      this.fingers.delete(id);
      this.endPinch(p);
      this.newPair();
      this.on.redraw();
      return;
    }
    // two fingers that moved a little and never got clear about it: neither writes
    const unclear = this.pair?.together ? [this.pair.a, this.pair.b].filter(q => q.armed && !q.stretch && q.mode === 'pending') : [];
    if (unclear.some(q => Math.hypot(q.x - q.xWait, q.y - q.yArm) > SLOP)) for (const q of unclear) this.callOff(q, !cancelled);
    const smeared =
      !cancelled && p.writer && !p.confirmed && (p.mode === 'scroll' || p.mode === 'held') && t - p.t0 <= EDIT.confirmMs && p.maxR < EDIT.confirmPx;
    if (smeared) {
      this.takeBack(p); // up again so soon: it was a tap, and the chart never really moved
      p.mode = 'pending';
      this.counts.smears++;
    }
    this.fingers.delete(id);
    if (p.mode === 'select') this.endSelect();
    else if (p.armed && cancelled) this.callOff(p, false);
    else if (p.mode === 'scroll') this.letGo(p, cancelled || p.maxDy < EDIT.flingMinPx ? 0 : this.speed(p));
    else if (p.mode === 'pending' && p.writer && !cancelled) {
      this.settleEdge(p);
      if (p.kept) this.counts.keptTaps++;
      this.commit(p);
    } else if (!this.writable && p.mode === 'idle' && !cancelled && p.maxR < SLOP && t - p.t0 <= EDIT.confirmMs) {
      this.counts.refused++;
      this.on.refused();
    }
    this.newPair();
    this.on.redraw();
  }
  /** Lifting right after an edge step: that step came too late to be seen, so it is taken back. */
  private settleEdge(p: Finger): void {
    const s = p.stretch;
    if (!s?.stepAt || now() - s.stepAt >= EDIT.edge.undoMs || s.rows !== s.stepRows) return;
    s.rows--;
    this.v.stepBack();
  }
  /** Is a long note or a selection being dragged? Then nothing else may move the chart. */
  get dragging(): boolean {
    return this.select.dragging || [...this.fingers.values()].some(p => p.stretch !== null && p.mode === 'pending');
  }
  /** Drops every finger without writing (another screen, window blur). What one has drawn so far is selected, a cell that is only held is not. */
  cancelAll(): void {
    for (const p of this.fingers.values()) this.clear(p);
    if (this.fingers.size || this.v.held) {
      this.v.held = false;
      this.v.settle();
    }
    this.fingers.clear();
    this.select.cancel();
    this.edged = false;
    this.edgeAt = 0;
    this.scroller = null;
    this.pair = null;
    this.pinch = null;
    this.on.redraw();
  }
}
