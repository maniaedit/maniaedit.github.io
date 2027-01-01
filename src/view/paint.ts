/** Canvas 2D in CSS px, with every edge on a whole device pixel so it stays crisp at any density. */
import { FONT, PAINT } from '../data/config';

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface Look {
  fill?: string;
  stroke?: string;
  lw?: number;
  dash?: readonly number[];
  body?: string;
}

/** Something ready-made, in device px. */
export function picture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, w);
  cv.height = Math.max(1, h);
  draw(cv.getContext('2d')!);
  return cv;
}

export class Paint {
  /** where the picture is drawn now */
  ctx: Context;
  private readonly top: CanvasRenderingContext2D;
  private under: OffscreenCanvasRenderingContext2D | null = null;
  private given = false;
  /** pictures in a row that were drawn on the one below */
  private run = 0;
  dpr = 1;
  W = 0;
  H = 0;
  /** ready-made note heads by colour, then by size */
  private readonly heads = new Map<string, Map<number, HTMLCanvasElement>>();
  /** how often the phone took everything ready-made away: what keeps some makes it anew when this changes */
  lost = 0;

  /**
   * `below` lies in the same place under `canvas`. It is given away: a picture on it goes to the screen by itself,
   * without the page's next frame (Frames). Both are as large, and one look cannot tell which of them is seen.
   */
  constructor(readonly canvas: HTMLCanvasElement, private readonly below: HTMLCanvasElement | null = null) {
    this.ctx = this.top = canvas.getContext('2d', { alpha: false })!;
    canvas.addEventListener('contextrestored', () => {
      this.lost++;
      this.heads.clear();
    });
  }

  /** Before a picture. `free`: it shall not wait for the page. */
  begin(free: boolean): void {
    if (free && this.openBelow()) {
      this.run++;
      this.ctx = this.under!;
      return;
    }
    if (this.run > PAINT.handOver) this.canvas.style.opacity = '';
    this.run = 0;
    this.ctx = this.top;
  }
  /** After it. The first ones are on both: the upper canvas goes when those below it have surely arrived. */
  end(): void {
    if (!this.run || this.run > PAINT.handOver + 1) return;
    if (this.run > PAINT.handOver) this.canvas.style.opacity = '0'; // not hidden: it still feels the fingers
    else {
      this.top.setTransform(1, 0, 0, 1, 0, 0);
      this.top.drawImage(this.under!.canvas, 0, 0);
    }
  }
  private openBelow(): boolean {
    if (!this.given && this.below) {
      this.given = true; // that goes once only
      const { width, height } = this.canvas;
      const cv = this.below.transferControlToOffscreen();
      Object.assign(cv, { width, height });
      this.under = cv.getContext('2d', { alpha: false });
    }
    return this.under !== null && !this.under.isContextLost?.(); // older browsers cannot tell
  }

