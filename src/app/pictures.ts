/**
 * The pictures of songs. That of the open song comes later than the song, decoded away from the main thread; a song
 * without one, or with a broken one, is a normal case. Of each there are three: a sharp one for the cover, a small one
 * for its row on the first screen, and a blurred one that lies behind everything.
 */
import type { ZipEntry } from '../core/zip';
import { PICTURE } from '../data/config';
import { fit, type ImageFile, imageFile, type Shape } from './image-file';
import { log } from './log';
import type { Song } from './song';

/** What is kept of a picture. */
export interface Picture {
  /** data URL */
  small: string;
  /** null when the browser could not make one */
  cover: Blob | null;
  /** the cover was made anew: none was kept, or a broken one */
  fresh: boolean;
}

/**
 * The sharp picture on a cover. Until it is there, and when there is none, one sees what is behind it.
 * `canvas.dataset.picture` says how it is: missing = not known yet, 'here' or 'none'.
 */
export class Sharp {
  readonly canvas = document.createElement('canvas');
  /** whose it is */
  private of = '';

  /** Of another song: what was there goes at once. */
  turnTo(of: string): void {
    if (of === this.of) return;
    this.of = of;
    clear(this.canvas);
    delete this.canvas.dataset.picture;
  }
  /** Comes too late when it has been turned to another song since. */
  put(of: string, bitmap: ImageBitmap | null): void {
    if (of !== this.of) return;
    if (bitmap) draw(this.canvas, bitmap, bitmap.width, bitmap.height);
    this.canvas.dataset.picture = bitmap ? 'here' : 'none';
  }
}

export class Pictures {
  /** of the open song */
  readonly sharp = new Sharp();
  private song: Song | null = null;
  /** of the open song; null = there is none that can be shown */
  made: Promise<Picture | null> = Promise.resolve(null);
  /** the last one asked for */
  private decoding: Promise<unknown> = Promise.resolve();

  /** Lets go of the picture of the song before. `kept` = the sharp one from the last time, which spares the large one in the file. */
  open(song: Song, kept: () => Promise<Blob | null>): Promise<Picture | null> {
    this.song = song;
    this.sharp.turnTo(song.key);
    log.picture = '-';
    return (this.made = this.make(song, kept).catch(e => (log.error('picture', e), null)));
  }

  private async make(song: Song, kept: () => Promise<Blob | null>): Promise<Picture | null> {
    await new Promise(r => setTimeout(r)); // the song goes on the screen before
    const t0 = performance.now();
    const old = await kept();
    const again = old && (await bitmapOf(old));
    if (again) return this.take(song, again, `kept ${again.width}x${again.height}`, t0, old);
    // lazer does not see difficulties in folders
    const charts = [...song.difficulties].sort((a, b) => Number(a.nested) - Number(b.nested));
    for (const entry of new Set(charts.flatMap(d => d.background ?? []))) {
      const found = await this.decode(song, entry);
      if (found) return this.take(song, found.bitmap, `${found.file.type} ${found.file.width}x${found.file.height} ${(entry.size / 1048576).toFixed(1)} MB`, t0);
      if (this.song !== song) return null;
    }
    this.sharp.put(song.key, null);
    return null;
  }
  /** Shows it and makes what is kept of it. */
  private async take(song: Song, bitmap: ImageBitmap, what: string, t0: number, kept: Blob | null = null): Promise<Picture> {
    const canvas = document.createElement('canvas');
    const { x, y, w, h, width, height } = fit(bitmap, PICTURE.small);
    draw(canvas, bitmap, width, height, [x, y, w, h]);
    const small = canvas.toDataURL('image/jpeg', PICTURE.quality);
    if (!kept) draw(canvas, bitmap, bitmap.width, bitmap.height);
    this.sharp.put(song.key, bitmap);
    bitmap.close();
    const cover = kept ?? (await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', PICTURE.quality)));
    clear(canvas);
    if (this.song === song) log.picture = `${what} · ${Math.round(performance.now() - t0)} ms`;
    return { small, cover, fresh: !kept };
  }

  /** One after another, for a large one takes over 100 MB meanwhile, and only while its song is open. */
  private decode(song: Song, entry: ZipEntry): Promise<{ bitmap: ImageBitmap; file: ImageFile } | null> {
    const next = this.decoding.then(() => (this.song === song ? decode(entry, PICTURE.cover) : null));
    this.decoding = next;
    return next;
  }
}

function clear(canvas: HTMLCanvasElement): void {
  canvas.width = canvas.height = 0; // gives its memory back
}
/** A part of the picture, or all of it, as large as said; on black, as in lazer. */
function draw(canvas: HTMLCanvasElement, bitmap: ImageBitmap, width: number, height: number, [x, y, w, h] = [0, 0, bitmap.width, bitmap.height]): void {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, x, y, w, h, 0, 0, width, height);
}

/** Null for what is no picture any more. */
export const bitmapOf = (kept: Blob): Promise<ImageBitmap | null> => createImageBitmap(kept).catch(() => null);

/** What lies behind the screens within `root`: a picture, blurred and darkened once. */
export class Backdrop {
  private url = '';
  constructor(private readonly root: HTMLElement) {}

  async show(url: string): Promise<void> {
    if (url === this.url) return;
    this.url = url;
    const made = url && (await blurred(url).catch(() => ''));
    if (url !== this.url) return;
    if (made) this.root.style.setProperty('--backdrop', `url("${made}")`);
    else this.root.style.removeProperty('--backdrop');
  }
}
/** Out of a small picture or a drawn one: a data URL of a few kB. */
async function blurred(url: string): Promise<string> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const { width, height, margin, filter } = PICTURE.back;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  ctx.filter = filter;
  // larger than the canvas, or its edges would be half transparent
  const scale = Math.max((width + 2 * margin) / image.width, (height + 2 * margin) / image.height);
  const [w, h] = [image.width * scale, image.height * scale];
  ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
  const out = canvas.toDataURL('image/png');
  clear(canvas);
  return out;
}

/** Null when the file is no picture, a damaged one, or too large. */
async function decode(entry: ZipEntry, shape: Shape): Promise<{ bitmap: ImageBitmap; file: ImageFile } | null> {
  if (entry.size > PICTURE.maxBytes || entry.packed.length > PICTURE.maxBytes) return null;
  try {
    const file = imageFile(await unpack(entry));
    if (!file) return null;
    const { x, y, w, h, width, height } = fit(file, shape);
    // lazer does not look at colour profiles either
    const bitmap = await createImageBitmap(new Blob(file.parts), x, y, w, h, { resizeWidth: width, resizeHeight: height, resizeQuality: 'medium', colorSpaceConversion: 'none' });
    return { bitmap, file };
  } catch {
    return null;
  }
}

/** Like readEntry(), but in small steps. The checksum is left out: the decoder sees for itself what is broken. */
async function unpack({ method, size, packed }: ZipEntry): Promise<Uint8Array> {
  if (method === 0) return packed;
  if (method !== 8) throw new RangeError('method');
  const out = new Uint8Array(size);
  let at = 0;
  const reader = new Blob([packed as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out.subarray(0, at);
    if (at + value.length > size) {
      void reader.cancel();
      throw new RangeError('more than the archive said');
    }
    out.set(value, at);
    at += value.length;
  }
}
