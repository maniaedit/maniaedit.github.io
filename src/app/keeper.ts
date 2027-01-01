/** Writes everything that was changed in the open song to the store: within a second of an edit, and when the page goes away. */
import { SAVE } from '../data/config';
import { log } from './log';
import type { Picture } from './pictures';
import type { Song } from './song';
import type { Kept, Store } from './store';

/** this visit: another page may have the same record open */
const VISIT = Math.random().toString(36).slice(2, 8);

export class Keeper {
  private kept: Kept | null = null;
  private song: Song | null = null;
  /** the key the last write went to */
  private keptAs = '';
  private dirtySince = 0;
  /** the last write failed: there is something to write, though nothing is new */
  private failed = false;
  private writing = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** the file itself on its way to the store or there; null = not yet, or it failed */
  private fileKept: Promise<boolean> | null = null;
  /** the pictures on their way to the record, null = there is none; undefined = not made yet, or handed over */
  private picture: Picture | null | undefined;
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
    this.failed = false;
    this.dirtySince = 0;
    this.picture = undefined;
    clearTimeout(this.timer);
    const { title, artist } = song.heading;
    this.kept = old
      ? { ...old, title, artist, by: VISIT, on: old.editedAt }
      : { format: SAVE.format, key: song.key, name: song.name, title, artist, size: song.bytes.length, openedAt: Date.now(), editedAt: 0, charts: [], settings: [], info: {}, made: [], place: null, added: 0, removed: 0, at: null, by: VISIT, on: 0 };
    this.keptAs = this.kept.key;
    this.fileKept = old ? Promise.resolve(true) : null;
    if (now) void this.addFile().then(ok => this.result(song, ok));
  }
  /** With the record. Tried anew with the next write when it fails. */
  private addFile(): Promise<boolean> {
    const adding = this.store.addFile(this.kept!, this.song!.bytes).then(ok => {
      if (!ok && this.fileKept === adding) this.fileKept = null;
      return ok;
    });
    return (this.fileKept = adding);
  }
  private result(song: Song, ok: boolean): boolean {
    if (ok) log.save.ok++;
    else log.save.failed++;
    if (song === this.song && ok !== this.ok) {
      this.ok = ok;
      this.changed();
    }
    return ok;
  }

  /** What the first screen shows of a song beside its edits, once its picture is made (null = it has none). Not written again with an edit. */
  describe(song: Song, picture: Picture | null): void {
    if (song !== this.song) return;
    this.picture = picture;
    void this.fileKept?.then(ok => ok && this.complete(song));
  }
  private complete(song: Song): void {
    const { picture } = this;
    if (song !== this.song || picture === undefined) return;
    this.picture = undefined;
    void this.store.complete(this.keptAs, song.heading, picture);
  }

  /** The open song while it cannot be written: with no record there is this way back to it. */
  get onlyHere(): Kept | null {
    return this.ok ? null : this.kept;
  }
  /** Whether the open song has edits that the record of this key has not. */
  isAheadOf(key: string): boolean {
    return !this.ok && this.song !== null && key === this.keptAs;
  }

  edited(): void {
    const t = performance.now();
    if (!this.dirtySince) this.dirtySince = t;
    clearTimeout(this.timer);
    if (!this.fileKept) {
      void this.flush(); // the first edit of the practice song: from now on its file is needed
      return;
    }
    this.timer = setTimeout(() => void this.flush(), Math.min(SAVE.quietMs, Math.max(0, SAVE.maxMs - (t - this.dirtySince))));
  }

  /** The page may be gone in a moment: the database may be too slow for that, so a spare copy is written as well. */
  closing(): void {
    if (!this.dirtySince && !this.failed && !this.writing) return;
    void this.flush();
    if (this.kept?.editedAt) this.store.keepSpare(this.kept);
  }

  /** Writes what is not written yet, also what could not be written before. */
  flush(): Promise<boolean> {
    clearTimeout(this.timer);
    const { song, kept } = this;
    if (!song || !kept || (!this.dirtySince && !this.failed)) return Promise.resolve(this.ok);
    this.dirtySince = 0;
    this.failed = false;
    const t0 = performance.now();
    try {
      const summary = song.summary();
      const { title, artist } = song.heading;
      Object.assign(kept, song.keep(), { title, artist });
      kept.added = summary.reduce((n, d) => n + d.added, 0);
      kept.removed = summary.reduce((n, d) => n + d.removed, 0);
      kept.editedAt = Date.now();
      kept.at = this.where();
    } catch (e) {
      log.error('write', e);
      this.failed = true;
      return Promise.resolve(this.result(song, false));
    }
    log.save.buildMs = Math.max(log.save.buildMs, Math.round(performance.now() - t0));
    this.writing++;
    // Without the file itself the charts alone are of no use, so they only count as kept when the file is.
    const written = this.fileKept
      ? Promise.all([this.store.save({ ...kept }, song.bytes), this.fileKept]).then(([key, file]) => (file ? key : null))
      : this.addFile().then(ok => (ok ? kept.key : null));
    return written.then(key => {
      this.writing--;
      log.save.ms = Math.max(log.save.ms, Math.round(performance.now() - t0));
      if (song === this.song) {
        if (key !== null) {
          this.keptAs = key;
          this.complete(song);
        } else this.failed = true;
      }
      return this.result(song, key !== null);
    });
  }
}
