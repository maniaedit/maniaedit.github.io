/** Draws the editor's chart. Nothing here changes anything. */
import { tickColor, type Tick } from '../core/time';
import { COLOR, EDIT } from '../data/config';
import { TEXT } from '../data/text.ko';
import type { Gestures } from './gestures';
import type { EditView } from './edit-view';
import { type HitLight, laneColor } from './hit-light';
import type { Look, Paint } from './paint';

/** A BPM or SV change, as text at its time. */
export interface Mark {
  time: number;
  text: string;
  bpm: boolean;
}

const STYLE = {
  fixed: { stroke: 'rgba(255,255,255,0.45)', lw: 1.5, dash: [3, 3], body: 'rgba(255,255,255,0.10)' },
  add: { fill: 'rgba(245,197,66,0.40)', stroke: '#f5c542', lw: 1.5, dash: [4, 3], body: 'rgba(245,197,66,0.22)' },
  long: { fill: '#5fe0ff', stroke: '#ffffff', lw: 1.5, body: 'rgba(95,224,255,0.38)' },
  del: { fill: 'rgba(255,70,70,0.30)', stroke: '#ff5252', lw: 2, dash: [3, 3], body: 'rgba(255,70,70,0.18)' },
} satisfies Record<string, Look>;

/** What is there has the colour of its lane, as in PLAY with SV. */
const looks = (fills: readonly string[], alpha: string): ReadonlyMap<string, Look> =>
  new Map(COLOR.lanes.map((lane, i) => [lane, { fill: fills[i]!, body: fills[i]! + alpha }]));
const NOTE = looks(COLOR.lanes, '6b');
const VIEW = looks(COLOR.lanesView, '5c');

const beatsText = (beats: number): string => String(Math.round(beats * 100) / 100);

export class EditDrawer {
  constructor(
    private readonly p: Paint,
    private readonly v: EditView,
    private readonly g: Gestures,
    private readonly marks: readonly Mark[],
    private readonly measureAt: (time: number) => number,
  ) {}

  private bar(col: number, time: number, end: number | null, h: number, st: Look): void {
    const { p, v } = this;
    const x = col * v.laneW + EDIT.notePadX;
    const w = v.laneW - 2 * EDIT.notePadX;
    const y = v.yOf(time);
    if (end !== null) {
      const top = v.yOf(end);
      const inset = Math.min(7, w / 5);
      if (st.stroke) p.box(x + inset, top, w - 2 * inset, y - top, 0, { ...st, fill: st.body });
      else p.rect(x + inset, top, w - 2 * inset, y - top, st.body!);
      this.head(x, top - h / 2, w, h, st);
    }
    this.head(x, y - h / 2, w, h, st);
  }
  private head(x: number, y: number, w: number, h: number, st: Look): void {
    if (st.stroke) this.p.box(x, y, w, h, 3, st);
    else this.p.head(x, y, w, h, 3, st.fill!);
  }

  private line(t: Tick): [string, number] {
    if (t.measure) return [COLOR.measure, 2];
    if (t.role === 1) return [COLOR.beat, 1];
    return [tickColor(t.role) + COLOR.lineAlpha, 1];
  }

