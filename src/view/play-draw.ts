/**
 * Draws PLAY with SV: notes fall by SV, everything is a pure function of the time, so seeking needs no state. (Without
 * SV, PLAY is EditDrawer's picture set in motion.) What both have is in the same place: the lanes, the line, and the
 * middle of a note on it when the note is due. The notes keep the colours of their lanes here: spacing by SV says
 * nothing about beats, and one look tells which of the two pictures this is.
 * Only plain rectangles and ready-made pictures are drawn per frame; no gradients, no text.
 */
import type { NoteIndex, ScrollModel, Tick } from '../core/time';
import { scrollTimeRange } from '../core/time';
import { COLOR, EDIT } from '../data/config';
import { type HitLight, laneColor } from './hit-light';
import { type Paint, picture } from './paint';

export interface PlayChart {
  lanes: number;
  notes: NoteIndex;
  scroll: ScrollModel;
  measures: readonly Tick[];
}

interface Sprites {
  key: string;
  /** device px, by lane: as EditDrawer places a bar */
  x: number[];
  note: HTMLCanvasElement[];
  receptor: HTMLCanvasElement[];
}

export class PlayDrawer {
  private sprites: Sprites | null = null;
  constructor(private readonly p: Paint) {}

  private build(lanes: number): Sprites {
    const { p } = this;
    const key = `${p.canvas.width}x${p.canvas.height} ${lanes} ${p.lost}`;
    if (this.sprites?.key === key) return this.sprites;
    const laneW = p.W / lanes;
    const all = Array.from({ length: lanes }, (_, l) => l);
    const x = all.map(l => p.px(l * laneW + EDIT.notePadX));
    const w = (l: number): number => p.px((l + 1) * laneW - EDIT.notePadX) - x[l]!;
    const h = p.px(EDIT.noteH);
    const r = 3 * p.dpr;
    this.sprites = {
      key,
      x,
      note: all.map(l =>
        picture(w(l), h, g => {
          g.fillStyle = laneColor(l, lanes);
          g.beginPath();
          g.roundRect(0, 0, w(l), h, r);
          g.fill();
        }),
      ),
      receptor: all.map(l =>
        picture(w(l), h, g => {
          const lw = p.px(1.5);
          g.strokeStyle = COLOR.receptor;
          g.lineWidth = lw;
          g.beginPath();
          g.roundRect(lw / 2, lw / 2, w(l) - lw, h - lw, r);
          g.stroke();
        }),
      ),
    };
    return this.sprites;
  }

  /** Times now on screen at a scroll speed; `morePx` beyond both edges. */
  range(chart: PlayChart, now: number, speed: number, lineY: number, morePx = 0): { from: number; to: number } {
    const perPx = scrollTimeRange(speed) / lineY;
    return chart.scroll.visibleRange(now, (lineY + morePx) * perPx, (this.p.H - lineY + morePx) * perPx);
  }

  /** The time on the line once the picture at `now` has gone down by so many px. */
  timeAfter(chart: PlayChart, now: number, px: number, speed: number, lineY: number): number {
    return chart.scroll.timeAt(chart.scroll.positionAt(now) + (px * scrollTimeRange(speed)) / lineY);
  }

  /** `next`: notes from here on are still to come. That is `now`, or the start while the picture waits for the sound. */
  draw(chart: PlayChart, now: number, next: number, speed: number, lineY: number, light: HitLight): void {
    const { p } = this;
    const { ctx } = p;
    const { lanes, scroll, notes } = chart;
    const s = this.build(lanes);
    const laneW = p.W / lanes;
    const scale = lineY / scrollTimeRange(speed);
    const at = scroll.positionAt(now);
    const yOf = (time: number): number => lineY - (scroll.positionAt(time) - at) * scale;
    const half = EDIT.noteH / 2;
    const { from, to } = this.range(chart, now, speed, lineY, half);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    p.rect(0, 0, p.W, p.H, COLOR.bg);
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
    light.beams();
    p.hLine(lineY, 2, COLOR.judge);
    for (let l = 0; l < lanes; l++) ctx.drawImage(s.receptor[l]!, s.x[l]!, p.px(lineY - half));

    const gone = (time: number): boolean => time <= now && time < next;
    for (const n of notes.visible(from, to)) {
      const x = s.x[n.col]!;
      const note = s.note[n.col]!;
      if (n.end !== null) {
        if (gone(n.end)) continue;
        const held = gone(n.time);
        const y = held ? lineY : yOf(n.time);
        const y0 = p.px(y + half);
        // a tail stands on its line like a head
        const y1 = Math.max(-note.height, p.px(yOf(n.end) - half));
        const inset = Math.round(note.width * 0.1);
        ctx.globalAlpha = held ? 0.85 : 0.5;
        ctx.fillStyle = laneColor(n.col, lanes);
        ctx.fillRect(x + inset, y1, note.width - 2 * inset, y0 - y1);
        ctx.globalAlpha = 1;
        ctx.fillRect(x + inset, y1, note.width - 2 * inset, Math.max(1, p.px(2)));
        ctx.drawImage(note, x, p.px(y - half));
      } else if (!gone(n.time)) ctx.drawImage(note, x, p.px(yOf(n.time) - half));
    }
    light.flashes();
  }
}
