/**
 * What is kept on the phone: the opened file once, and the text of every edited chart. It may be refused (a sandboxed
 * frame has no storage); then nothing is said to be kept.
 */
import { SAVE } from '../data/config';
import { log } from './log';
import type { KeptChart } from './song';

export interface Kept {
  format: number;
  key: string;
  name: string;
  size: number;
  openedAt: number;
  editedAt: number;
  /** edited charts by their place in the archive */
  charts: ({ index: number } & KeptChart)[];
  added: number;
  removed: number;
  /** where the mapper was */
  at: { index: number; time: number } | null;
}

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
  return JSON.stringify({ ...k, charts: k.charts.map(c => ({ ...c, bytes: text(c.bytes) })) });
}
export function unpackSpare(s: string | null): Kept | null {
  if (!s) return null;
  try {
    const v = JSON.parse(s) as Omit<Kept, 'charts'> & { charts: { index: number; bytes: string; lines?: (number | null)[] }[] };
    return { ...v, charts: v.charts.map(c => ({ ...c, bytes: Uint8Array.from(atob(c.bytes), x => x.charCodeAt(0)) })) };
  } catch {
    return null;
  }
}
const dropSpare = (): void => {
  try {
    localStorage.removeItem(SAVE.spareKey);
  } catch { /* no storage here */ }
};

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
  const plain = old.filter(k => k.charts.length === 0);
  plain.sort((a, b) => Math.max(b.openedAt, b.editedAt) - Math.max(a.openedAt, a.editedAt));
  return plain.slice(Math.max(0, keep - 1 - (old.length - plain.length)));
}

export class Store {
  /** null = not known yet */
  works: boolean | null = null;
  private db: IDBDatabase | null = null;
  private readonly opening: Promise<IDBDatabase | null>;

  constructor(private readonly changed: () => void) {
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
      const all = (await done(db.transaction('sessions').objectStore('sessions').getAll())) as Kept[];
      const spare = this.spare();
      const at = all.findIndex(k => k.key === spare?.key);
      if (spare && at >= 0 && spare.editedAt > all[at]!.editedAt) {
        all[at] = spare;
        if (await this.save(spare)) dropSpare();
      } else dropSpare(); // written after all, or its file is not here
      return all.filter(k => k.format === SAVE.format).sort((a, b) => Math.max(b.openedAt, b.editedAt) - Math.max(a.openedAt, a.editedAt));
    } catch (e) {
      log.error('list', e);
      return [];
    }
  }
  private spare(): Kept | null {
    try {
      return unpackSpare(localStorage.getItem(SAVE.spareKey));
    } catch {
      return null;
    }
  }
  /** Only for the moment the page goes away. */
  keepSpare(kept: Kept): void {
    if (!this.works) return;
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
    return this.write(db, t => {
      for (const k of toDrop(old, SAVE.keep)) {
        t.objectStore('files').delete(k.key);
        t.objectStore('sessions').delete(k.key);
      }
      t.objectStore('files').put(new Blob([bytes as Uint8Array<ArrayBuffer>]), kept.key);
      t.objectStore('sessions').put(kept);
    });
  }
  /** Keeps the charts. Starts at once when the storage is open, so it also works while the page is being closed. */
  save(kept: Kept): Promise<boolean> {
    if (this.db) return this.write(this.db, t => void t.objectStore('sessions').put(kept));
    return this.opening.then(db => (db ? this.write(db, t => void t.objectStore('sessions').put(kept)) : false));
  }
  private async write(db: IDBDatabase, change: (t: IDBTransaction) => void): Promise<boolean> {
    try {
      const t = db.transaction(['files', 'sessions'], 'readwrite');
      change(t);
      await finished(t);
      if (!this.works) this.set(true);
      return true;
    } catch (e) {
      log.error('keep', e);
      this.set(false);
      return false;
    }
  }
}
