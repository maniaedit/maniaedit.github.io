/**
 * What is kept on the phone: the opened file once, and the text of every edited chart. It may be refused (a sandboxed
 * frame has no storage); then nothing is said to be kept.
 */
import { SAVE } from '../data/config';
import { log } from './log';
import type { Picture } from './pictures';
import type { KeptSong } from './song';

/**
 * Format 1 had notes only: neither `settings`, `info`, `made` nor `place`, and in its first builds no `lines`. Format 2
 * had neither `title` nor `artist`. Format 3 is this. Old records are brought up to it by upgraded() wherever one is read.
 */
export interface Kept extends KeptSong {
  format: number;
  key: string;
  name: string;
  /** as the song is called now, see Song.heading; '' = a record of an earlier build, until the song is opened again */
  title: string;
  artist: string;
  size: number;
  openedAt: number;
  editedAt: number;
  added: number;
  removed: number;
  /** where the mapper was, null on the list */
  at: { index: number; time: number } | null;
  /** the visit that wrote it, and the `editedAt` of the record that visit began with; missing in older records */
  by?: string;
  on?: number;
}

/**
 * Where a record goes: over the stored one, or beside it when another page has written there since this one read it.
 * Neither version is lost then: both are on the first screen.
 */
export const keyFor = (k: Kept, stored: Kept | undefined): string =>
  stored && stored.by !== k.by && stored.editedAt > (k.on ?? Infinity) && (stored.on ?? 0) < k.editedAt ? `${k.key}-${k.by}` : k.key;

/**
 * A database write that starts while the page is being closed is thrown away by the browser; localStorage is written at
 * once. So the charts also go there at that moment, and list() brings them over the next time.
 */
export function packSpare(k: Kept): string {
  const text = (b: Uint8Array): string => {
    let s = '';
    for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
    return btoa(s);
  };
  const texts = <T extends { bytes: Uint8Array }>(list: readonly T[]): object[] => list.map(c => ({ ...c, bytes: text(c.bytes) }));
  return JSON.stringify({ ...k, charts: texts(k.charts), made: texts(k.made) });
}
/** A record of any build up to this one, as one of this build. Null for one of a later build. */
export function upgraded(k: Kept): Kept | null {
  if (k.format === SAVE.format) return k;
  if (k.format === 1) return upgraded({ ...k, format: 2, settings: [], info: {}, made: [], place: k.at });
  return k.format === 2 ? { ...k, format: SAVE.format, title: '', artist: '' } : null;
}
/** Whether there is anything in it that the opened file does not have. */
export const hasEdits = (k: KeptSong): boolean => k.charts.length > 0 || k.settings.length > 0 || k.made.length > 0 || Object.keys(k.info).length > 0;

export function unpackSpare(s: string | null): Kept | null {
  if (!s) return null;
  try {
    const k = upgraded(JSON.parse(s) as Kept);
    if (!k) return null;
    const bytes = <T extends { bytes: Uint8Array }>(list: readonly T[]): T[] =>
      list.map(c => ({ ...c, bytes: Uint8Array.from(atob(c.bytes as unknown as string), x => x.charCodeAt(0)) }));
    return { ...k, charts: bytes(k.charts), made: bytes(k.made) };
  } catch {
    return null;
  }
}
const dropSpare = (at: string): void => {
  try {
    localStorage.removeItem(at);
  } catch { /* no storage here */ }
};

/** Asks the browser not to clear this storage when space runs short. It may say no; the answer is in the report. */
function askToStay(): void {
  if (log.persisted !== '-') return;
  log.persisted = 'asked';
  const say = (answer: string) => (): void => void (log.persisted = answer);
  try {
    navigator.storage.persist().then(yes => say(yes ? 'yes' : 'no')(), say('failed'));
  } catch {
    log.persisted = 'none'; // not offered here
  }
}

/**
 * The pictures lie in `files` under keys of their own, so that writing the record does not write them again: the small
 * one of a row (a data URL) and the sharp one of the cover (the bytes of a JPEG). The builds before the covers know nothing
 * of the latter. It is no Blob: the room of a Blob that was read is given back only when the browser tidies up its memory,
 * and dropCovers() needs it at once.
 */
const SMALL = 'picture/';
const COVER = 'cover/';
const under = (prefix: string): IDBKeyRange => IDBKeyRange.bound(prefix, `${prefix}\uffff`);

const done = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
const finished = (t: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onabort = t.onerror = () => reject(t.error);
  });

/** Kept files that make room for a new one: only such without edits. Edits are never thrown away for another file. */
export function toDrop(old: readonly Kept[], keep: number): Kept[] {
  const plain = old.filter(k => !hasEdits(k));
  plain.sort((a, b) => Math.max(b.openedAt, b.editedAt) - Math.max(a.openedAt, a.editedAt));
  return plain.slice(Math.max(0, keep - 1 - (old.length - plain.length)));
}

