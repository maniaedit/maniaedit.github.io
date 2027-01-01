import { describe, expect, it } from 'vitest';
import { PICTURE } from '../data/config';
import { fit, type ImageFile, imageFile } from './image-file';

const be = (n: number, size: number): number[] => Array.from({ length: size }, (_, i) => (n / 256 ** (size - 1 - i)) & 255);
const le = (n: number, size: number): number[] => be(n, size).reverse();
const text = (s: string): number[] => [...s].map(c => c.charCodeAt(0));
const chunk = (name: string, data: number[]): number[] => [...be(data.length, 4), ...text(name), ...data, 0, 0, 0, 0];
const png = (w: number, h: number, ...more: number[][]): number[] => [0x89, ...text('PNG\r\n\x1a\n'), ...chunk('IHDR', [...be(w, 4), ...be(h, 4), 8, 2, 0, 0, 0]), ...more.flat(), ...chunk('IDAT', [1, 2, 3])];
const segment = (marker: number, data: number[]): number[] => [0xff, marker, ...be(data.length + 2, 2), ...data];
const frame = (marker: number, w: number, h: number): number[] => segment(marker, [8, ...be(h, 2), ...be(w, 2), 3]);
const jpeg = (...parts: number[][]): number[] => [0xff, 0xd8, ...parts.flat(), 0xff, 0xda, 0, 2];
const webp = (kind: string, data: number[]): number[] => [...text('RIFF'), ...le(99, 4), ...text(`WEBP${kind}`), ...le(data.length, 4), ...data];

const read = (bytes: number[]): ImageFile | null => imageFile(Uint8Array.from(bytes));
const size = (bytes: number[]): string | null => {
  const f = read(bytes);
  return f && `${f.type} ${f.width}x${f.height}`;
};
const whole = (f: ImageFile | null): number[] => f!.parts.flatMap(p => [...p]);

describe('the head of a picture', () => {
  it('says kind and size', () => {
    expect(size(png(1920, 1080))).toBe('png 1920x1080');
    expect(size(jpeg(segment(0xe0, text('JFIF')), segment(0xc4, [1, 2, 3]), frame(0xc0, 1366, 768)))).toBe('jpeg 1366x768');
    expect(size(jpeg([0xff, 0xff], frame(0xc2, 640, 480)))).toBe('jpeg 640x480');
    expect(size(webp('VP8 ', [0, 0, 0, 0x9d, 1, 0x2a, ...le(800, 2), ...le(600, 2)]))).toBe('webp 800x600');
    expect(size(webp('VP8L', [0x2f, ...le(799 + 599 * 2 ** 14, 4)]))).toBe('webp 800x600');
    expect(size(webp('VP8X', [0, 0, 0, 0, ...le(799, 3), ...le(599, 3)]))).toBe('webp 800x600');
    expect(size([...text('GIF89a'), ...le(30, 2), ...le(20, 2)])).toBe('gif 30x20');
    expect(size([...text('BM'), ...le(0, 12), ...le(40, 4), ...le(30, 4), ...le(2 ** 32 - 20, 4)])).toBe('bmp 30x20');
    expect(size([...text('BM'), ...le(0, 12), ...le(12, 4), ...le(30, 2), ...le(20, 2)])).toBe('bmp 30x20');
  });
  it('is null for anything else, however short', () => {
    for (const all of [png(8, 8), jpeg(frame(0xc0, 8, 8)), webp('VP8X', [0, 0, 0, 0, 7, 0, 0, 7, 0, 0])])
      for (let n = 0; n < 11; n++) expect(read(all.slice(0, n))).toBeNull();
    for (const other of [text('nothing like a picture'), text('\0\0\0\x18ftypmp42 and so on'), webp('ALPH', [0, 0, 0, 0, 0, 0]), jpeg([1, 2, 3]), jpeg()]) expect(read(other)).toBeNull();
  });
  it('refuses what would take all memory, before it is decoded', () => {
    expect(size(png(7680, 4320))).toBe('png 7680x4320');
    expect(read(png(PICTURE.maxSide + 1, 1))).toBeNull();
    expect(read(png(10_000, 10_000))).toBeNull();
    expect(read(png(0, 5))).toBeNull();
  });
  it('leaves out only the note about how the camera was held', () => {
    const exif = segment(0xe1, [...text('Exif'), 0, 0, 1, 2, 3]);
    const other = segment(0xe1, text('http://ns.adobe.com/xap'));
    expect(whole(read(jpeg(exif, other, frame(0xc0, 9, 7))))).toEqual(jpeg(other, frame(0xc0, 9, 7)));
    expect(whole(read(png(9, 7, chunk('eXIf', [1, 2]), chunk('gAMA', [3]))))).toEqual(png(9, 7, chunk('gAMA', [3])));
    expect(whole(read(png(9, 7)))).toEqual(png(9, 7));
  });
});

describe('the part of a picture that is taken', () => {
  it('cover: as it is, no wider than allowed, never enlarged; of a tall one the middle', () => {
    expect(fit({ width: 1920, height: 1080 }, PICTURE.cover)).toEqual({ x: 0, y: 0, w: 1920, h: 1080, width: 1080, height: 608 });
    expect(fit({ width: 800, height: 450 }, PICTURE.cover)).toMatchObject({ w: 800, width: 800, height: 450 });
    expect(fit({ width: 1080, height: 1920 }, PICTURE.cover)).toMatchObject({ x: 0, y: 528, w: 1080, h: 864, width: 1080 });
    expect(fit({ width: 4800, height: 1000 }, PICTURE.cover)).toMatchObject({ x: 1200, w: 2400, h: 1000, width: 1080, height: 450 });
  });
  it('small: 16:9 as it is', () => {
    expect(fit({ width: 1920, height: 1080 }, PICTURE.small)).toEqual({ x: 0, y: 0, w: 1920, h: 1080, width: 640, height: 360 });
    expect(fit({ width: 100, height: 400 }, PICTURE.small)).toEqual({ x: 0, y: 150, w: 100, h: 100, width: 100, height: 100 });
  });
  it('is never nothing', () => {
    for (const [width, height] of [[1, 1], [16_384, 1], [1, 16_384]] as const)
      for (const shape of [PICTURE.cover, PICTURE.small]) {
        const f = fit({ width, height }, shape);
        expect(Math.min(f.w, f.h, f.width, f.height)).toBeGreaterThan(0);
        expect([f.x + f.w <= width, f.y + f.h <= height]).toEqual([true, true]);
      }
  });
});
