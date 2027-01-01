/** The controls of the settings screens: a line of text, a value with slider and steps, a row of key counts. */
import { stepOf } from '../app/settings';
import { OSU } from '../core/numbers';
import { EDIT, FORM } from '../data/config';
import { TEXT } from '../data/text.ko';
import { el, eventTime } from './dom';
import { ICON } from './look';
import { Rail } from './slider';

/** how much of the top of the scrolled part the slim head covers, see look.css */
const headOf = (box: Element): number => (box.querySelector('.cover') ? parseFloat(getComputedStyle(box).getPropertyValue('--slim')) : 0);

function button(cls = '', text = ''): HTMLButtonElement {
  const b = el('button', cls, text) as HTMLButtonElement;
  b.type = 'button';
  return b;
}

/** Puts a changed value back to that of the file. Pressed once more it takes that back, so a slip costs nothing. */
class Back {
  readonly button = button('undo');
  private readonly icon = el('span', 'icon-of');
  private again: (() => void) | null = null;
  private at = 0;

  /** `reset` returns how to take it back, or null when it was refused */
  constructor(reset: () => (() => void) | null, after: () => void) {
    this.button.append(this.icon);
    // the field keeps the keyboard
    this.button.addEventListener('pointerdown', e => e.preventDefault());
    this.button.addEventListener('click', () => {
      const now = performance.now();
      if (now - this.at < FORM.hold.afterMs) return; // a double tap is one
      this.at = now;
      const { again } = this;
      this.again = null;
      if (again) again();
      else this.again = reset();
      after();
    });
  }
  /** The value was changed by hand: there is nothing to take back any more. */
  forget(): void {
    this.again = null;
  }
  show(changed: boolean): void {
    if (changed) this.again = null;
    const { button: b, again } = this;
    const on = changed || again !== null;
    b.classList.toggle('on', on);
    b.disabled = !on;
    this.icon.innerHTML = changed ? ICON.undo : ICON.redo;
    if (on) b.setAttribute('aria-label', changed ? TEXT.toFile : TEXT.again);
    else b.removeAttribute('aria-label');
  }
}

export interface TextSource {
  get(): { text: string; changed: boolean; mixed: boolean };
  /** The field was entered: a text that is refused later brings back the value of now. */
  begin(): void;
  /** Words for why it is not taken, else null. */
  set(text: string): string | null;
  /** Returns how to take it back, or the words for why it cannot be done. */
  reset(): (() => void) | string;
  /** characters the field does not take at all */
  strip?(text: string): string;
}

