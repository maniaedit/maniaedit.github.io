/** The strip for jumping through the song: note density, where the view is, BPM changes. Also used while playing. */
import type { NoteIndex } from '../core/time';
import { COLOR, STRIP } from '../data/config';
import { Paint } from './paint';

export interface StripSource {
  notes: NoteIndex;
  /** what cannot be edited, but is heard and played */
  fixed: readonly { time: number }[];
  from: number;
  to: number;
  reds: readonly number[];
  /** times now on screen */
  range(): { from: number; to: number };
  now(): number;
  /** where SELECT is at work */
  mark(): { from: number; to: number } | null;
}

export class Strip {
  private readonly p: Paint;
  private readonly base = document.createElement('canvas');
  private finger: number | null = null;
  private stale = true;
  private last = '';
  src: StripSource | null = null;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly on: { may(): boolean; start(): void; move(time: number): void; end(): void },
  ) {
    this.p = new Paint(canvas, null, true);
    canvas.addEventListener('pointerdown', e => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      if (this.finger !== null || !this.src || x < STRIP.edgePx || x > this.p.W - STRIP.edgePx) return;
      if (e.clientY - r.top > STRIP.height - STRIP.inertPx || !on.may()) return;
      this.finger = e.pointerId;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch { /* the finger is already gone */ }
      on.start();
      on.move(this.timeAt(x));
    });
    canvas.addEventListener('pointermove', e => {
      if (e.pointerId === this.finger) on.move(this.timeAt(e.clientX - canvas.getBoundingClientRect().left));
    });
    for (const type of ['pointerup', 'pointercancel'] as const)
      canvas.addEventListener(type, e => {
        if (e.pointerId === this.finger) this.release();
      });
  }

  get busy(): boolean {
    return this.finger !== null;
  }
  release(): void {
    if (this.finger === null) return;
    this.finger = null;
    this.on.end();
  }
  changed(): void {
    this.stale = true;
  }
  resize(width: number): void {
    if (this.p.fit(width, STRIP.height)) this.stale = true;
  }

  private get span(): number {
    return Math.max(1, this.src!.to - this.src!.from);
  }
  private timeAt(x: number): number {
    const share = (x - STRIP.edgePx) / (this.p.W - 2 * STRIP.edgePx);
    return this.src!.from + Math.min(1, Math.max(0, share)) * this.span;
  }
  xOf(time: number): number {
    return STRIP.edgePx + (Math.min(1, Math.max(0, (time - this.src!.from) / this.span)) * (this.p.W - 2 * STRIP.edgePx));
  }

  /** The bars twice, one above the other: as what is to come, and as what was played. */
  private paintBase(): void {
    const { p, base } = this;
    const src = this.src!;
    const { width, height } = p.canvas;
    const w = p.W - 2 * STRIP.edgePx;
    const n = Math.max(1, Math.floor(w / STRIP.bucketPx));
    const counts = new Float64Array(n);
    for (const note of [...src.notes.sorted, ...src.fixed]) {
      const i = Math.min(n - 1, Math.max(0, Math.floor(((note.time - src.from) / this.span) * n)));
      counts[i]! += 1;
    }
    const most = Math.max(1, ...counts);
    base.width = width;
    base.height = 2 * height;
    const top = STRIP.barTop;
    const full = STRIP.height - STRIP.barTop - STRIP.barBottom;
    const shown = p.ctx;
    p.ctx = base.getContext('2d')!;
    for (const [at, color] of [[0, COLOR.stripAhead], [height, COLOR.stripPassed]] as const) {
      p.ctx.setTransform(1, 0, 0, 1, 0, at);
      p.hLine(top + full + 0.5, 1, COLOR.stripFloor, STRIP.edgePx, w);
      for (let i = 0; i < n; i++) {
        if (!counts[i]) continue;
        const h = Math.max(1.5, (counts[i]! / most) * full);
        p.rect(STRIP.edgePx + (i * w) / n, top + full - h, w / n - 1, h, color);
      }
      for (const t of src.reds.slice(1)) if (t > src.from && t < src.to) p.rect(this.xOf(t) - 0.5, top - 2, 1.5, full + 4, COLOR.bpm);
    }
    p.ctx = shown;
    this.stale = false;
    this.last = '';
  }

  draw(): void {
    if (!this.src || !this.p.W) return;
    if (this.stale) this.paintBase();
    const { p } = this;
    const r = this.src.range();
    const x0 = this.xOf(r.from);
    const x1 = Math.max(x0 + 3, this.xOf(r.to));
    const x = this.xOf(this.src.now());
    const mark = this.src.mark();
    const m0 = mark && this.xOf(mark.from);
    const m1 = mark && Math.max(m0! + STRIP.markPx, this.xOf(mark.to));
    const key = [x0, x1, x, m0, m1].map(at => at && p.px(at)).join(' ');
    if (key === this.last) return;
    this.last = key;
    p.ctx.setTransform(1, 0, 0, 1, 0, 0);
    const { width, height } = p.canvas;
    const now = p.px(x);
    p.ctx.clearRect(0, 0, width, height);
    p.ctx.drawImage(this.base, 0, height, now, height, 0, 0, now, height);
    p.ctx.drawImage(this.base, now, 0, width - now, height, now, 0, width - now, height);
    p.rect(x0, STRIP.barTop - 3, x1 - x0, STRIP.height - STRIP.barTop - STRIP.barBottom + 6, COLOR.stripView);
    p.rect(x - 1, STRIP.barTop - 5, 2, STRIP.height - STRIP.barTop - STRIP.barBottom + 10, COLOR.stripLine);
    // on top: the line is longer and still shows, and would hide most of 3 px
    if (m0 && m1) p.rect(m0, STRIP.barTop, m1 - m0, STRIP.height - STRIP.barTop - STRIP.barBottom, COLOR.select);
  }
}
