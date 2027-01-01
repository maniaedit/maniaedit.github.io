/** What lights up on the line while a chart plays: the flash of a hit, the glow of a held note, the light in the lane. */
import { RATE } from '../core/numbers';
import type { NoteIndex } from '../core/time';
import { COLOR, PLAY } from '../data/config';
import type { Paint } from './paint';

/** Outer, inner and middle lanes: for 7 lanes white blue white gold white blue white. */
export function laneColor(lane: number, lanes: number): string {
  const [outer, inner, middle] = COLOR.lanes;
  if (lanes % 2 && lane === (lanes - 1) / 2) return middle;
  return Math.min(lane, lanes - 1 - lane) % 2 ? inner : outer;
}

export function picture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, w);
  cv.height = Math.max(1, h);
  draw(cv.getContext('2d')!);
  return cv;
}

export interface Lit {
  /** the last head and the last end of each lane that were heard */
  head: Float64Array;
  tail: Float64Array;
  holding: Uint8Array;
}

/** What was hit in the last `ms` of the song. Nothing before `since` counts: playing began there, so it was never heard. */
export function litAt(notes: NoteIndex, lanes: number, now: number, since: number, ms: number): Lit {
  const head = new Float64Array(lanes).fill(-Infinity);
  const tail = new Float64Array(lanes).fill(-Infinity);
  const holding = new Uint8Array(lanes);
  for (const n of notes.visible(now - ms, now)) {
    if (n.time >= since) head[n.col] = Math.max(head[n.col]!, n.time);
    if (n.end === null) continue;
    if (n.end > now) holding[n.col] = 1;
    else if (n.end >= since) tail[n.col] = Math.max(tail[n.col]!, n.end);
  }
  return { head, tail, holding };
}

export class HitLight {
  private key = '';
  private beam: HTMLCanvasElement[] = [];
  private glow: HTMLCanvasElement[] = [];
  private lit: Lit | null = null;
  private now = 0;
  private lineY = 0;
  /** song ms in a real ms: everything lasts as long at any rate */
  private pace = 1;

  constructor(private readonly p: Paint) {}

  /** Call before drawing. `still`: the picture waits for the sound, or is being moved by hand: nothing is lit. `rate` in hundredths. */
  look(notes: NoteIndex, lanes: number, lineY: number, now: number, since: number, still: boolean, rate: number): void {
    this.build(lanes, lineY);
    this.now = now;
    this.lineY = lineY;
    this.pace = rate / RATE.one;
    this.lit = still ? null : litAt(notes, lanes, now, since, Math.max(PLAY.hitMs, PLAY.laneMs) * this.pace);
  }

  get moving(): boolean {
    return this.lit !== null;
  }

  private build(lanes: number, lineY: number): void {
    const { p } = this;
    const key = `${p.canvas.width}x${p.canvas.height} ${lanes} ${lineY}`;
    if (this.key === key) return;
    this.key = key;
    const colors = Array.from({ length: lanes }, (_, l) => laneColor(l, lanes));
    const w = p.px(p.W / lanes);
    const beamH = p.px(lineY * PLAY.beam);
    const glowH = p.px(72);
    this.beam = colors.map(c =>
      picture(w, beamH, g => {
        const fade = g.createLinearGradient(0, beamH, 0, 0);
        fade.addColorStop(0, `${c}66`);
        fade.addColorStop(1, `${c}00`);
        g.fillStyle = fade;
        g.fillRect(0, 0, w, beamH);
      }),
    );
    this.glow = colors.map(c =>
      picture(w, glowH, g => {
        g.translate(w / 2, glowH / 2);
        g.scale(w / glowH, 1);
        const fade = g.createRadialGradient(0, 0, 0, 0, 0, glowH / 2);
        fade.addColorStop(0, '#ffffff');
        fade.addColorStop(0.25, `${c}dd`);
        fade.addColorStop(1, `${c}00`);
        g.fillStyle = fade;
        g.fillRect(-glowH / 2, -glowH / 2, glowH, glowH);
      }),
    );
  }

  /** Under the notes. */
  beams(): void {
    const { p, lit, now, pace } = this;
    if (!lit) return;
    const { ctx } = p;
    const laneW = p.W / this.beam.length;
    this.beam.forEach((b, l) => {
      const light = lit.holding[l] ? 1 : 1 - (now - Math.max(lit.head[l]!, lit.tail[l]!)) / (PLAY.laneMs * pace);
      if (light <= 0) return;
      ctx.globalAlpha = light;
      ctx.drawImage(b, p.px(l * laneW), p.px(this.lineY) - b.height);
    });
    ctx.globalAlpha = 1;
  }

  /** Over the notes. */
  flashes(): void {
    const { p, lit, now, pace } = this;
    if (!lit) return;
    const { ctx } = p;
    const laneW = p.W / this.glow.length;
    const mid = p.px(this.lineY);
    this.glow.forEach((g, l) => {
      const hit = 1 - (now - lit.head[l]!) / (PLAY.hitMs * pace);
      const out = (1 - (now - lit.tail[l]!) / (PLAY.releaseMs * pace)) * 0.6;
      // a held note keeps glowing, with a slow beat so it does not look frozen
      const hold = lit.holding[l] ? 0.55 + 0.15 * Math.sin(now / (45 * pace)) : 0;
      const a = Math.min(1, Math.max(hit, out, hold));
      if (a <= 0) return;
      const h = Math.round(g.height * (0.75 + 0.45 * (1 - Math.max(0, hit))));
      ctx.globalAlpha = a;
      ctx.drawImage(g, p.px(l * laneW), mid - (h >> 1), g.width, h);
      if (hit <= 0) return;
      const wide = Math.round(p.px(laneW) * (0.7 + 0.3 * (1 - hit)));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(p.px((l + 0.5) * laneW) - (wide >> 1), mid - p.px(1.5), wide, p.px(3));
    });
    ctx.globalAlpha = 1;
  }
}
