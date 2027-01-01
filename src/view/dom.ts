/** Small helpers for the page's elements. */
import { PLAY } from '../data/config';
export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export function el(tag: string, cls = '', text = ''): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** When the finger really touched (performance clock), not when the page got round to it. */
export function eventTime(e: Event): number {
  const n = performance.now();
  return e.timeStamp > 0 && e.timeStamp <= n && n - e.timeStamp < 5000 ? e.timeStamp : n;
}

/**
 * A button that acts when the finger lands, for the thumbs that tap fast (UNDO, snap, PLAY). The keyboard works too.
 * With `repeat`, it goes on while it is held. `act` is told when and where (x on the page, y from the top of the button)
 * it was pressed, and whether this is a repeat.
 */
export type Act = (at: number, x: number, again: boolean, y: number) => void;
export interface Repeat {
  afterMs: number;
  /** read after every step: it may rest longer somewhere */
  everyMs: () => number;
}
export function press(b: HTMLElement, act: Act, repeat?: Repeat): void {
  let id: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let x = NaN;
  let y = NaN;
  const again = (ms: number): void => {
    timer = setTimeout(() => {
      if (!b.offsetParent) return; // the screen changed under the finger
      act(performance.now(), x, true, y);
      again(repeat!.everyMs());
    }, ms);
  };
  const stop = (e: PointerEvent): void => {
    if (e.pointerId !== id) return;
    id = null;
    clearTimeout(timer);
    b.classList.remove('down');
  };
  b.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (id !== null || (b as HTMLButtonElement).disabled) return;
    id = e.pointerId;
    try {
      b.setPointerCapture(id);
    } catch { /* the finger is already gone */ }
    b.classList.add('down');
    x = e.clientX;
    y = e.clientY - b.getBoundingClientRect().top;
    act(eventTime(e), x, false, y);
    if (repeat) again(repeat.afterMs);
  });
  b.addEventListener('pointerup', stop);
  b.addEventListener('pointercancel', stop);
  b.addEventListener('click', e => {
    if (e.detail === 0) act(eventTime(e), NaN, false, NaN); // Enter or Space
  });
}
/** A button between others that are tapped fast: it acts when the finger lifts, if it is still there. `act` is told when and where it landed. */
export function pressAndLift(b: HTMLElement, act: Act): void {
  let down: { id: number; at: number; x: number; y: number } | null = null;
  b.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (down) return;
    down = { id: e.pointerId, at: eventTime(e), x: e.clientX, y: e.clientY - b.getBoundingClientRect().top };
    try {
      b.setPointerCapture(e.pointerId);
    } catch { /* the finger is already gone */ }
    b.classList.add('down');
  });
  for (const type of ['pointerup', 'pointercancel'] as const)
    b.addEventListener(type, e => {
      if (e.pointerId !== down?.id) return;
      const { at, x, y } = down;
      down = null;
      b.classList.remove('down');
      const r = b.getBoundingClientRect(); // empty if the screen changed under the finger
      if (type === 'pointerup' && e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom) act(at, x, false, y);
    });
  b.addEventListener('click', e => {
    if (e.detail === 0) act(eventTime(e), NaN, false, NaN);
  });
}

/** Where the last finger landed; and where, until when, a second tap counts for nothing. */
const last = { x: 0, y: 0 };
const guard = { x: 0, y: 0, until: 0, again: 0, end: 0, dead: -1 };
/** Something else has come up under the finger: the second tap of a double tap was meant for what was there before. */
export function guardDoubleTap(): void {
  Object.assign(guard, last, { until: performance.now() + PLAY.guardMs, again: 0 });
}
/** The same for a place where somebody may be tapping his way back: he is waited for until he rests, but not for ever. */
export function guardTaps({ restMs, mostMs }: { restMs: number; mostMs: number }): void {
  const now = performance.now();
  Object.assign(guard, last, { until: now + restMs, again: restMs, end: now + mostMs });
}
/** This touch has done what it was for: nothing under it gets it, nor the click that follows. */
export function swallow(e: PointerEvent): void {
  guard.dead = e.pointerId;
  e.preventDefault();
  e.stopImmediatePropagation();
}
export function watchDoubleTaps(): void {
  document.addEventListener('pointerdown', e => {
    Object.assign(last, { x: e.clientX, y: e.clientY });
    guard.dead = -1;
    if (eventTime(e) >= guard.until || Math.hypot(e.clientX - guard.x, e.clientY - guard.y) >= PLAY.guardPx) return;
    swallow(e);
    if (guard.again) guard.until = Math.min(eventTime(e) + guard.again, guard.end);
  }, true);
  document.addEventListener('click', e => {
    if (e.detail === 0 || (e as PointerEvent).pointerId !== guard.dead) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
}
