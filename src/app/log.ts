/** Facts for the report. Never a title, a name or a file name. */
import { LOG } from '../data/config';

const round = (v: number): number => Math.round(v * 10) / 10;
const at = (sorted: number[], share: number): number => sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0;

/** Cost of drawing, time between pictures, and evenness, while something moves. */
export class FrameStats {
  private readonly cost: number[] = [];
  private readonly gap: number[] = [];
  private readonly off: number[] = [];
  private lastAt = 0;
  private n = 0;
  private ticks = 0;

  /**
   * `running` = the frame before this one belonged to the same movement; `free` = it came from the worker;
   * `moved` = ms the picture went on since then, if it should have gone on by as many as the clock.
   */
  add(costMs: number, at: number, running: boolean, free: boolean, moved = NaN): void {
    const i = this.n++ % LOG.maxFrames;
    if (free) this.ticks++;
    this.cost[i] = costMs;
    this.gap[i] = running && this.lastAt ? at - this.lastAt : NaN;
    this.off[i] = Math.abs(moved - this.gap[i]!);
    this.lastAt = at;
  }
  /** Gaps and evenness in ms, `late` in %: a picture or more was missing. */
  summary(): { frames: number; ticks: number; costMid: number; cost95: number; costMax: number; gapMid: number; gap95: number; late: number; off95: number } {
    const sorted = (list: number[]): number[] => list.filter(v => !Number.isNaN(v)).sort((a, b) => a - b);
    const cost = sorted(this.cost);
    const gap = sorted(this.gap);
    const mid = at(gap, 0.5);
    return {
      frames: this.n,
      ticks: this.ticks,
      costMid: round(at(cost, 0.5)),
      cost95: round(at(cost, 0.95)),
      costMax: round(cost.at(-1) ?? 0),
      gapMid: round(mid),
      gap95: round(at(gap, 0.95)),
      late: round((100 * gap.filter(v => v > mid * LOG.late).length) / Math.max(1, gap.length)),
      off95: Math.round(at(sorted(this.off), 0.95) * 100) / 100,
    };
  }
}

export const log = {
  openMs: 0,
  openError: '',
  file: null as { bytes: number; charts: number; editable: number } | null,
  decode: null as { type: string; bytes: number; ms: number; ok: boolean; seconds: number; rate: number } | null,
  /** the background of the song: its kind and size, and how long both sizes took; '-' = none that can be shown */
  picture: '-',
  /** of the last PLAY. `awakeMs`: how long the audio clock had been running when it was pressed, 0 = asleep; `coldMs`: waited for
      it to settle; `output` / `later`: the latency reported at the start and a second after it */
  audio: null as { state: string; startMs: number; awakeMs: number; coldMs: number; peak: number; output: number; later: number | null; base: number } | null,
  edit: new FrameStats(),
  play: new FrameStats(),
  /** ms between the frames of the page and between those of a worker, counted side by side in the last PLAY; 0 = not known */
  screen: { page: 0, worker: 0 },
  plays: 0,
  seeks: 0,
  /** other rates than 1.00x: changes while playing, and the longest the page stood still to make the first sound, ms */
  rate: { changes: 0, ms: 0 },
  save: { ok: 0, failed: 0, ms: 0, buildMs: 0 },
  export: '-',
  downloads: 'asked',
  persisted: '-',
  errors: [] as string[],

  error(where: string, e: unknown): void {
    if (log.errors.length >= LOG.maxErrors) return;
    // Our own errors carry file names in their message, so only their code is kept.
    const code = (e as { code?: unknown } | null)?.code;
    const name = e instanceof Error || e instanceof DOMException ? e.name : typeof e;
    const own = name === 'ZipError' || name === 'OsuWriteError';
    const text = own ? '' : String((e as { message?: unknown } | null)?.message ?? e).slice(0, 120);
    log.errors.push(`${where}: ${name}${code !== undefined ? ` ${String(code)}` : ''}${text ? ` ${text}` : ''}`);
  },
};

export function envLine(): string {
  const ua = navigator.userAgent;
  const m = (re: RegExp): string | undefined => re.exec(ua)?.[1];
  const chrome = m(/(?:Chrome|CriOS)\/([\d.]+)/);
  const android = m(/Android (\d+)/);
  const browser = m(/SamsungBrowser\/(\d+)/)
    ? `Samsung ${m(/SamsungBrowser\/(\d+)/)}`
    : `${/; wv\)/.test(ua) ? 'WebView' : 'Chrome'} ${chrome ?? '?'}`;
  let framed = true;
  try {
    framed = window.self !== window.top;
  } catch { /* another origin: framed */ }
  return `${innerWidth}x${innerHeight} @${round(devicePixelRatio * 100) / 100} ${browser}${android ? ` Android ${android}` : ''}${framed ? ' frame' : ''}`;
}
