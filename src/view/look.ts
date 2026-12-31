/** Everything drawn for the screens around the editor: icons, triangles, the picture of a song that has none, buttons. All made here. */
import { LOOK } from '../data/config';
import { el } from './dom';

const svg = (path: string): string => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
export const ICON = {
  back: svg('M15 4.5L7.5 12l7.5 7.5'),
  next: svg('M9 5l7 7-7 7'),
  setup: svg('M4 7h8M18 7h2M4 17h2M12 17h8M15 4.5v5M9 14.5v5'),
  open: svg('M3 18.5V6.5A1.5 1.5 0 0 1 4.5 5H9l2.5 2.5h7A1.5 1.5 0 0 1 20 9v1.5M3 18.5L6 11h15.5l-3 7.5z'),
  song: svg('M9 17.5V5.5l10-2v12M9 17.5a2.6 2.6 0 1 1-2.6-2.6A2.6 2.6 0 0 1 9 17.5zM19 15.5a2.6 2.6 0 1 1-2.6-2.6 2.6 2.6 0 0 1 2.6 2.6z'),
  info: svg('M12 11v6M12 7.3v.1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z'),
  make: svg('M12 5v14M5 12h14'),
  export: svg('M12 15V3.5M7.5 8L12 3.5 16.5 8M4 14.5v4A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5v-4'),
  report: svg('M6 3.5h9l4 4v13H6zM9.5 11.5h6M9.5 15.5h6'),
  copy: svg('M8.5 8.5h11v11h-11zM15.5 8.5v-4h-11v11h4'),
  remove: svg('M5 7h14M9.5 7V4.5h5V7M7 7l.8 12.5h8.4L17 7'),
  edit: svg('M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19z'),
  save: svg('M12 4v11.5M7.5 11L12 15.5 16.5 11M4.5 20h15'),
  lock: svg('M6 11h12v9H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11'),
} as const;

/** The same numbers every time, so that the drawings never change. */
const draws = (seed: number) => (): number => ((seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9) | 0) >>> 0) / 4294967296;

/** Triangles that rise slowly; their pattern repeats every 200 px. */
export const TRIANGLES = ((): string => {
  const r = draws(11);
  let s = '';
  for (let i = 0; i < 10; i++) {
    const x = 20 + (i % 5) * 84 + r() * 34;
    const y = (i > 4 ? 100 : 0) + r() * 84;
    const k = 13 + r() * 27;
    const fill = i % 3 ? '' : ' fill="#fff" fill-opacity=".07"';
    for (const o of [0, 200, 400]) s += `<path d="M${x.toFixed()} ${(y + o - k).toFixed()}l${k.toFixed()} ${(k * 1.73).toFixed()}h-${(2 * k).toFixed()}z"${fill}/>`;
  }
  return `<span class="triangles"><i><svg viewBox="0 0 420 400" fill="none" stroke="#fff" stroke-opacity=".17" stroke-width="1.5">${s}</svg></i></span>`;
})();

/** For a song without a picture: leaning lanes with a few notes, as a CSS image. */
export const NO_PICTURE = ((): string => {
  const r = draws(5);
  let s = '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#152b45"/><stop offset=".55" stop-color="#2a2a5e"/><stop offset="1" stop-color="#4a2a5c"/></linearGradient></defs><rect width="640" height="640" fill="url(#g)"/><g transform="translate(64 0) skewX(-11.310)">';
  for (let lane = 0; lane < 9; lane++) {
    const x = lane * 80;
    s += `<path d="M${x} 0V640" stroke="#fff" stroke-opacity=".1" stroke-width="2"/>`;
    for (let n = 0; n < 3; n++) s += `<rect x="${x + 6}" y="${(n * 210 + r() * 190).toFixed()}" width="68" height="18" rx="5" fill="${lane % 4 === 2 ? '#ffd966' : lane % 2 ? '#66ccff' : '#fff'}" fill-opacity=".2"/>`;
  }
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640" preserveAspectRatio="xMidYMid slice">${s}</g></svg>`)}")`;
})();

/**
 * Icon and word of a button. They lie in a face of their own: while the face still slides in, or moves under the
 * finger, the button itself already is where it will be.
 */
export function face(b: HTMLElement, icon: string, text: string): void {
  const f = el('span', 'face');
  const i = el('span', 'icon-of');
  i.innerHTML = icon;
  f.append(i, el('span', 'word-of', text), el('i', 'tone'));
  b.append(f);
}
/** Changes the word of a button that has a face. */
export function reword(b: HTMLElement, text: string): void {
  const w = b.querySelector('.word-of')!;
  if (w.textContent !== text) w.textContent = text;
}
/** A button that is only a picture: its name is for those who do not see it. */
export function backButton(b: HTMLElement, name: string): void {
  b.innerHTML = `<span class="face">${ICON.back}</span>`;
  b.setAttribute('aria-label', name);
}

/** Lets a screen that comes on slide in. What can be pressed already lies in its place, see face(). */
export function enter(screen: HTMLElement): void {
  clearTimeout(entering.get(screen));
  screen.classList.add('enter');
  entering.set(screen, setTimeout(() => screen.classList.remove('enter'), LOOK.enterMs));
}
const entering = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