type Changing = (t: IDBTransaction, guarded: (then: () => void) => () => void) => void;

export class Store {
  /** null = not known yet */
  works: boolean | null = null;
  private db: IDBDatabase | null = null;
  private readonly opening: Promise<IDBDatabase | null>;

  constructor(
    private readonly changed: () => void,
    /** the file of a spare copy, where the page went away before it was stored */
    private readonly rebuilt: (k: Kept) => Uint8Array | null = () => null,
  ) {
    this.opening = Promise.race([this.open(), new Promise<null>(r => setTimeout(() => r(null), SAVE.openWaitMs))]).then(db => {
      if (this.works === null) this.set(db !== null);
      return db;
    });
  }
  private set(works: boolean): void {
    this.works = works;
    this.changed();
  }
  private async open(): Promise<IDBDatabase | null> {
    try {
      const r = indexedDB.open(SAVE.dbName, SAVE.dbVersion);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('files');
        r.result.createObjectStore('sessions', { keyPath: 'key' });
      };
      this.db = await done(r);
      this.db.onversionchange = () => this.db?.close();
      return this.db;
    } catch {
      return null; // refused: nothing is kept here
    }
  }

  /** Newest first. */
  async list(): Promise<Kept[]> {
    const db = await this.opening;
    if (!db) return [];
    try {
      let all = await this.records(db);
      for (const at of [SAVE.oldSpareKey, SAVE.spareKey]) {
        const spare = this.spare(at);
        if (!spare) continue;
        const old = all.find(k => k.key === spare.key);
        const key = keyFor(spare, old);
        const there = all.find(k => k.key === key);
        const file = old ? null : this.rebuilt(spare);
        // else it was written after all, or its file is not here
        if ((old || file) && !(there && there.editedAt >= spare.editedAt)) {
          const ok = file ? await this.put(db, spare, file) : (await this.save(spare)) !== null;
          if (ok) dropSpare(at);
          all = ok ? await this.records(db) : all.map(k => (k === there ? spare : k));
        } else dropSpare(at);
      }
      return all.sort((a, b) => Math.max(b.openedAt, b.editedAt) - Math.max(a.openedAt, a.editedAt));
    } catch (e) {
      log.error('list', e);
      return [];
    }
  }
  private async records(db: IDBDatabase): Promise<Kept[]> {
    return ((await done(db.transaction('sessions').objectStore('sessions').getAll())) as Kept[]).flatMap(k => upgraded(k) ?? []);
  }
  private spare(at: string): Kept | null {
    try {
      return unpackSpare(localStorage.getItem(at));
    } catch {
      return null;
    }
  }
  /** The small pictures of the first screen by the key of their record, as data URLs. A song without one is not in it. */
  async pictures(): Promise<Map<string, string>> {
    const db = await this.opening;
    if (!db) return new Map();
    try {
      const files = db.transaction('files').objectStore('files');
      const [keys, urls] = await Promise.all([done(files.getAllKeys(under(SMALL))), done(files.getAll(under(SMALL)))]);
      return new Map(keys.map((k, i) => [String(k).slice(SMALL.length), urls[i] as string]));
    } catch (e) {
      log.error('pictures', e);
      return new Map();
    }
  }
  /** The sharp picture of one; null = it has none, or an earlier build kept it and it was not opened since. */
  async cover(key: string): Promise<Blob | null> {
    const bytes = await this.get<ArrayBuffer>(COVER + key, 'cover');
    return bytes && new Blob([bytes]);
  }
  /** Only for the moment the page goes away. Also when the last write failed: this is another storage. */
  keepSpare(kept: Kept): void {
    if (!this.db) return;
    try {
      localStorage.setItem(SAVE.spareKey, packSpare(kept));
    } catch (e) {
      log.error('spare', e);
    }
  }
  async file(key: string): Promise<Uint8Array | null> {
    const blob = await this.get<Blob>(key, 'load');
    try {
      return blob && new Uint8Array(await blob.arrayBuffer());
    } catch (e) {
      log.error('load', e);
      return null;
    }
  }
  private async get<T>(key: string, what: string): Promise<T | null> {
    const db = await this.opening;
    if (!db) return null;
    try {
      return ((await done(db.transaction('files').objectStore('files').get(key))) as T | undefined) ?? null;
    } catch (e) {
      log.error(what, e);
      return null;
    }
  }

  /** Keeps the opened file. Older ones without edits go when there are too many. */
  async addFile(kept: Kept, bytes: Uint8Array): Promise<boolean> {
    const db = await this.opening;
    if (!db) return false;
    const old = (await this.list()).filter(k => k.key !== kept.key);
    return this.put(db, kept, bytes, toDrop(old, SAVE.keep));
  }
  private put(db: IDBDatabase, kept: Kept, bytes: Uint8Array, drop: readonly Kept[] = []): Promise<boolean> {
    return this.write(db, (t, guarded) => {
      for (const k of drop) {
        t.objectStore('files').delete(k.key);
        t.objectStore('sessions').delete(k.key);
      }
      t.objectStore('files').put(new Blob([bytes as Uint8Array<ArrayBuffer>]), kept.key);
      t.objectStore('sessions').put(kept);
      // pictures of songs that are gone, also of those that an earlier build has dropped
      const songs = t.objectStore('sessions').getAllKeys();
      for (const prefix of [SMALL, COVER]) {
        const pictures = t.objectStore('files').getAllKeys(under(prefix));
        pictures.onsuccess = guarded(() => {
          for (const p of pictures.result) if (!songs.result.some(k => prefix + String(k) === p)) t.objectStore('files').delete(p);
        });
      }
    });
  }
  /**
   * Keeps the charts; returns the key they are under, see keyFor(), or null. Starts at once when the storage is open.
   * With `bytes` the opened file too, if another page has dropped it meanwhile to make room.
   */
  async save(kept: Kept, bytes?: Uint8Array): Promise<string | null> {
    const db = this.db ?? (await this.opening);
    if (!db) return null;
    let { key } = kept;
    const ok = await this.write(db, (t, guarded) => {
      const files = t.objectStore('files');
      const sessions = t.objectStore('sessions');
      const old = sessions.get(kept.key) as IDBRequest<Kept | undefined>;
      old.onsuccess = guarded(() => {
        key = keyFor(kept, old.result);
        sessions.put({ ...kept, key });
        if (!old.result && bytes) files.put(new Blob([bytes as Uint8Array<ArrayBuffer>]), key);
        if (key === kept.key) return;
        for (const prefix of ['', SMALL, COVER]) {
          const file = files.get(prefix + kept.key);
          file.onsuccess = guarded(() => void (file.result && files.put(file.result, prefix + key)));
        }
      });
    });
    return ok ? key : null;
  }
  /**
   * Gives a record what it does not have yet: the names, when an earlier build wrote it, and the pictures.
   * It says the same as before about its edits. A failure is only noted: nothing the mapper has made is lost with it.
   */
  async complete(key: string, { title, artist }: Pick<Kept, 'title' | 'artist'>, picture: Picture | null): Promise<void> {
    const db = await this.opening;
    if (!db) return;
    const cover = picture?.fresh ? await picture.cover?.arrayBuffer() : undefined;
    // each by itself: where there is no room for the sharp one, the small one still has some
    for (const [prefix, data] of [[SMALL, picture?.small], [COVER, cover]] as const) {
      try {
        await this.change(db, (t, guarded) => {
          const files = t.objectStore('files');
          const sessions = t.objectStore('sessions');
          const record = sessions.get(key) as IDBRequest<Kept | undefined>;
          const there = files.getKey(prefix + key);
          there.onsuccess = guarded(() => {
            const k = record.result && upgraded(record.result);
            if (!k) return;
            if (!k.title) sessions.put({ ...k, title, artist });
            // a fresh cover also goes over one that could not be shown
            if (data && (prefix === COVER || there.result === undefined)) files.put(data, prefix + key);
          });
        });
      } catch (e) {
        log.error('complete', e);
      }
    }
  }
  /** All of a change or nothing. What it does in answer to a request has to be `guarded`. */
  private change(db: IDBDatabase, change: Changing): Promise<void> {
    const t = db.transaction(['files', 'sessions'], 'readwrite');
    let why: unknown;
    change(t, then => () => {
      try {
        then();
      } catch (e) {
        log.error('keep', (why = e));
        t.abort();
      }
    });
    return finished(t).catch(e => Promise.reject(why ?? e));
  }
  /**
   * The same for what the mapper has made: whether it worked is on the screens. When there is no room, the sharp pictures
   * make some: they are made anew when a song is opened.
   */
  private async write(db: IDBDatabase, change: Changing): Promise<boolean> {
    try {
      await this.change(db, change).catch(async e => {
        if ((e as DOMException | null)?.name !== 'QuotaExceededError' || !(await this.dropCovers(db))) throw e;
        await this.change(db, change);
      });
      if (!this.works) this.set(true);
      askToStay();
      return true;
    } catch (e) {
      log.error('keep', e);
      this.set(false);
      return false;
    }
  }
  /** False when there are none. */
  private async dropCovers(db: IDBDatabase): Promise<boolean> {
    const count = await done(db.transaction('files').objectStore('files').count(under(COVER)));
    if (count) await this.change(db, t => void t.objectStore('files').delete(under(COVER)));
    return count > 0;
  }
}
