/** Writes the edited charts of the open song to the store: within a second of an edit, and when the page goes away. */
import { SAVE } from '../data/config';
import { log } from './log';
import type { Song } from './song';
import type { Kept, Store } from './store';

export class Keeper {
  private kept: Kept | null = null;
  private song: Song | null = null;
  private dirtySince = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private fileKept: Promise<boolean> = Promise.resolve(false);
  /** false = the latest edits are not on the phone */
  ok = true;
  where: () => Kept['at'] = () => null;

  constructor(
    private readonly store: Store,
    private readonly changed: () => void,
  ) {}

  /** A newly opened file (`old` = one taken up again). The practice song is kept from the first edit on. */
  open(song: Song, old: Kept | null, now: boolean): void {
    this.song = song;
    this.ok = true;
    this.dirtySince = 0;
    clearTimeout(this.timer);
    this.kept = old ?? { format: SAVE.format, key: song.key, name: song.name, size: song.bytes.length, openedAt: Date.now(), editedAt: 0, charts: [], added: 0, removed: 0, at: null };
    this.fileKept = old ? Promise.resolve(true) : now ? this.addFile() : Promise.resolve(false);
    this.lazy = !old && !now;
  }
  private lazy = false;
  private addFile(): Promise<boolean> {
    return this.store.addFile(this.kept!, this.song!.bytes).then(ok => this.result(ok));
  }
  private result(ok: boolean): boolean {
    if (ok) log.save.ok++;
    else log.save.failed++;
    if (ok !== this.ok) {
      this.ok = ok;
      this.changed();
    }
    return ok;
  }

  edited(): void {
    const t = performance.now();
    if (!this.dirtySince) this.dirtySince = t;
    clearTimeout(this.timer);
    if (this.lazy) {
      void this.flush(); // the first edit of the practice song: from now on its file is needed
      return;
    }
    this.timer = setTimeout(() => void this.flush(), Math.min(SAVE.quietMs, Math.max(0, SAVE.maxMs - (t - this.dirtySince))));
  }

  private writing = 0;
  /** The page may be gone in a moment: the database may be too slow for that, so a spare copy is written first. */
  closing(): void {
    const { kept } = this;
    if (!this.dirtySince && !this.writing) return;
    const last = this.flush();
    if (kept?.editedAt) this.store.keepSpare(kept);
    void last;
  }

  /** Writes what is not written yet. Everything up to the storage call happens at once. */
  flush(): Promise<boolean> {
    clearTimeout(this.timer);
    const { song, kept } = this;
    if (!song || !kept || !this.dirtySince) return Promise.resolve(this.ok);
    this.dirtySince = 0;
    const t0 = performance.now();
    try {
      const summary = song.summary();
      kept.charts = [...song.drafts()].map(([index, { bytes, lines }]) => ({ index, bytes: bytes.slice(), lines }));
      kept.added = summary.reduce((n, d) => n + d.added, 0);
      kept.removed = summary.reduce((n, d) => n + d.removed, 0);
      kept.editedAt = Date.now();
      kept.at = this.where();
    } catch (e) {
      log.error('write', e);
      return Promise.resolve(this.result(false));
    }
    log.save.buildMs = Math.max(log.save.buildMs, Math.round(performance.now() - t0));
    const { store } = this;
    if (this.lazy) {
      this.lazy = false;
      this.fileKept = this.addFile();
      return this.fileKept;
    }
    // Without the file itself the chart alone is of no use, so a chart only counts as kept when the file is.
    this.writing++;
    return Promise.all([store.save({ ...kept }), this.fileKept]).then(([a, b]) => {
      this.writing--;
      log.save.ms = Math.max(log.save.ms, Math.round(performance.now() - t0));
      return this.result(a && b);
    });
  }
}