  /** Fits the canvas to its place on the page. True when the size changed. */
  fit(width: number, height: number): boolean {
    const dpr = window.devicePixelRatio || 1;
    const bw = Math.max(1, Math.round(width * dpr));
    const bh = Math.max(1, Math.round(height * dpr));
    const changed = this.canvas.width !== bw || this.canvas.height !== bh || this.dpr !== dpr;
    if (this.canvas.width !== bw) this.canvas.width = bw;
    if (this.canvas.height !== bh) this.canvas.height = bh;
    if (changed && this.under) Object.assign(this.under.canvas, { width: bw, height: bh });
    for (const { style } of [this.canvas, this.below ?? this.canvas]) {
      style.width = `${bw / dpr}px`;
      style.height = `${bh / dpr}px`;
    }
    if (this.dpr !== dpr) this.heads.clear();
    this.dpr = dpr;
    this.W = width;
    this.H = height;
    return changed;
  }
  px(v: number): number {
    return Math.round(v * this.dpr);
  }
  rect(x: number, y: number, w: number, h: number, color: string): void {
    const x0 = this.px(x);
    const y0 = this.px(y);
    this.ctx.fillStyle = color;
    this.ctx.fillRect(x0, y0, this.px(x + w) - x0, this.px(y + h) - y0);
  }
  hLine(y: number, thick: number, color: string, x = 0, w = this.W): void {
    const t = Math.max(1, Math.round(thick * this.dpr));
    this.ctx.fillStyle = color;
    this.ctx.fillRect(this.px(x), Math.round(y * this.dpr - t / 2), this.px(x + w) - this.px(x), t);
  }
  vLine(x: number, color: string, thick = 0.5): void {
    const t = Math.max(1, Math.round(this.dpr * thick));
    this.ctx.fillStyle = color;
    this.ctx.fillRect(Math.min(this.canvas.width - t, Math.max(0, this.px(x) - (t >> 1))), 0, t, this.canvas.height);
  }
  /** Rounded box; the stroke is drawn fully inside it. */
  box(x: number, y: number, w: number, h: number, radius: number, st: Look): void {
    const { ctx, dpr } = this;
    const x0 = this.px(x);
    const y0 = this.px(y);
    const x1 = Math.max(x0 + 1, this.px(x + w));
    const y1 = Math.max(y0 + 1, this.px(y + h));
    const r = Math.min(radius * dpr, (x1 - x0) / 2, (y1 - y0) / 2);
    if (st.fill) {
      ctx.beginPath();
      ctx.roundRect(x0, y0, x1 - x0, y1 - y0, r);
      ctx.fillStyle = st.fill;
      ctx.fill();
    }
    if (!st.stroke) return;
    const lw = Math.max(1, Math.round((st.lw ?? 1) * dpr));
    if (x1 - x0 <= lw || y1 - y0 <= lw) return;
    ctx.beginPath();
    ctx.roundRect(x0 + lw / 2, y0 + lw / 2, x1 - x0 - lw, y1 - y0 - lw, Math.max(0, r - lw / 2));
    ctx.lineWidth = lw;
    ctx.strokeStyle = st.stroke;
    ctx.setLineDash(st.dash ? st.dash.map(v => v * dpr) : []);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  /** What `box` with a fill alone draws, but the corners are rounded once and not in every frame: notes are many. */
  head(x: number, y: number, w: number, h: number, radius: number, fill: string): void {
    const x0 = this.px(x);
    const y0 = this.px(y);
    const pw = Math.max(1, this.px(x + w) - x0);
    const ph = Math.max(1, this.px(y + h) - y0);
    let sizes = this.heads.get(fill);
    if (!sizes || sizes.size >= PAINT.headsKept) this.heads.set(fill, (sizes = new Map()));
    const key = pw * 65_536 + ph;
    let made = sizes.get(key);
    if (!made) {
      made = picture(pw, ph, g => {
        g.beginPath();
        g.roundRect(0, 0, pw, ph, Math.min(radius * this.dpr, pw / 2, ph / 2));
        g.fillStyle = fill;
        g.fill();
      });
      sizes.set(key, made);
    }
    this.ctx.drawImage(made, x0, y0);
  }
  label(text: string, x: number, y: number, size: number, color: string, weight = 700, align: CanvasTextAlign = 'center', edge = ''): void {
    const { ctx } = this;
    ctx.font = `${weight} ${Math.round(size * this.dpr)}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    if (edge) {
      // readable on top of a note
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4 * this.dpr;
      ctx.strokeStyle = edge;
      ctx.strokeText(text, this.px(x), this.px(y));
    }
    ctx.fillStyle = color;
    ctx.fillText(text, this.px(x), this.px(y));
  }
  /** A small rounded badge, kept inside the canvas. Returns where it ended up. */
  pill(text: string, cx: number, cy: number, fill: string, color: string): { cx: number; cy: number } {
    const h = 20;
    this.ctx.font = `700 ${Math.round(13 * this.dpr)}px ${FONT}`;
    const w = Math.max(34, 16 + this.ctx.measureText(text).width / this.dpr);
    const x = Math.min(this.W - w / 2 - 2, Math.max(w / 2 + 2, cx));
    const y = Math.max(h / 2 + 4, cy);
    this.box(x - w / 2, y - h / 2, w, h, 10, { fill });
    this.label(text, x, y + 0.5, 13, color);
    return { cx: x, cy: y };
  }
  ring(cx: number, cy: number, radius: number, from: number, to: number, color: string, width: number): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(this.px(cx), this.px(cy), radius * this.dpr, from, to);
    ctx.lineWidth = Math.max(1, Math.round(width * this.dpr));
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  faded(alpha: number, draw: () => void): void {
    this.ctx.globalAlpha = alpha;
    draw();
    this.ctx.globalAlpha = 1;
  }
}
