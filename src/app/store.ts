/**
 * What is kept on the phone: the opened file once, and the text of every edited chart. It may be refused (a sandboxed
 * frame has no storage); then nothing is said to be kept.
 */
import { SAVE } from '../data/config';
import { log } from './log';
import type { KeptSong } from './song';

/**
 * Format 1 had notes only: neither `settings`, `info`, `made` nor `place`, and in its first builds no `lines`. Format 2
 * is this. Old records are brought up to it by upgraded() wherever one is read.
 */
export interface Kept extends KeptSong {
  format: number;
  key: string;
  name: string;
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
  return k.format === 1 ? { ...k, format: SAVE.format, settings: [], info: {}, made: [], place: k.at } : null;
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
const dropSpare = (): void => {
  try {
    localStorage.removeItem(SAVE.spareKey);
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
      const spare = this.spare();
      if (spare) {
        const old = all.find(k => k.key === spare.key);
        const key = keyFor(spare, old);
        const there = all.find(k => k.key === key);
        const file = old ? null : this.rebuilt(spare);
        // else it was written after all, or its file is not here
        if ((old || file) && !(there && there.editedAt >= spare.editedAt)) {
          const ok = file ? await this.put(db, spare, file) : (await this.save(spare)) !== null;
          if (ok) dropSpare();
          all = ok ? await this.records(db) : all.map(k => (k === there ? spare : k));
        } else dropSpare();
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
  private spare(): Kept | null {
    try {
      return unpackSpare(localStorage.getItem(SAVE.spareKey));
    } catch {
      return null;
    }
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
    const db = await this.opening;
    if (!db) return null;
    try {
      const blob = (await done(db.transaction('files').objectStore('files').get(key))) as Blob | undefined;
      return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
    } catch (e) {
      log.error('load', e);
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
    return this.write(db, t => {
      for (const k of drop) {
        t.objectStore('files').delete(k.key);
        t.objectStore('sessions').delete(k.key);
      }
      t.objectStore('files').put(new Blob([bytes as Uint8Array<ArrayBuffer>]), kept.key);
      t.objectStore('sessions').put(kept);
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
        const file = files.get(kept.key);
        file.onsuccess = guarded(() => void files.put(file.result, key));
      });
    });
    return ok ? key : null;
  }
  /** All of a change or nothing. What it does in answer to a request has to be `guarded`. */
  private async write(db: IDBDatabase, change: (t: IDBTransaction, guarded: (then: () => void) => () => void) => void): Promise<boolean> {
    try {
      const t = db.transaction(['files', 'sessions'], 'readwrite');
      change(t, then => () => {
        try {
          then();
        } catch (e) {
          log.error('keep', e);
          t.abort();
        }
      });
      await finished(t);
      if (!this.works) this.set(true);
      askToStay();
      return true;
    } catch (e) {
      log.error('keep', e);
      this.set(false);
      return false;
    }
  }
}
