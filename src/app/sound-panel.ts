/** One panel for everything about sound: the volumes of this app, and how long PLAY waits for the earphones. */
import { PLAY, VOLUME, WAIT } from '../data/config';
import { TEXT } from '../data/text.ko';
import { $, el, press } from '../view/dom';
import { ICON, tile } from '../view/look';
import { Slider } from '../view/slider';
import { audio } from './audio';
import { stepWait } from './levels';
import { prefs, setPrefs, type Volume } from './prefs';

export class SoundPanel {
  private readonly root = $('sound');
  /** it hangs over the chart, whose lower part goes on; else it lies above the buttons of a screen that waits */
  hangs = false;
  private readonly rows: { v: Volume; slider: Slider; value: HTMLElement }[] = [];
  private readonly wait: Slider;
  private readonly waitValue = el('strong');

  constructor(private readonly on: { wait(): void }) {
    const levels = el('div', 'levels');
    this.root.append(el('div', 'shade'), levels);
    for (const v of ['master', 'music', 'effect'] as const) {
      const row = el('div', 'dial level');
      const value = el('strong');
      const slider = new Slider(TEXT[v], { min: 0, max: VOLUME.max, step: 1, get: () => prefs[v], set: n => this.setVolume(v, n) });
      row.append(this.named(TEXT[v], value), slider.root);
      levels.append(row);
      this.rows.push({ v, slider, value });
    }
    this.wait = new Slider(TEXT.wait, { ...WAIT, get: () => prefs.wait, set: ms => this.setWait(ms) });
    const step = (icon: string, d: 1 | -1): HTMLElement => {
      const b = el('button', 'step');
      b.innerHTML = icon;
      b.setAttribute('aria-label', `${TEXT.wait} ${d > 0 ? '+' : '−'}`);
      press(b, () => this.setWait(stepWait(prefs.wait, d)), { afterMs: PLAY.speed.repeatAfterMs, everyMs: () => PLAY.speed.repeatMs });
      return b;
    };
    const row = el('div', 'dial wait');
    row.append(this.named(TEXT.wait, this.waitValue), step(ICON.minus, -1), this.wait.root, step(ICON.plus, 1));
    levels.append(row);
    for (const b of document.querySelectorAll<HTMLElement>('.tile[data-sound]')) tile(b, '', TEXT.sound);
    this.refresh();
  }

  private named(name: string, value: HTMLElement): HTMLElement {
    const e = el('div', 'val');
    e.append(el('b', '', name), value);
    return e;
  }

  get open(): boolean {
    return this.root.classList.contains('on');
  }
  /** Opened on this screen; `top` = it hangs from this height of the page. */
  show(screen: HTMLElement, top: number | null): void {
    this.hangs = top !== null;
    this.root.classList.toggle('hangs', this.hangs);
    this.root.style.top = top === null ? '' : `${top}px`;
    // within the screen, so that it lies over all of it but the buttons at the bottom
    (this.hangs ? $('app') : screen).append(this.root);
    this.turn(true);
  }
  close(): void {
    if (this.open) this.turn(false);
  }
  private turn(on: boolean): void {
    this.root.classList.toggle('on', on);
    this.refresh();
  }

  private setVolume(v: Volume, n: number): void {
    setPrefs({ [v]: n });
    audio.setVolume(v);
    this.refresh();
  }
  private setWait(ms: number): void {
    setPrefs({ wait: ms });
    this.on.wait();
    this.refresh();
  }
  private refresh(): void {
    for (const { v, slider, value } of this.rows) {
      slider.show();
      value.textContent = String(prefs[v]);
    }
    this.wait.show();
    this.waitValue.replaceChildren(`${prefs.wait} `, el('small', '', 'ms'));
    for (const b of document.querySelectorAll('[data-sound]')) {
      const icon = prefs.master ? ICON.loud : ICON.mute;
      if (b.getAttribute('data-sound') !== (prefs.master ? 'loud' : 'mute')) (b.querySelector('.icon-of') ?? b).innerHTML = icon;
      b.setAttribute('data-sound', prefs.master ? 'loud' : 'mute');
      b.setAttribute('aria-expanded', String(this.open));
      b.classList.toggle('on', this.open);
    }
  }
}
