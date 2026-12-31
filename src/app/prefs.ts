/** Settings of the app, kept when the browser allows it. Never part of a file. */
import type { Divisor } from '../core/time';
import { EDIT, PLAY, SAVE } from '../data/config';
import { clamp } from '../view/edit-view';

export interface Prefs {
  ppb: number;
  div: Divisor;
  speed: number;
  offset: number;
  tick: boolean;
}

const start: Prefs = { ppb: EDIT.zoom.start, div: EDIT.snap, speed: PLAY.speed.start, offset: 0, tick: true };

function read(): Prefs {
  try {
    const v = JSON.parse(localStorage.getItem(SAVE.prefsKey) ?? '{}') as Partial<Prefs>;
    const num = (x: unknown, lo: number, hi: number, or: number): number => (typeof x === 'number' && x >= lo && x <= hi ? x : or);
    return {
      ppb: num(v.ppb, EDIT.zoom.min, EDIT.zoom.max, start.ppb),
      div: EDIT.snaps.find(d => d === v.div) ?? start.div,
      speed: num(v.speed, PLAY.speed.min, PLAY.speed.max, start.speed),
      offset: num(v.offset, PLAY.offset.min, PLAY.offset.max, start.offset),
      tick: v.tick !== false,
    };
  } catch {
    return { ...start }; // no storage here
  }
}

export const prefs: Prefs = read();

export function setPrefs(change: Partial<Prefs>): void {
  Object.assign(prefs, change);
  prefs.offset = clamp(prefs.offset, PLAY.offset.min, PLAY.offset.max);
  prefs.speed = clamp(Math.round(prefs.speed * 10) / 10, PLAY.speed.min, PLAY.speed.max);
  try {
    localStorage.setItem(SAVE.prefsKey, JSON.stringify(prefs));
  } catch { /* they last until the page is closed */ }
}
