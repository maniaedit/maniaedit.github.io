/** The rows of the first screen and of the list. Each is made once and then only changed: they stay under the finger. */
import { STAR_COLORS } from '../core/numbers';
import { starColour, starText } from '../core/stars';
import { lastNoteTime } from '../core/time';
import type { Difficulty } from '../core/zip';
import { LOOK } from '../data/config';
import { OPEN_ERROR, TEXT } from '../data/text.ko';
import { el } from '../view/dom';
import { ICON, TRIANGLES } from '../view/look';
import { bpmRange, clockText } from './notes';
import type { Song } from './song';
import type { Kept } from './store';

/** "1,742 notes  ·  2:08  ·  BPM 182"; of another mode only the last. */
export function factsOf(song: Song, index: number): string {
  const { chart } = song.difficulties.find(d => d.entry.index === index)!.doc!;
  const notes = song.notesOf(index);
  const last = lastNoteTime(notes) ?? 0;
  return [
    ...(song.isMania(index) ? [`${notes.length.toLocaleString('en-US')} ${TEXT.notes}`, clockText(last, 0)] : []),
    `BPM ${bpmRange(chart.points, last).text || '?'}`,
  ].join('  ·  ');
}

const say = (e: HTMLElement, text: string): void => {
  if (e.textContent !== text) e.textContent = text;
};
/** Order of the slide in from the right; those further down are out of sight. */
const enterAt = (row: HTMLElement, place: number): void => row.style.setProperty('--i', String(Math.min(place, LOOK.enterRows)));

/** The leaning panel behind a row. */
export function ground(picture?: HTMLElement): HTMLElement {
  const g = el('span', 'ground');
  const body = el('span', 'body');
  if (picture) body.append(picture);
  g.append(body);
  return g;
}

export class KeptRow {
  readonly root = el('div', 'item song');
  private readonly title = el('b');
  private readonly artist = el('span', 'artist');
  private readonly when = el('small');
  private readonly art = el('span', 'art');
  /** the record it shows now */
  kept!: Kept;

  constructor(open: (k: Kept) => void) {
    const b = el('button', 'open') as HTMLButtonElement;
    b.type = 'button';
    const words = el('span', 'words');
    words.append(this.title, this.artist, this.when);
    b.append(words);
    b.addEventListener('click', () => open(this.kept));
    const next = el('span', 'next');
    next.innerHTML = ICON.next;
    this.root.append(ground(this.art), b, next);
  }
  show(k: Kept, place: number): void {
    this.kept = k;
    const at = new Date(Math.max(k.openedAt, k.editedAt));
    const two = (n: number): string => String(n).padStart(2, '0');
    say(this.title, k.title || k.name);
    say(this.artist, k.artist);
    say(this.when, `${at.getMonth() + 1}/${at.getDate()} ${two(at.getHours())}:${two(at.getMinutes())}`);
    this.root.classList.toggle('sel', place === 0);
    enterAt(this.root, place + 1);
  }
  /** null = it has none */
  picture(url: string | null): void {
    const image = url ? `url(${url})` : '';
    if (this.art.style.backgroundImage !== image) this.art.style.backgroundImage = image;
  }
}

export class ChartRow {
  readonly root = el('div', 'item');
  readonly index: number;
  private readonly name = el('b');
  private readonly facts = el('small');
  private readonly star = el('em', 'star');
  private readonly ground = ground();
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
    const marks = el('span', 'marks');
    if (mania) {
      this.star.textContent = '★ 0.00'; // takes its place before the rating is known
      marks.append(this.star);
    }
    if (this.locked) {
      const lock = el('em', 'lock');
      lock.innerHTML = ICON.lock;
      lock.setAttribute('role', 'img');
      lock.setAttribute('aria-label', TEXT.viewOnly);
      marks.append(lock);
    }
    const words = el('span', 'words');
    words.append(this.name, this.facts, marks);
    open.append(words);
    this.root.append(this.ground, open);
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
  show(place: number, last: boolean): void {
    const { song, index, diff } = this;
    if (!diff.doc) {
      say(this.name, diff.entry.name.split('/').pop() ?? '');
      say(this.facts, OPEN_ERROR[diff.error ?? 'bad-data']);
    } else {
      const name = song.nameOf(index) || '—';
      const keys = song.isMania(index) ? `[${song.keys(index).value}K]` : '';
      const text = keys ? `${keys} ${name}` : name;
      if (this.name.textContent !== text) this.name.replaceChildren(...(keys ? [el('i', '', keys), ' '] : []), name);
      say(this.facts, factsOf(song, index));
    }
    if (last !== this.root.classList.contains('sel')) {
      this.root.classList.toggle('sel', last);
      if (last) this.ground.insertAdjacentHTML('beforeend', TRIANGLES);
      else this.ground.querySelector('.triangles')?.remove();
    }
    enterAt(this.root, place);
  }
  /** Works the star rating out, if it is not known, and shows it. */
  rate(): void {
    const stars = this.song.stars(this.index);
    if (stars === this.rated) return;
    this.rated = stars;
    const { star, root } = this;
    star.hidden = stars === null;
    if (stars === null) return;
    say(star, `★ ${starText(stars)}`);
    const { background, text } = starColour(stars);
    star.style.background = background;
    star.style.color = stars < STAR_COLORS.lightFrom ? LOOK.starInk : text;
    star.classList.add('known');
    if (this.locked) return;
    paint(root, stars);
  }
}

/** The colour of a row is that of its rating. The darkest ones get their edge in the colour of the text instead. */
export function paint(row: HTMLElement, stars: number): void {
  const { background, text } = starColour(stars);
  row.style.setProperty('--c', background);
  row.style.setProperty('--glow', stars < LOOK.darkFrom ? background : text);
}