/** Brings the field that is written in into view; of a text of many lines, the line that is written in. */
export function showWritten(at: Element | null): void {
  if (at instanceof HTMLInputElement) at.closest('.field')?.scrollIntoView({ block: 'nearest' });
  const box = at?.closest('.scroll');
  if (!(at instanceof HTMLTextAreaElement) || !box) return;
  // The page is never told where the caret is, so the text before it is laid out once more.
  const { font, padding, border, overflowWrap } = getComputedStyle(at);
  const copy = el('div', '', at.value.slice(0, at.selectionEnd) + '|');
  Object.assign(copy.style, { font, padding, border, overflowWrap, width: `${at.offsetWidth}px`, position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap' });
  at.after(copy);
  const bottom = at.getBoundingClientRect().top + copy.offsetHeight + parseFloat(getComputedStyle(at.closest('.field')!).scrollMarginBottom);
  const line = parseFloat(getComputedStyle(copy).lineHeight) + 2 * parseFloat(getComputedStyle(copy).paddingTop);
  copy.remove();
  const seen = box.getBoundingClientRect();
  const top = seen.top + headOf(box);
  if (bottom > seen.bottom) box.scrollTop += bottom - seen.bottom;
  else if (bottom - line < top) box.scrollTop -= top - bottom + line;
}

export class TextField {
  readonly root = el('div', 'field');
  readonly input: HTMLInputElement | HTMLTextAreaElement;
  private readonly mark = el('em');
  private readonly problem = el('i');
  private readonly back: Back;
  private wrong: string | null = null;

  constructor(label: string, private readonly from: TextSource, private readonly after: () => void, o: {
    mode?: string;
    /** whether a tap into the field selects all of it, so that typing replaces it */
    select?: () => boolean;
    beside?: HTMLElement;
    /** as many lines as the text needs. It still is one line in the file. */
    lines?: boolean;
  } = {}) {
    const input = (this.input = el(o.lines ? 'textarea' : 'input') as HTMLInputElement | HTMLTextAreaElement);
    if (input instanceof HTMLInputElement) input.type = 'text';
    else input.rows = 1;
    Object.assign(input, { autocomplete: 'off', autocapitalize: 'off', spellcheck: false, enterKeyHint: 'done', inputMode: o.mode ?? '' });
    input.setAttribute('autocorrect', 'off');
    input.setAttribute('aria-label', label);
    this.problem.setAttribute('role', 'status');
    this.back = new Back(() => {
      const undo = from.reset();
      if (typeof undo === 'string') {
        this.wrong = undo;
        return null;
      }
      this.wrong = null;
      return undo;
    }, () => {
      if (this.wrong === null) this.input.value = this.from.get().text;
      this.done();
    });
    const head = el('div', 'head');
    head.append(el('b', '', label), this.mark, this.problem);
    const box = el('div', 'box');
    box.append(input, this.back.button);
    const line = el('div', 'line');
    line.append(box, ...(o.beside ? [o.beside] : []));
    this.root.append(head, line);

    input.addEventListener('focus', () => {
      from.begin();
      if (o.select?.()) input.select();
    });
    if (o.lines) input.addEventListener('beforeinput', e => {
      if (!/^insert(LineBreak|Paragraph)$/.test((e as InputEvent).inputType)) return;
      e.preventDefault();
      input.blur(); // keyboards that send no key for it
    });
    input.addEventListener('input', e => {
      if ((e as InputEvent).isComposing !== true) this.strip();
      this.typed();
    });
    input.addEventListener('compositionend', () => {
      if (this.strip()) this.typed();
    });
    input.addEventListener('keydown', e => {
      if ((e as KeyboardEvent).key !== 'Enter' || (e as KeyboardEvent).isComposing) return;
      e.preventDefault();
      input.blur();
    });
    // A refused text stays, marked, so that it can be mended. A taken one is shown as it will be written.
    input.addEventListener('blur', () => {
      if (this.wrong === null) this.show();
    });
  }

  /** As high as its text, once it is on the screen. */
  fit(): void {
    const { input } = this;
    if (!(input instanceof HTMLTextAreaElement) || !input.offsetParent) return;
    input.style.height = '0';
    input.style.height = `${input.scrollHeight + input.offsetHeight - input.clientHeight}px`;
  }
  private strip(): boolean {
    const { input, from } = this;
    const strip = (text: string): string => (from.strip?.(text) ?? text).replace(/[\r\n]+/g, ' ');
    const left = strip(input.value);
    if (left === input.value) return false;
    const at = strip(input.value.slice(0, input.selectionStart ?? input.value.length)).length;
    input.value = left;
    input.setSelectionRange(at, at);
    return true;
  }
  private typed(): void {
    this.back.forget();
    this.wrong = this.from.set(this.input.value);
    this.done();
    if (this.input instanceof HTMLTextAreaElement) showWritten(this.input);
  }
  private done(): void {
    this.marks();
    this.after();
  }
  private marks(): void {
    const { changed, mixed } = this.from.get();
    this.root.classList.toggle('changed', changed);
    this.root.classList.toggle('wrong', this.wrong !== null);
    this.mark.textContent = mixed && !changed ? TEXT.mixed : '';
    this.problem.textContent = this.wrong ?? '';
    this.back.show(changed || this.wrong !== null);
    this.fit(); // the button took or gave some width
  }
  show(): void {
    this.wrong = null;
    this.input.value = this.from.get().text;
    this.marks();
  }
}

export interface NumberSource {
  get(): { value: number; original: number; changed: boolean };
  set(value: number): void;
  reset(): void;
}
export const oneDigit = (v: number): string => (Number.isInteger(Math.round(v * 1e6) / 1e5) ? v.toFixed(1) : String(v));

export class NumberField {
  readonly root = el('div', 'dial number');
  private readonly value = el('strong');
  private readonly track = el('div', 'track');
  private readonly rail = new Rail(true);
  private readonly back: Back;

  constructor(label: string, private readonly from: NumberSource, private readonly after: () => void) {
    this.back = new Back(() => {
      const { value } = from.get();
      from.reset();
      return () => from.set(value);
    }, () => this.done());
    // all of the value is the way back, once it was changed
    this.back.button.classList.add('val');
    this.back.button.prepend(el('b', '', label), this.value);
    const minus = button('step');
    const plus = button('step');
    minus.innerHTML = ICON.minus;
    plus.innerHTML = ICON.plus;
    minus.setAttribute('aria-label', `${label} −`);
    plus.setAttribute('aria-label', `${label} +`);
    this.steps(minus, -1);
    this.steps(plus, 1);
    this.track.append(this.rail.root);
    this.slide();
    this.root.append(this.back.button, minus, this.track, plus);
  }

  private set(value: number): void {
    if (value === this.from.get().value) return;
    this.back.forget();
    this.from.set(value);
    this.done();
  }
  private done(): void {
    this.show();
    this.after();
  }
  show(): void {
    const { value, original, changed } = this.from.get();
    this.value.textContent = oneDigit(value);
    this.value.classList.toggle('long', this.value.textContent.length > 3);
    this.root.classList.toggle('changed', changed);
    this.back.show(changed);
    const at = (v: number): number => Math.min(OSU.maxDifficulty, Math.max(0, v)) / OSU.maxDifficulty;
    this.rail.show(at(value), at(original));
  }

  /** One step when a finger is lifted where it landed, also after a short smear; from half to half while it is held. */
  private steps(b: HTMLButtonElement, direction: 1 | -1): void {
    const { afterMs, everyMs, grid } = FORM.hold;
    interface Press { x: number; y: number; t: number; far: number; held: boolean; timer?: ReturnType<typeof setTimeout> }
    /** each thumb by itself: they may tap in turns, one landing before the other is up */
    const presses = new Map<number, Press>();
    const drop = (id: number): Press | undefined => {
      const p = presses.get(id);
      clearTimeout(p?.timer);
      presses.delete(id);
      b.classList.toggle('down', presses.size > 0);
      return p;
    };
    const hold = (id: number, p: Press, ms: number): void => {
      p.timer = setTimeout(() => {
        if (!b.offsetParent || (!p.held && p.far >= FORM.slopPx)) return void drop(id);
        p.held = true;
        const at = this.from.get().value / grid;
        const half = direction > 0 ? Math.floor(at + 1e-6) + 1 : Math.ceil(at - 1e-6) - 1;
        this.set(Math.min(OSU.maxDifficulty, Math.max(0, half * grid)));
        hold(id, p, everyMs);
      }, ms);
    };
    b.addEventListener('pointerdown', e => {
      drop(e.pointerId);
      const p: Press = { x: e.clientX, y: e.clientY, t: eventTime(e), far: 0, held: false };
      presses.set(e.pointerId, p);
      try {
        b.setPointerCapture(e.pointerId);
      } catch { /* the finger is already gone */ }
      b.classList.add('down');
      hold(e.pointerId, p, afterMs);
    });
    b.addEventListener('pointermove', e => {
      const p = presses.get(e.pointerId);
      if (!p || p.held) return;
      p.far = Math.max(p.far, Math.hypot(e.clientX - p.x, e.clientY - p.y));
      if (p.far >= EDIT.confirmPx) drop(e.pointerId);
    });
    // not the click: the browser sends none for two fingers at once, nor for a smeared one
    b.addEventListener('pointerup', e => {
      const p = drop(e.pointerId);
      if (p && !p.held && (p.far < FORM.slopPx || eventTime(e) - p.t <= EDIT.confirmMs)) this.set(stepOf(this.from.get().value, direction));
    });
    b.addEventListener('pointercancel', e => drop(e.pointerId));
    b.addEventListener('click', e => {
      if (e.detail === 0) this.set(stepOf(this.from.get().value, direction)); // Enter or Space
    });
  }

  /**
   * The value goes along with the finger, wherever on the slider it landed: a touch alone moves nothing, and back where
   * it landed is the value from before. A thumb that scrolls moves in an arc and may begin flat: as soon as it is
   * further down (or up) than sideways, the value from before is back and the fields scroll.
   */
  private slide(): void {
    const { track } = this;
    const { slopPx, flat, surePx } = FORM;
    let finger: { id: number; x: number; y: number; start: number; own: boolean; drags: boolean; far: number } | null = null;
    /**
     * The finger that has turned out to scroll, `after` so many px. The browser only sees to it when it went up or down
     * from the start, and then takes the pointer away.
     */
    let passing: { id: number; y: number; after: number; box: Element; top: number } | null = null;
    const putBack = ({ start, own }: NonNullable<typeof finger>): void => {
      if (this.from.get().value === start) return;
      if (own) this.from.set(start);
      else this.from.reset(); // may lie between two steps
      this.done();
    };
    track.addEventListener('pointerdown', e => {
      if (finger !== null) return;
      const { value: start, changed: own } = this.from.get();
      finger = { id: e.pointerId, x: e.clientX, y: e.clientY, start, own, drags: false, far: 0 };
    });
    track.addEventListener('pointermove', e => {
      if (e.pointerId === passing?.id) {
        if (Math.abs(e.clientY - passing.y) >= passing.after) Object.assign(passing, passing.after && { y: e.clientY, after: 0 });
        if (!passing.after) passing.box.scrollTop = passing.top + passing.y - e.clientY;
      }
      if (e.pointerId !== finger?.id) return;
      const dx = e.clientX - finger.x;
      const [across, along] = [Math.abs(dx), Math.abs(e.clientY - finger.y)];
      if (!finger.drags && Math.hypot(across, along) < slopPx) return;
      finger.far = Math.max(finger.far, across);
      if (along > across && (finger.far < surePx || along > surePx)) {
        const box = track.closest('.scroll');
        if (finger.drags) putBack(finger);
        if (box) passing = { id: finger.id, y: e.clientY, after: finger.drags ? 0 : surePx, box, top: box.scrollTop };
        finger = null;
        track.classList.remove('down');
        return;
      }
      if (!finger.drags && (across < slopPx || across < flat * along)) return;
      finger.drags = true;
      track.classList.add('down');
      if (across <= slopPx) return putBack(finger);
      const v = finger.start + ((dx - Math.sign(dx) * slopPx) / track.clientWidth) * OSU.maxDifficulty;
      this.set(Math.min(OSU.maxDifficulty, Math.max(0, Math.round(v * OSU.difficultySteps) / OSU.difficultySteps)));
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId === passing?.id) passing = null;
      if (e.pointerId !== finger?.id) return;
      if (e.type === 'pointercancel' && finger.drags) putBack(finger);
      finger = null;
      track.classList.remove('down');
    };
    track.addEventListener('pointerup', end);
    track.addEventListener('pointercancel', end);
  }
}

/** One row of chips, 4K to 10K. The one of the file (or of the source) is underlined, so a tap on it is the way back. */
export class KeyChips {
  readonly root = el('div', 'field keys');
  private readonly note = el('em');
  private readonly chips: HTMLButtonElement[] = [];

  constructor(label: string, choose: (keys: number) => void) {
    const head = el('div', 'head');
    head.append(el('b', '', label), this.note);
    const cells = el('div', 'cells');
    const { min, max } = OSU.editableKeys;
    for (let k = min; k <= max; k++) {
      const b = button('', String(k));
      b.setAttribute('aria-label', `${k}K`);
      b.addEventListener('click', () => choose(k));
      this.chips.push(b);
      cells.append(b);
    }
    this.root.append(head, cells);
  }
  /** `original` = the underlined one, null = none has it. `why` they cannot be used: only a lock shows it. Or else a `note` */
  show(value: number, original: number | null, why = '', note = ''): void {
    this.note.innerHTML = why ? ICON.lock : '';
    if (why) {
      this.note.setAttribute('role', 'img');
      this.note.setAttribute('aria-label', why);
    } else this.note.textContent = note;
    this.root.classList.toggle('changed', original !== null && value !== original);
    this.chips.forEach((b, i) => {
      const k = OSU.editableKeys.min + i;
      b.disabled = why !== '';
      b.classList.toggle('on', k === value);
      b.classList.toggle('file', k === original);
      b.setAttribute('aria-pressed', String(k === value));
    });
  }
}
