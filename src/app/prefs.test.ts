import { afterEach, expect, it, vi } from 'vitest';
import { EDIT } from '../data/config';
import { readPrefs, setPrefs } from './prefs';

afterEach(() => vi.unstubAllGlobals());

it('keeps every zoom that can be set at any rate, and no rate', () => {
  let kept = '';
  vi.stubGlobal('localStorage', { setItem: (_: string, text: string) => (kept = text), getItem: () => kept });
  for (const base of [150.5, EDIT.zoom.least, EDIT.zoom.max]) {
    setPrefs({ ppb: base });
    expect(readPrefs(kept).ppb).toBe(base);
  }
  expect(readPrefs('{"ppb":11}').ppb).toBe(EDIT.zoom.start);
  expect(Object.keys(JSON.parse(kept) as object)).not.toContain('rate');
});
