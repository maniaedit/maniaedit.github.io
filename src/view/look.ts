/** What the screens are made of: icons, buttons, the cover on top, and how a star rating looks. */
import { STAR_COLORS } from '../core/numbers';
import { starColour } from '../core/stars';
import { LOOK } from '../data/config';
import { el } from './dom';

const svg = (path: string, cls = 'i'): string => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
export const ICON = {
  back: svg('M15 4.5L7.5 12l7.5 7.5'),
  setup: svg('M4 7h8M18 7h2M4 17h2M12 17h8M15 4.5v5M9 14.5v5'),
  open: svg('M3 18.5V6.5A1.5 1.5 0 0 1 4.5 5H9l2.5 2.5h7A1.5 1.5 0 0 1 20 9v1.5M3 18.5L6 11h15.5l-3 7.5z'),
  song: svg('M9 17.5V5.5l10-2v12M9 17.5a2.6 2.6 0 1 1-2.6-2.6A2.6 2.6 0 0 1 9 17.5zM19 15.5a2.6 2.6 0 1 1-2.6-2.6 2.6 2.6 0 0 1 2.6 2.6z'),
  info: svg('M12 11v6M12 7.3v.1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z'),
  make: svg('M12 5v14M5 12h14'),
  plus: svg('M12 5v14M5 12h14'),
  minus: svg('M5 12h14'),
  export: svg('M12 15V3.5M7.5 8L12 3.5 16.5 8M4 14.5v4A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5v-4'),
  report: svg('M6 3.5h9l4 4v13H6zM9.5 11.5h6M9.5 15.5h6'),
  copy: svg('M8.5 8.5h11v11h-11zM15.5 8.5v-4h-11v11h4'),
  remove: svg('M5 7h14M9.5 7V4.5h5V7M7 7l.8 12.5h8.4L17 7'),
  edit: svg('M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19z'),
  save: svg('M12 4v11.5M7.5 11L12 15.5 16.5 11M4.5 20h15'),
  lock: svg('M6 11h12v9H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11'),
  undo: svg('M9 5L4.5 9.5 9 14M5 9.5h9a5.5 5.5 0 0 1 0 11h-3'),
  redo: svg('M15 5l4.5 4.5L15 14M19 9.5h-9a5.5 5.5 0 0 0 0 11h3'),
  select: svg('M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4'),
  paste: svg('M9 5H5.5v15h13V5H15M9 3.5h6V7H9zM12 10.5v6M9 13.5h6'),
  flip: svg('M12 3v18M8.5 7.5v9h-5zM15.5 7.5v9h5z'),
  play: svg('M6 3.5v17L20.5 12z', 'i f'),
  pause: svg('M6 4h4v16H6zM14 4h4v16h-4z', 'i f'),
  toStart: svg('M5 4h3v16H5zM20.5 4v16L9.5 12z', 'i f'),
  loud: svg('M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15 9a4.2 4.2 0 0 1 0 6M17.5 6.3a8 8 0 0 1 0 11.4'),
  mute: svg('M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9.5l5 5M20.5 9.5l-5 5'),
  star: svg('M12 1.8l3.1 6.9 7.5.8-5.6 5 1.6 7.4L12 18.1l-6.6 3.8L7 14.5l-5.6-5 7.5-.8z', 'i f'),
} as const;

/** Icon and word of a button. */
export function tile(b: HTMLElement, icon: string, text: string): void {
  const i = el('span', 'icon-of');
  i.innerHTML = icon;
  b.append(i, el('span', 'word-of', text));
}
/** Changes the word of such a button. */
export function reword(b: HTMLElement, text: string): void {
  const w = b.querySelector('.word-of')!;
  if (w.textContent !== text) w.textContent = text;
}
/** A button that is only a picture: its name is for those who do not see it. */
export function iconButton(b: HTMLElement, icon: string, name: string): void {
  b.innerHTML = icon;
  b.setAttribute('aria-label', name);
}

/**
 * A rating as a number in its colour. Where that is too dark to be read on black, from where on lazer writes light on
 * it, the number has it as a ground instead.
 */
export function rated(stars: number): { color: string; background: string } {
  const { background, text } = starColour(stars);
  return stars < STAR_COLORS.lightFrom ? { color: background, background: '' } : { color: text, background };
}
/** The same as a wide field, always with the colour as its ground. Black on light colours: lazer's weaker one is hard to read this small. */
export function ratedField(stars: number): { color: string; background: string } {
  const { background, text } = starColour(stars);
  return { color: stars < STAR_COLORS.lightFrom ? LOOK.starInk : text, background };
}

/** Breaks between words. Japanese has no spaces to break at: most of a line would stay empty. */
const HANGUL = /\p{Script=Hangul}/u;

/**
 * The cover on top of a screen: the picture of the song with its name. It goes away with what is scrolled, but for a
 * slim head with the name in one line. The picture itself is put in by whoever has it.
 */
export class Cover {
  private readonly title: HTMLElement;
  private readonly by: HTMLElement;
  private readonly line = el('span');

  /** `what` = the screen, where that is not the song itself */
  constructor(private readonly root: HTMLElement, what = '') {
    const words = el('div', 'words');
    this.title = el('h1');
    this.by = el('p', 'by');
    words.append(this.title, this.by);
    const slim = el('div', 'slim');
    slim.setAttribute('aria-hidden', 'true');
    slim.append(...(what ? [el('b', '', what)] : []), this.line);
    root.append(...(what ? [el('p', 'tag', what)] : []), words, slim);
    const box = root.parentElement!;
    // when the name begins to leave, the slim one takes its place
    box.addEventListener('scroll', () => root.classList.toggle('left', box.scrollTop > words.offsetTop), { passive: true });
  }
  of({ title, artist, creator }: { title: string; artist: string; creator: string }): void {
    const by = [artist, creator].filter(Boolean).join(' · ');
    for (const [e, text] of [[this.title, title], [this.line, title], [this.by, by]] as const) if (e.textContent !== text) e.textContent = text;
    this.title.classList.toggle('spaced', HANGUL.test(title));
  }
  /** One picture goes from screen to screen: it is there at once. */
  hang(picture: HTMLElement): void {
    if (picture.parentElement !== this.root) this.root.prepend(picture);
  }
}

/** Lets what is under the cover of a screen slide in a little. Buttons stand still. */
export function enter(screen: HTMLElement): void {
  clearTimeout(entering.get(screen));
  screen.classList.add('enter');
  entering.set(screen, setTimeout(() => screen.classList.remove('enter'), LOOK.enterMs));
}
const entering = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
