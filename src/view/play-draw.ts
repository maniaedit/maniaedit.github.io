/**
 * Draws the play view: notes fall by SV, everything is a pure function of the time, so seeking needs no state.
 * Only plain rectangles and ready-made pictures are drawn per frame; no gradients, no text.
 */
import type { NoteIndex, ScrollModel, Tick } from '../core/time';
import { scrollTimeRange } from '../core/time';
import { COLOR, PLAY } from '../data/config';
import type { Paint } from './paint';

export interface PlayChart {
  lanes: number;
  notes: NoteIndex;
  scroll: ScrollModel;
  measures: readonly Tick[];
}

/** Outer, inner and middle lanes: for 7 lanes white blue white gold white blue white. */
export function laneColor(lane: number, lanes: number): string {
  const [outer, inner, middle] = COLOR.lanes;
  if (lanes % 2 && lane === (lanes - 1) / 2) return middle;
  return Math.min(lane, lanes - 1 - lane) % 2 ? inner : outer;
}

interface Sprites {
  key: string;
  note: HTMLCanvasElement[];
  beam: HTMLCanvasElement[];
  glow: HTMLCanvasElement[];
  receptor: HTMLCanvasElement;
}

const make = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): HTMLCanvasElement => {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, w);
  cv.height = Math.max(1, h);
  draw(cv.getContext('2d')!);
  return cv;
};

export class PlayDrawer {
  private sprites: Sprites | null = null;
  /** first measure line that may still be visible; found by search, times go both ways when seeking */
  constructor(private readonly p: Paint) {}

  /** The judgement line. The bottom edge of a note is on it when the note is due, as in lazer. */
  get hitY(): number {
    return this.p.H - PLAY.hitFromBottom;
  }

  private build(lanes: number): Sprites {
    const { p } = this;
    const key = `${p.canvas.width}x${p.canvas.height} ${lanes}`;
    if (this.sprites?.key === key) return this.sprites;
    const laneW = p.W / lanes;
    const w = p.px(laneW - 2 * PLAY.notePadX);
    const h = p.px(PLAY.noteH);
    const r = p.px(4);
    const colors = Array.from({ length: lanes }, (_, l) => laneColor(l, lanes));
    const beamH = p.px(this.hitY * PLAY.beam);
    const laneDev = p.px(laneW);
    const glowH = p.px(72);
    this.sprites = {
      key,
      note: colors.map(c =>
        make(w, h, g => {
          g.fillStyle = c;
          g.beginPath();
          g.roundRect(0, 0, w, h, r);
          g.fill();
          g.fillStyle = 'rgba(0,0,0,0.20)';
          g.fillRect(r, h - p.px(3), w - 2 * r, p.px(1));
        }),
      ),
      beam: colors.map(c =>
        make(laneDev, beamH, g => {
          const fade = g.createLinearGradient(0, beamH, 0, 0);
          fade.addColorStop(0, `${c}66`);
          fade.addColorStop(1, `${c}00`);
          g.fillStyle = fade;
          g.fillRect(0, 0, laneDev, beamH);
        }),
      ),
      glow: colors.map(c =>
        make(laneDev, glowH, g => {
          g.translate(laneDev / 2, glowH / 2);
          g.scale(laneDev / glowH, 1);
          const fade = g.createRadialGradient(0, 0, 0, 0, 0, glowH / 2);
          fade.addColorStop(0, '#ffffff');
          fade.addColorStop(0.25, `${c}dd`);
          fade.addColorStop(1, `${c}00`);
          g.fillStyle = fade;
          g.fillRect(-glowH / 2, -glowH / 2, glowH, glowH);
        }),
      ),
      receptor: make(w, p.px(PLAY.receptorH), g => {
        const lw = p.px(1.5);
        g.strokeStyle = COLOR.receptor;
        g.lineWidth = lw;
        g.beginPath();
        g.roundRect(lw / 2, lw / 2, w - lw, p.px(PLAY.receptorH) - lw, r);
        g.stroke();
      }),
    };
    return this.sprites;
  }

  /** Times now on screen at a scroll speed. */
  range(chart: PlayChart, now: number, speed: number): { from: number; to: number } {
    const R = scrollTimeRange(speed);
    return chart.scroll.visibleRange(now, R, (R * PLAY.hitFromBottom) / this.hitY);
  }