  /** Returns true while something in it is animating by itself. With a `light` it is PLAY: the same picture, lit on the line. */
  draw(light?: HitLight): boolean {
    const { p, v, g } = this;
    const { ctx } = p;
    const now = performance.now();
    const { W, H } = p;
    const writers = g.writers().map(f => {
      const plan = g.plan(f);
      return { f, plan, long: plan.type === 'add' && plan.rows > 0, a: g.ghostAlpha(f, now), row: v.grid.rowOf(plan.tick) };
    });
    let moving = writers.some(w => w.a < 1);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    p.rect(0, 0, W, H, COLOR.bg);

    const bottom = v.timeAtY(H);
    const ticks = v.ticks(Math.max(v.from, bottom) - v.beat, Math.min(v.to, v.timeAtY(0)) + v.beat);
    const beatPx = (t: Tick): number => v.grid.sections[t.section]!.beatLength * v.pxPerMs;
    for (const t of ticks) {
      if (!(t.n & 1) || beatPx(t) / t.div < EDIT.minBandPx) continue;
      const row = v.grid.rowOf(t);
      p.rect(0, v.yOf(row.to), W, (row.to - row.from) * v.pxPerMs, COLOR.rowBand);
    }
    for (let l = 1; l < v.lanes; l += 2) p.rect(l * v.laneW, 0, v.laneW, H, COLOR.laneOdd);
    for (const { plan, a } of writers) p.faded(a, () => p.rect(plan.lane * v.laneW, 0, v.laneW, H, COLOR.laneLit));
    for (let l = 1; l < v.lanes; l++) p.vLine(l * v.laneW, COLOR.laneEdge);
    const h = v.noteH();
    for (const t of ticks) {
      if (!t.measure && beatPx(t) / t.role < EDIT.minLinePx) continue; // beats of an absurd BPM
      const [color, thick] = this.line(t);
      const y = v.yOf(t.exact);
      p.hLine(y, thick, color);
      if (t.measure) p.label(String(this.measureAt(t.exact)), W - 4, y - h / 2 - 7, 10, COLOR.number, 400, 'right', COLOR.bg);
    }
    // the whole hit row of what is about to change
    for (const w of writers) {
      const top = v.yOf(w.row.to);
      p.faded(w.a, () => p.rect(0, top + 1, W, v.yOf(w.row.from) - top - 2, w.long ? COLOR.rowLong : COLOR.rowLit));
    }
    // what lies outside the song
    const pitch = v.pitch;
    const low = v.yOf(v.from) + pitch / 2;
    if (low < H) p.rect(0, low, W, H - low, COLOR.outside);
    const high = v.yOf(v.to) - pitch / 2;
    if (high > 0) p.rect(0, 0, W, high, COLOR.outside);

    light?.beams();
    if (light?.moving) p.hLine(v.lineY, 2, COLOR.judge); // rows pass by: the line has to stand out from them
    else p.hLine(v.lineY, 1, COLOR.anchorLine);
    p.rect(0, v.lineY - 3, 4, 6, COLOR.anchor);
    p.rect(W - 4, v.lineY - 3, 4, 6, COLOR.anchor);

    const slack = EDIT.noteH / v.pxPerMs;
    const dying = new Map(writers.map(w => [w.plan.type === 'del' ? w.plan.old : null, w.a]));
    const there = g.writable ? NOTE : VIEW;
    for (const n of v.chart.notes.visible(bottom - slack, v.timeAtY(0) + slack)) {
      const a = dying.get(n);
      const style = there.get(laneColor(n.col, v.lanes))!;
      if (a === undefined) this.bar(n.col, n.time, n.end, h, style);
      else {
        p.faded(a, () => this.bar(n.col, n.time, n.end, h, STYLE.del));
        if (a < 1) p.faded(1 - a, () => this.bar(n.col, n.time, n.end, h, style));
      }
    }
    for (const f of v.fixed) if (v.yOf(f.time) > -h && v.yOf(f.end ?? f.time) < H + h) this.bar(f.col, f.time, f.end, h, STYLE.fixed);
    for (const w of writers) {
      const { plan } = w;
      if (plan.type !== 'add') continue;
      p.faded(w.a, () => this.bar(plan.lane, plan.time, plan.end, h, w.long ? STYLE.long : STYLE.add));
    }
    this.drawMarks(h);
    light?.flashes();

    // the echo chip above each finger repeats what is hidden under it
    for (const { f, plan, long, a } of writers) {
      ctx.globalAlpha = a;
      let { x } = f;
      let y = f.y - EDIT.echoAbovePx;
      if (y < 14) {
        x += (f.x > W / 2 ? -1 : 1) * EDIT.chipSidePx; // no room above: beside the finger, toward the middle
        y = f.y - 10;
      }
      const c =
        plan.type === 'del' ? p.pill('×', x, y, COLOR.red, '#fff')
        : plan.type === 'none' ? p.pill('–', x, y, COLOR.grey, '#fff')
        : long ? p.pill(beatsText(this.beats(plan.start, plan.tick)), x, y, COLOR.long, COLOR.badgeText)
        : p.pill(String(plan.lane + 1), x, y, COLOR.badge, COLOR.badgeText);
      const held = now - f.waitFrom; // the wait, made visible; a normal tap is over before it starts
      if (f.armed || (g.canArm(f) && held >= EDIT.ringFromMs)) {
        const part = f.armed ? 1 : Math.min(1, Math.max(0, (held - EDIT.ringFromMs) / (EDIT.holdWaitMs - EDIT.ringFromMs)));
        p.ring(c.cx, c.cy, 21, 0, Math.PI * 2, 'rgba(255,255,255,0.16)', 3);
        p.ring(c.cx, c.cy, 21, -Math.PI / 2, -Math.PI / 2 + part * Math.PI * 2, long ? COLOR.long : COLOR.badge, 3);
        if (part < 1) moving = true;
      }
      ctx.globalAlpha = 1;
    }
    // a touch that was swallowed says so
    if (g.miss) {
      const left = EDIT.missMs - (now - g.miss.t);
      if (left <= 0) g.miss = null;
      else {
        const { x, y } = g.miss;
        p.faded(Math.min(1, left / EDIT.fadeMs), () => p.pill('–', x, y - EDIT.echoAbovePx, COLOR.grey, '#fff'));
        moving = true;
      }
    }
    if (this.refusedAt && now - this.refusedAt < EDIT.missMs * 2) {
      p.faded(Math.min(1, (EDIT.missMs * 2 - (now - this.refusedAt)) / EDIT.fadeMs), () => p.pill(TEXT.viewOnly, W / 2, H / 2, COLOR.red, '#fff'));
      moving = true;
    }
    return moving;
  }
  refusedAt = 0;

  private beats(a: Tick, b: Tick): number {
    let sum = 0;
    for (let i = a.section; i <= b.section; i++) {
      const s = this.v.grid.sections[i]!;
      sum += (Math.min(b.exact, s.end) - Math.max(a.exact, i === a.section ? -Infinity : s.time)) / s.beatLength;
    }
    return sum;
  }

  private drawMarks(noteH: number): void {
    const { p, v } = this;
    let last = Infinity;
    for (const m of this.marks) {
      const y = v.yOf(m.time);
      if (y > p.H + 20) continue;
      if (y < -20) break;
      const color = m.bpm ? COLOR.bpm : COLOR.sv;
      p.rect(0, y - 1, 7, 2, color);
      if (last - y < EDIT.minLabelPx) continue;
      last = y;
      p.label(m.text, 4, y - noteH / 2 - 7, 9.5, color, 700, 'left', COLOR.bg);
    }
  }
}
