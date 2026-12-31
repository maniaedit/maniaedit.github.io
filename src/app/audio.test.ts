import { describe, expect, it } from 'vitest';
import { soundType } from './audio';

/** the first frame of an MPEG-1 layer III stream, stereo, with these words at these places behind its header */
function frame(at: number, words: Record<number, string | number>, head = [0xff, 0xfb, 0xb0, 0x44]): Uint8Array {
  const b = new Uint8Array(1200);
  b.set(head, at);
  for (const [place, word] of Object.entries(words))
    b.set(typeof word === 'number' ? [word] : [...word].map(c => c.charCodeAt(0)), at + 4 + Number(place));
  return b;
}
const flags = 0x0f; // frames, bytes, table, quality: 112 bytes

describe('soundType', () => {
  it('tells whether an mp3 says how much silence its encoder put in front', () => {
    expect(soundType(frame(0, {}))).toBe('mp3 no-header');
    expect(soundType(frame(0, { 32: 'Info', 39: flags, 152: 'LAME3.100' }))).toBe('mp3 gapless');
    expect(soundType(frame(0, { 32: 'Xing', 39: flags }))).toBe('mp3 xing');
    expect(soundType(frame(0, { 32: 'VBRI' }))).toBe('mp3 vbri');
    expect(soundType(frame(0, { 17: 'Info', 24: 0, 25: 'Lavf' }, [0xff, 0xfb, 0xb0, 0xc4]))).toBe('mp3 gapless'); // mono, no optional fields
  });
  it('looks behind an ID3 tag', () => {
    const b = frame(310, { 32: 'Info', 39: flags, 152: 'LAME3.100' });
    b.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 2, 44]); // 2 * 128 + 44 = 300 bytes
    expect(soundType(b)).toBe('mp3+id3 gapless');
    b[310 + 4 + 32] = 0;
    expect(soundType(b)).toBe('mp3+id3 no-header');
  });
  it('knows the others by content', () => {
    const of = (s: string): Uint8Array => Uint8Array.from({ length: 64 }, (_, i) => s.charCodeAt(i) || 0);
    expect(['OggS', `OggS${'.'.repeat(24)}OpusHead`, 'RIFF', 'fLaC', '....ftyp', 'text'].map(s => soundType(of(s)))).toEqual(['ogg', 'opus', 'wav', 'flac', 'mp4', '?']);
    expect(soundType(new Uint8Array(0))).toBe('?');
  });
});
