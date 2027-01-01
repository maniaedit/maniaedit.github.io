/** Settings of the app, kept when the browser allows it. Never part of a file. */
import type { Divisor } from '../core/time';
import { EDIT, PLAY, SAVE, VOLUME, WAIT } from '../data/config';
import { clamp } from '../view/edit-view';

export type Volume = keyof typeof VOLUME.start;

export interface Prefs extends Record<Volume, number> {
  /** the zoom at 1.00x */
  ppb: number;
  div: Divisor;
  /** PLAY with SV, or as EDIT shows it */
  sv: boolean;
  speed: number;
  /** ms the picture stands still at the start of PLAY */
  wait: number;
  tick: boolean;
}

const start: Prefs = { ppb: EDIT.zoom.start, div: EDIT.snap, sv: false, speed: PLAY.speed.start, wait: 0, tick: true, ...VOLUME.start };

/** From the kept text, whatever is in it. */
export function readPrefs(text: string | null): Prefs {
  try {
    const v = JSON.parse(text ?? '{}') as Partial<Prefs> & { offset?: unknown };
    const num = (x: unknown, lo: number, hi: number, or: number): number => (typeof x === 'number' && x >= lo && x <= hi ? x : or);
    // `offset` was the wait before it had a name of its own; its negative values moved the picture ahead
    const old = typeof v.offset === 'number' ? clamp(v.offset, WAIT.min, WAIT.max) || 0 : start.wait;
    return {
      ppb: num(v.ppb, EDIT.zoom.least, EDIT.zoom.max, start.ppb),
      div: EDIT.snaps.find(d => d === v.div) ?? start.div,
      sv: v.sv === true,
      speed: num(v.speed, PLAY.speed.min, PLAY.speed.max, start.speed),
      wait: num(v.wait, WAIT.min, WAIT.max, old),
      tick: v.tick !== false,
      master: num(v.master, 0, VOLUME.max, start.master),
      music: num(v.music, 0, VOLUME.max, start.music),
      effect: num(v.effect, 0, VOLUME.max, start.effect),
    };
  } catch {
    return { ...start };
  }
}

function kept(): string | null {
  try {
    return localStorage.getItem(SAVE.prefsKey);
  } catch {
    return null; // no storage here
  }
}
export const prefs: Prefs = readPrefs(kept());

export function setPrefs(change: Partial<Prefs>): void {
  Object.assign(prefs, change);
  prefs.wait = clamp(Math.round(prefs.wait), WAIT.min, WAIT.max);
  prefs.speed = clamp(Math.round(prefs.speed * 10) / 10, PLAY.speed.min, PLAY.speed.max);
  for (const k of ['master', 'music', 'effect'] as const) prefs[k] = clamp(Math.round(prefs[k]), 0, VOLUME.max);
  try {
    localStorage.setItem(SAVE.prefsKey, JSON.stringify(prefs));
  } catch { /* they last until the page is closed */ }
}
