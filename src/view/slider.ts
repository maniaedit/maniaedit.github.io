/** A slider for places that do not scroll. The value goes along with the finger; a touch alone moves nothing. */
import { SLIDER } from '../data/config';
import { clamp } from './edit-view';
import { el } from './dom';

/** The value after a finger that landed on `start` has gone dx px, on a slider of so many px. */
export function dragged(start: number, dx: number, width: number, o: { min: number; max: number; step: number }): number {
  const past = dx - Math.sign(dx) * SLIDER.slopPx; // the first px only showed that it is a drag
  if (past * dx <= 0) return start;
  const v = start + (past / width) * (o.max - o.min);
  return clamp(Math.round(v / o.step) * o.step, o.min, o.max);
}

/** What a slider looks like: the way so far, the knob, and a dot where the value of the file is. It answers to nothing. */
export class Rail {
  readonly root = el('span', 'rail');
  constructor(dot = false) {
    this.root.append(el('i'), ...(dot ? [el('u')] : []), el('b'));
  }
  /** shares of the whole way, 0 to 1 */
  show(value: number, dot = 0): void {
    this.root.style.setProperty('--at', String(value));
    this.root.style.setProperty('--dot', String(dot));
  }
}

export class Slider {
  readonly root = el('div', 'track');
  private readonly rail = new Rail();

  constructor(label: string, private readonly o: { min: number; max: number; step: number; get(): number; set(v: number): void }) {
    const { root } = this;
    root.append(this.rail.root);
    root.tabIndex = 0;
    root.setAttribute('role', 'slider');
    root.setAttribute('aria-label', label);
    root.setAttribute('aria-valuemin', String(o.min));
    root.setAttribute('aria-valuemax', String(o.max));
    let finger: { id: number; x: number; y: number; start: number; drags: boolean } | null = null;
    root.addEventListener('pointerdown', e => {
      if (finger) return;
      finger = { id: e.pointerId, x: e.clientX, y: e.clientY, start: o.get(), drags: false };
      try {
        root.setPointerCapture(e.pointerId);
      } catch { /* the finger is already gone */ }
    });
    root.addEventListener('pointermove', e => {
      if (e.pointerId !== finger?.id) return;
      const dx = e.clientX - finger.x;
      if (!finger.drags) {
        const [across, along] = [Math.abs(dx), Math.abs(e.clientY - finger.y)];
        if (Math.max(across, along) < SLIDER.slopPx) return;
        if (across <= along * SLIDER.flat) return void (finger = null); // up or down: not meant for a slider
        finger.drags = true;
        root.classList.add('down');
      }
      const v = dragged(finger.start, dx, root.clientWidth, o);
      if (v !== o.get()) o.set(v);
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== finger?.id) return;
      if (e.type === 'pointercancel' && finger.drags) o.set(finger.start);
      finger = null;
      root.classList.remove('down');
    };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);
    root.addEventListener('keydown', e => {
      const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[(e as KeyboardEvent).key];
      if (d) o.set(clamp(o.get() + d * o.step, o.min, o.max));
    });
  }
  show(): void {
    const v = this.o.get();
    this.rail.show((v - this.o.min) / (this.o.max - this.o.min));
    this.root.setAttribute('aria-valuenow', String(v));
  }
}
