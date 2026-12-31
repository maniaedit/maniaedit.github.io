import { describe, expect, it } from 'vitest';
import { clockText, parseClock } from './notes';

describe('a typed time', () => {
  it('is read as mappers write it', () => {
    const cases: [string, number | null][] = [
      ['1:23.456', 83_456], ['01:23:456', 83_456], ['01:23:005', 83_005], ['1.23.456', 83_456], ['1 23 456', 83_456],
      ['83456', 83_456], ['0', 0], ['83.456', 83_456], ['83.5', 83_500], ['1:23.5', 83_500], ['1:23', 83_000], ['1.23', 83_000], ['1:2', 62_000],
      [' 1:23. ', 83_000], ['12:00.000', 720_000],
      ['', null], ['1:75', null], ['1:00:1000', null], ['1:2:3:4', null], ['-1', null], ['abc', null], ['1:2a', null],
    ];
    for (const [text, ms] of cases) expect([text, parseClock(text)]).toEqual([text, ms]);
  });
  it('reads back what is shown', () => {
    for (let i = 0; i < 2000; i++) {
      const ms = Math.floor(Math.random() * 1_200_000);
      expect(parseClock(clockText(ms))).toBe(ms);
    }
  });
});
