import { describe, expect, it } from 'vitest';
import { PLAY, SOUND_OUT } from '../data/config';
import { dragged } from '../view/slider';
import { gainOf, limited, limiterCurve, Steady, stepWait } from './levels';
import { readPrefs } from './prefs';

/** as a WaveShaperNode reads its table */
function shaped(curve: Float32Array, x: number): number {
  const at = Math.min(curve.length - 1, Math.max(0, ((x + 1) / 2) * (curve.length - 1)));
  const i = Math.min(curve.length - 2, Math.floor(at));
  return curve[i]! + (curve[i + 1]! - curve[i]!) * (at - i);
}

describe('loudness', () => {
  it('counts a slider from silence to 1', () => expect([0, 50, 100, 140, -3].map(gainOf)).toEqual([0, 0.5, 1, 1, 0]));
  it('leaves the song alone as it is, and never clips the song with a tick on it', () => {
    for (const x of [0, 0.01, -0.3, SOUND_OUT.songGain]) expect(limited(x)).toBe(x);
    const both = SOUND_OUT.songGain + PLAY.tick.gain;
    expect(both).toBeGreaterThan(1);
    expect(limited(both)).toBeLessThan(1);
    expect(limited(-both)).toBe(-limited(both));
    for (let x = 0; x < 2.5; x += 0.01) expect(limited(x + 0.01)).toBeGreaterThan(limited(x));
  });
  it('has a table that says the same, with silence as exact silence', () => {
    const curve = limiterCurve();
    expect(shaped(curve, 0)).toBe(0);
    for (const x of [-2.4, -1.25, -0.7, -0.1, 0.0004, 0.35, 0.69, 0.71, 1, 1.25, 2.4]) expect(shaped(curve, x / SOUND_OUT.range)).toBeCloseTo(limited(x), 5);
  });
  it('keeps the phone awake with something that is heard by nobody', () => {
    const db = 20 * Math.log10(SOUND_OUT.awake.gain);
    expect(db).toBeLessThan(-72.25);
    expect(SOUND_OUT.awake.gain * 32768).toBeGreaterThan(1); // not zero in 16 bit
  });
});

describe('the wait', () => {
  it('steps by 5, first to the next 5, and stays inside', () => {
    expect([137, 140, 798].map(v => stepWait(v, 1))).toEqual([140, 145, 800]);
    expect([137, 140, 3, 0].map(v => stepWait(v, -1))).toEqual([135, 135, 0, 0]);
    expect(stepWait(800, 1)).toBe(800);
  });
  it('takes over the OFFSET of before: a positive one as it was, a negative one as none', () => {
    const wait = (v: object): number => readPrefs(JSON.stringify(v)).wait;
    expect([{ offset: 215 }, { offset: 137 }, { offset: -40 }, { offset: 0 }, {}, { offset: 'x' }].map(wait)).toEqual([215, 137, 0, 0, 0, 0]);
    expect(wait({ offset: 215, wait: 30 })).toBe(30);
    expect(wait({ offset: 215, wait: 9000 })).toBe(215);
    expect(Object.is(wait({ offset: -40 }), 0)).toBe(true);
  });
  it('believes a report only once it stands still', () => {
    const s = new Steady();
    const add = (at: number, ms: number): boolean => s.add(at, ms);
    expect([add(0, 0), add(50, 40), add(100, 240), add(200, 232), add(250, 240)]).toEqual([false, false, false, false, false]);
    expect(add(300, 240)).toBe(true);
    expect([add(350, 0), add(400, 180), add(700, 182)]).toEqual([false, false, true]);
  });
  it('takes a lasting 0 for an answer too: there is nothing to wait for', () => {
    const s = new Steady();
    expect([s.add(0, 0), s.add(150, 0), s.add(200, 0)]).toEqual([false, false, true]);
    expect([s.add(250, 9), s.add(300, 9), s.add(450, 9)]).toEqual([false, false, true]); // small, but not nothing
    expect([s.add(500, 0), s.add(700, 0)]).toEqual([false, true]);
  });
});

describe('kept settings', () => {
  it('start with all volumes up and without SV, whatever nonsense is kept', () => {
    for (const text of [null, '{', 'null', '[]', '{"master":-1,"music":"3","effect":101,"sv":1}'])
      expect(readPrefs(text)).toMatchObject({ master: 100, music: 100, effect: 100, sv: false, tick: true, wait: 0 });
    expect(readPrefs('{"master":0,"music":40,"effect":7,"sv":true}')).toMatchObject({ master: 0, music: 40, effect: 7, sv: true });
  });
});

describe('a slider', () => {
  const o = { min: 0, max: 100, step: 1 };
  it('goes along with the finger from where the value was', () => {
    expect(dragged(60, 0, 200, o)).toBe(60);
    expect(dragged(60, 6, 200, o)).toBe(60);
    expect(dragged(60, 26, 200, o)).toBe(70);
    expect(dragged(60, -26, 200, o)).toBe(50);
    expect(dragged(60, 400, 200, o)).toBe(100);
    expect(dragged(60, -400, 200, o)).toBe(0);
  });
  it('gives whole steps, also from a value between two', () => {
    expect(dragged(137, 7, 160, { min: 0, max: 800, step: 5 })).toBe(140);
    expect(dragged(137, 6, 160, { min: 0, max: 800, step: 5 })).toBe(137);
  });
});
