import { describe, expect, it } from 'vitest';
import { starColour } from '../core/stars';
import { COLOR, LOOK } from '../data/config';
import { drawnCover } from './cover';
import { rated, ratedField } from './look';

const svg = (song: string): string => decodeURIComponent(drawnCover(song).replace(/^data:image\/svg\+xml,/, ''));
const light = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [x, y] = [light(a), light(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

describe('the drawn cover of a song without a picture', () => {
  it('is the same every time for a song, and another one for another', () => {
    expect(drawnCover('a.osz|100')).toBe(drawnCover('a.osz|100'));
    const many = Array.from({ length: 60 }, (_, i) => drawnCover(`song ${i}.osz|${1000 + i}`));
    expect(new Set(many).size).toBe(60);
  });
  it('is only notes, in the colours of the lanes: no words, nothing from elsewhere', () => {
    for (const song of ['', 'a.osz|100', '곡.osz|7', "it's (1).osz|7"]) {
      const text = svg(song);
      expect(text).not.toMatch(/<text|href|NaN|undefined|http(?!:\/\/www\.w3\.org\/2000\/svg)/);
      expect([...text.matchAll(/stop-color="(#\w+)"/g)].every(m => (COLOR.lanes as readonly string[]).includes(m[1]!))).toBe(true);
      expect(text.match(/<path/g)!.length).toBeGreaterThan(60);
      // goes into url("…")
      expect(/["'\s\\]/.test(drawnCover(song))).toBe(false);
    }
  });
});

describe('a star rating', () => {
  const grounds = ['#0d0d12', '#000000'];
  it('is its colour on the dark ground, and from 6.5 on light on a field of it', () => {
    expect(rated(6.49)).toEqual({ color: starColour(6.49).background, background: '' });
    expect(rated(6.5)).toEqual({ color: starColour(6.5).text, background: starColour(6.5).background });
  });
  it('can be read, large and bold, wherever it is', () => {
    for (let stars = 0.1; stars < 14; stars += 0.05) {
      const { color, background } = rated(stars);
      for (const ground of background ? [background] : grounds) expect(contrast(color, ground), `${stars}`).toBeGreaterThanOrEqual(3);
      const field = ratedField(stars);
      expect(contrast(field.color === LOOK.starInk ? '#000000' : field.color, field.background), `${stars}`).toBeGreaterThanOrEqual(3);
    }
  });
});
