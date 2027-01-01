/** The rows of the first screen and of the list. Each is made once and then only changed: they stay under the finger. */
import { starText } from '../core/stars';
import { lastNoteTime } from '../core/time';
import type { Difficulty } from '../core/zip';
import { OPEN_ERROR, TEXT } from '../data/text.ko';
import { el } from '../view/dom';
import { ICON, rated } from '../view/look';
import { bpmRange, clockText } from './notes';
import type { Song } from './song';
import type { Kept } from './store';

/** "1,742 notes · 2:08 · BPM 182"; of another mode only the last. Broken between two facts, never within one. */
export function factsOf(song: Song, index: number): string {
  const { chart } = song.difficulties.find(d => d.entry.index === index)!.doc!;
  const notes = song.notesOf(index);
  const last = lastNoteTime(notes) ?? 0;
  return [
    ...(song.isMania(index) ? [`${notes.length.toLocaleString('en-US')}\u00a0${TEXT.notes}`, clockText(last, 0)] : []),
    `BPM\u00a0${bpmRange(chart.points, last).text || '?'}`,
  ].join('\u00a0· ');
}

const say = (e: HTMLElement, text: string): void => {
  if (e.textContent !== text) e.textContent = text;
};

/** The first of them is the cover of the screen, see look.css. */
export class KeptRow {
  readonly root = el('div', 'item song');
  private readonly title = el('b');
  private readonly artist = el('span', 'artist');
  private readonly when = el('small');
  readonly art = el('span', 'pic');
  /** the record it shows now */
  kept!: Kept;
  /** the small picture, or the drawn one */
  url = '';

  constructor(open: (k: Kept) => void) {
    const b = el('button', 'open') as HTMLButtonElement;
    b.type = 'button';
    const words = el('span', 'words');
    const sub = el('span', 'sub');
    sub.append(this.artist, this.when);
    words.append(this.title, sub);
    b.append(this.art, words);
    b.addEventListener('click', () => open(this.kept));
    this.root.append(b);
  }
  show(k: Kept, place: number): void {
    this.kept = k;
    const at = new Date(Math.max(k.openedAt, k.editedAt));
    const two = (n: number): string => String(n).padStart(2, '0');
    say(this.title, k.title || k.name);
    say(this.artist, k.artist);
    say(this.when, `${at.getMonth() + 1}/${at.getDate()} ${two(at.getHours())}:${two(at.getMinutes())}`);
    this.root.classList.toggle('sel', place === 0);
  }
  picture(url: string): void {
    if (this.url === url) return;
    this.url = url;
    this.art.style.backgroundImage = `url("${url}")`;
  }
}

export class ChartRow {
  readonly root = el('div', 'item chart');
  readonly index: number;
  private readonly name = el('b');
  private readonly facts = el('small');
  private readonly star = el('em', 'star');
  private readonly locked: boolean;
  /** colours that are there already are not set again */
  private rated: number | null | undefined;

  constructor(private readonly song: Song, private readonly diff: Difficulty, on: { open(): void; setup(): void }) {
    const { doc } = diff;
    this.index = diff.entry.index;
    const mania = !!doc && song.isMania(this.index);
    this.locked = !mania || doc.readOnly.length > 0;
    const open = el('button', 'open') as HTMLButtonElement;
    open.type = 'button';
    open.disabled = !mania; // a view-only one opens to be looked at
    open.addEventListener('click', on.open);
    const words = el('span', 'words');
    words.append(this.name, this.facts);
    const lead = el('span', 'lead');
    lead.append(this.star);
    open.append(words, lead);
    this.root.append(open);
    this.root.classList.toggle('locked', this.locked);
    if (doc && song.settings(this.index)) {
      const gear = el('button', 'gear') as HTMLButtonElement;
      gear.type = 'button';
      gear.innerHTML = ICON.setup;
      gear.setAttribute('aria-label', TEXT.setup);
      gear.addEventListener('click', on.setup);
      this.root.append(gear);
    }
  }

  /** All but the star rating, which may take its time. `last` = the one that was last in EDIT. */
  show(last: boolean): void {
    const { song, index, diff } = this;
    let text: string;
    let keys = '';
    if (!diff.doc) {
      text = diff.entry.name.split('/').pop() ?? '';
      say(this.facts, OPEN_ERROR[diff.error ?? 'bad-data']);
    } else {
      text = song.nameOf(index) || '—';
      if (song.isMania(index)) keys = `[${song.keys(index).value}K]`;
      say(this.facts, factsOf(song, index));
    }
    // the key count never stands on a line by itself
    if (this.name.dataset.is !== `${keys} ${text}`) {
      this.name.dataset.is = `${keys} ${text}`;
      this.name.replaceChildren(...(keys ? [el('i', '', keys), '\u00a0'] : []), text, ...(this.locked ? [lock()] : []));
    }
    this.root.classList.toggle('sel', last);
  }
  /** Works the star rating out, if it is not known, and shows it. */
  rate(): void {
    const stars = this.song.stars(this.index);
    if (stars === this.rated) return;
    this.rated = stars;
    const { star } = this;
    star.hidden = stars === null;
    if (stars === null) return;
    say(star, starText(stars));
    star.classList.toggle('long', stars >= 10);
    if (!this.locked) Object.assign(star.style, rated(stars));
    star.classList.add('known');
  }
}

/** Of a difficulty that can only be looked at, or not even that. */
function lock(): HTMLElement {
  const e = el('em', 'lock');
  e.innerHTML = ICON.lock;
  e.setAttribute('role', 'img');
  e.setAttribute('aria-label', TEXT.viewOnly);
  return e;
}
