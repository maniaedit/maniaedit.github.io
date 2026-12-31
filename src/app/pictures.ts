/**
 * The background pictures of the open song. They come later than the song, each decoded by itself and away from the
 * main thread; a song without a picture, or with a broken one, is a normal case. The canvases they are drawn on are the
 * only place that holds them.
 */
import type { ZipEntry } from '../core/zip';
import { PICTURE } from '../data/config';
import { fit, type ImageFile, imageFile, type Shape } from './image-file';
import { log } from './log';
import type { Song } from './song';

interface Found {
  entry: ZipEntry;
  /** data URL of the small one */
  small: string;
}

interface Decoded {
  bitmap: ImageBitmap;
  file: ImageFile;
}

export class Pictures {
  private song: Song | null = null;
  /** the first picture of the set that can be shown */
  private found: Promise<Found | null> = Promise.resolve(null);
  /** the picture on each canvas; the object is a new one with every show() */
  private readonly canvases = new Map<HTMLCanvasElement, { entry: ZipEntry | null }>();
  /** the last one asked for */
  private decoding: Promise<Decoded | null> = Promise.resolve(null);

  /** Lets go of the pictures of the song before. Gives the small picture as a data URL, null when there is none. */
  open(song: Song): Promise<string | null> {
    this.song = song;
    for (const canvas of this.canvases.keys()) {
      clear(canvas);
      delete canvas.dataset.picture;
    }
    this.canvases.clear();
    log.picture = '-';
    this.found = this.first(song).catch(e => (log.error('picture', e), null));
    return this.small;
  }
  /** The one for the first screen, of the open song. */
  get small(): Promise<string | null> {
    return this.found.then(f => f?.small ?? null);
  }

  private async first(song: Song): Promise<Found | null> {
    await new Promise(r => setTimeout(r)); // the song goes on the screen before
    const t0 = performance.now();
    // lazer does not see difficulties in folders
    const charts = [...song.difficulties].sort((a, b) => Number(a.nested) - Number(b.nested));
    for (const entry of new Set(charts.flatMap(d => d.background ?? []))) {
      if (this.song !== song) return null;
      const picture = await this.decode(entry, PICTURE.small, () => this.song === song);
      if (!picture) continue;
      const small = dataUrl(picture.bitmap);
      const { type, width, height } = picture.file;
      if (this.song === song) log.picture = `${type} ${width}x${height} ${(entry.size / 1048576).toFixed(1)} MB · ${Math.round(performance.now() - t0)} ms`;
      return { entry, small };
    }
    return null;
  }

  /**
   * Puts the picture of a difficulty on a canvas, or without `index` the one of the whole set. CSS does the rest
   * (`object-fit: cover`). What was there stays until then. `canvas.dataset.picture` says how it is: missing = not known
   * yet, 'here', or 'none' = the screen shows its own. The last call for a canvas counts.
   */
  async show(canvas: HTMLCanvasElement, index?: number): Promise<void> {
    const turn = { entry: this.canvases.get(canvas)?.entry ?? null };
    this.canvases.set(canvas, turn);
    const over = (): boolean => this.canvases.get(canvas) !== turn;
    const entry = (index === undefined ? (await this.found)?.entry : this.song?.difficulties.find(d => d.entry.index === index)?.background) ?? null;
    if (over() || (entry && entry === turn.entry)) return;
    const bitmap = entry && (await this.decode(entry, PICTURE.large, () => !over()))?.bitmap;
    if (!over()) {
      turn.entry = bitmap ? entry : null;
      if (bitmap) draw(canvas, bitmap);
      else clear(canvas);
      canvas.dataset.picture = bitmap ? 'here' : 'none';
    }
    bitmap?.close();
  }

  /** One after another, for a large one takes over 100 MB meanwhile, and only while it is still `wanted`. */
  private decode(entry: ZipEntry, shape: Shape, wanted: () => boolean): Promise<Decoded | null> {
    return (this.decoding = this.decoding.then(() => (wanted() ? decode(entry, shape) : null)));
  }
}

function clear(canvas: HTMLCanvasElement): void {
  canvas.width = canvas.height = 0; // gives its memory back
}
function draw(canvas: HTMLCanvasElement, bitmap: ImageBitmap): void {
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d', { alpha: false })!.drawImage(bitmap, 0, 0); // on black, as in lazer
}
function dataUrl(bitmap: ImageBitmap): string {
  const canvas = document.createElement('canvas');
  draw(canvas, bitmap);
  bitmap.close();
  const url = canvas.toDataURL('image/jpeg', PICTURE.quality);
  clear(canvas);
  return url;
}

/** Null when the file is no picture, a damaged one, or too large. */
async function decode(entry: ZipEntry, shape: Shape): Promise<Decoded | null> {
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
