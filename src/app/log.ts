/** Facts for the report. Never a title, a name or a file name. */
import { LOG } from '../data/config';

const round = (v: number): number => Math.round(v * 10) / 10;
const at = (sorted: number[], share: number): number => sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0;

/** Cost of drawing and time between frames while something moves. */
export class FrameStats {
  private readonly cost: number[] = [];
  private readonly gap: number[] = [];
  private lastAt = 0;
  private n = 0;

  /** `running` = the frame before this one belonged to the same movement */
  add(costMs: number, at: number, running: boolean): void {
    const i = this.n++ % LOG.maxFrames;
    this.cost[i] = costMs;
    this.gap[i] = running && this.lastAt ? at - this.lastAt : NaN;
    this.lastAt = at;
  }
  summary(): { frames: number; costMid: number; cost95: number; costMax: number; gapMid: number; gap95: number; slow: number } {
    const cost = this.cost.slice().sort((a, b) => a - b);
    const gap = this.gap.filter(v => !Number.isNaN(v)).sort((a, b) => a - b);
    return {
      frames: this.n,
      costMid: round(at(cost, 0.5)),
      cost95: round(at(cost, 0.95)),
      costMax: round(cost.at(-1) ?? 0),
      gapMid: round(at(gap, 0.5)),
      gap95: round(at(gap, 0.95)),
      slow: gap.filter(v => v > LOG.slowFrameMs).length,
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