  draw(chart: PlayChart, now: number, speed: number): number {
    const { p } = this;
    const { ctx } = p;
    const { lanes, scroll, notes } = chart;
    const s = this.build(lanes);
    const laneW = p.W / lanes;
    const hitY = this.hitY;
    const scale = hitY / scrollTimeRange(speed);
    const at = scroll.positionAt(now);
    const yOf = (time: number): number => hitY - (scroll.positionAt(time) - at) * scale;
    const { from, to } = this.range(chart, now, speed);
    const noteDev = p.px(PLAY.noteH);
    const padX = p.px(PLAY.notePadX);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    p.rect(0, 0, p.W, p.H, '#090b0f');
    for (let l = 1; l < lanes; l += 2) p.rect(l * laneW, 0, laneW, p.H, COLOR.laneOdd);
    for (let l = 1; l < lanes; l++) p.vLine(l * laneW, COLOR.laneEdge);
    let lo = 0;
    let hi = chart.measures.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (chart.measures[mid]!.exact < from) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < chart.measures.length && chart.measures[i]!.exact <= to; i++) p.hLine(yOf(chart.measures[i]!.exact), 1, COLOR.playMeasure);
    p.hLine(hitY, 2, COLOR.judge);

    // what was hit just now: the note of each lane whose head or tail passed last
    const list = notes.visible(Math.min(from, now - PLAY.hitMs), to);
    const head = new Float64Array(lanes).fill(-Infinity);
    const tail = new Float64Array(lanes).fill(-Infinity);
    const holding = new Uint8Array(lanes);
    for (const n of list) {
      if (n.time > now) continue;
      head[n.col] = Math.max(head[n.col]!, n.time);
      if (n.end === null) continue;
      if (n.end > now) holding[n.col] = 1;
      else tail[n.col] = Math.max(tail[n.col]!, n.end);
    }
    for (let l = 0; l < lanes; l++) {
      const x = p.px(l * laneW);
      const light = holding[l] ? 1 : Math.max(0, 1 - (now - Math.max(head[l]!, tail[l]!)) / PLAY.laneMs);
      if (light > 0) {
        ctx.globalAlpha = light;
        ctx.drawImage(s.beam[l]!, x, p.px(hitY) - s.beam[l]!.height);
        ctx.globalAlpha = 1;
      }
      ctx.drawImage(s.receptor, x + padX, p.px(hitY) - s.receptor.height);
    }

    let drawn = 0;
    for (const n of list) {
      const x = p.px(n.col * laneW) + padX;
      const w = s.note[n.col]!.width;
      if (n.end !== null) {
        if (n.end <= now) continue;
        const held = n.time <= now;
        const y0 = p.px(held ? hitY : yOf(n.time));
        // the tail is as high as a note and stands on the time of the end
        const y1 = Math.max(-noteDev, p.px(yOf(n.end)) - noteDev);
        const inset = Math.round(w * 0.1);
        ctx.globalAlpha = held ? 0.85 : 0.5;
        ctx.fillStyle = laneColor(n.col, lanes);
        ctx.fillRect(x + inset, y1, w - 2 * inset, y0 - y1);
        ctx.globalAlpha = 1;
        ctx.fillRect(x + inset, y1, w - 2 * inset, Math.max(1, p.px(2)));
        ctx.drawImage(s.note[n.col]!, x, y0 - noteDev);
        drawn++;
      } else if (n.time > now) {
        ctx.drawImage(s.note[n.col]!, x, p.px(yOf(n.time)) - noteDev);
        drawn++;
      }
    }

    const hitMid = p.px(hitY) - (noteDev >> 1);
    for (let l = 0; l < lanes; l++) {
      const hit = 1 - (now - head[l]!) / PLAY.hitMs;
      const out = (1 - (now - tail[l]!) / PLAY.releaseMs) * 0.6;
      // a held note keeps glowing, with a slow beat so it does not look frozen
      const hold = holding[l] ? 0.55 + 0.15 * Math.sin(now / 45) : 0;
      const a = Math.min(1, Math.max(hit, out, hold));
      if (a <= 0) continue;
      const g = s.glow[l]!;
      const grow = 0.75 + 0.45 * (1 - Math.max(0, hit));
      const h = Math.round(g.height * grow);
      ctx.globalAlpha = a;
      ctx.drawImage(g, p.px(l * laneW), hitMid - (h >> 1), g.width, h);
      if (hit > 0) {
        const wide = Math.round(p.px(laneW) * (0.7 + 0.3 * (1 - hit)));
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(p.px((l + 0.5) * laneW) - (wide >> 1), hitMid - p.px(1.5), wide, p.px(3));
      }
      ctx.globalAlpha = 1;
    }
    return drawn;
  }
}
