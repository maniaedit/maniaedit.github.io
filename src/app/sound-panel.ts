/** One panel for everything about sound: the volumes of this app, and how long PLAY waits for the earphones. */
import { PLAY, VOLUME, WAIT } from '../data/config';
import { TEXT } from '../data/text.ko';
import { $, el, press } from '../view/dom';
import { Slider } from '../view/slider';
import { audio } from './audio';
import { stepWait } from './levels';
import { prefs, setPrefs, type Volume } from './prefs';

const ICON = (wave: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z"/><path d="${wave}"/></svg>`;
const LOUD = ICON('M15 9a4.200 4.200 0 0 1 0 6M17.500 6.300a8 8 0 0 1 0 11.400');
const MUTE = ICON('M15.500 9.500l5 5M20.500 9.500l-5 5');

export class SoundPanel {
  private readonly root = $('sound');
  private readonly rows: { v: Volume; slider: Slider; value: HTMLElement }[] = [];
  private readonly wait: Slider;
  private readonly waitValue = el('strong');

  constructor(private readonly on: { wait(): void }) {
    for (const v of ['master', 'music', 'effect'] as const) {
      const row = el('div', 'level');
      const value = el('strong');
      const slider = new Slider(TEXT[v], { min: 0, max: VOLUME.max, step: 1, get: () => prefs[v], set: n => this.setVolume(v, n) });
      row.append(el('b', '', TEXT[v]), slider.root, value);
      this.root.append(row);
      this.rows.push({ v, slider, value });
    }
    this.wait = new Slider(TEXT.wait, { ...WAIT, get: () => prefs.wait, set: ms => this.setWait(ms) });
    const head = el('div', 'head');
    head.append(el('b', '', TEXT.wait), this.waitValue);
    const line = el('div', 'line');
    const step = (text: string, d: 1 | -1): HTMLElement => {
      const b = el('button', '', text);
      b.setAttribute('aria-label', `${TEXT.wait} ${text}`);
      press(b, () => this.setWait(stepWait(prefs.wait, d)), { afterMs: PLAY.speed.repeatAfterMs, everyMs: PLAY.speed.repeatMs });
      return b;
    };
    line.append(step('−', -1), this.wait.root, step('+', 1));
    this.root.append(head, line);
    this.show();
  }

  get open(): boolean {
    return this.root.classList.contains('on');
  }
  /** It hangs from this height of the page. */
  toggle(on: boolean, top = 0): void {
    if (on === this.open) return;
    this.root.classList.toggle('on', on);
    if (on) this.root.style.top = `${top}px`;
    this.show();
  }

  private setVolume(v: Volume, n: number): void {
    setPrefs({ [v]: n });
    audio.setVolume(v);
    this.show();
  }
  private setWait(ms: number): void {
    setPrefs({ wait: ms });
    this.on.wait();
    this.show();
  }
  show(): void {
    for (const { v, slider, value } of this.rows) {
      slider.show();
      value.textContent = String(prefs[v]);
    }
    this.wait.show();
    this.waitValue.textContent = `${prefs.wait} ms`;
    for (const b of document.querySelectorAll('[data-sound]')) {
      const icon = prefs.master ? LOUD : MUTE;
      if (b.getAttribute('data-sound') !== (prefs.master ? 'loud' : 'mute')) b.innerHTML = icon;
      b.setAttribute('data-sound', prefs.master ? 'loud' : 'mute');
      b.setAttribute('aria-expanded', String(this.open));
      b.classList.toggle('on', this.open);
    }
  }
}
