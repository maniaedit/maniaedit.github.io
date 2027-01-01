/** The cover of a song that has no picture, drawn in code: notes that fall out of the dark, in the colours of the lanes. No DOM. */
import { COLOR } from '../data/config';
import { draws, seedOf } from './draws';

const W = 640;
const H = 360;
const GROUND = [9, 9, 14] as const;
const round = (v: number): string => String(Math.round(v * 10) / 10);
/** a lane's colour so far out of the dark: nothing shows through a note */
const lit = (colour: string, share: number): string =>
  `#${GROUND.map((v, i) => Math.round(v + (parseInt(colour.slice(1 + 2 * i, 3 + 2 * i), 16) - v) * share).toString(16).padStart(2, '0')).join('')}`;

/**
 * A data URL, for a large place and a small one. The same song always has the same cover; another one has other lanes
 * and notes, and another colour that most of them have.
 */
export function drawnCover(song: string): string {
  const r = draws(seedOf(song));
  const [white, blue, yellow] = COLOR.lanes;
  const [own, other, rare] = [[blue, white, yellow], [yellow, white, blue], [white, blue, yellow], [blue, yellow, white], [yellow, blue, white]][Math.floor(r() * 5)] as [string, string, string];
  const colour = (): string => ((v = r()) => (v < 0.6 ? own : v < 0.88 ? other : rare))();
  /** where the light comes from */
  const light = W * (0.1 + 0.8 * r());
  let out = '';
  // far ones first: small, dark and many; the near ones are few
  for (const { lanes, each, share, from, to } of [
    { lanes: 17 + Math.floor(r() * 5), each: 3, share: 0.16, from: 0.08, to: 0.2 },
    { lanes: 10 + Math.floor(r() * 3), each: 1.5, share: 0.19, from: 0.26, to: 0.5 },
    { lanes: 5 + Math.floor(r() * 2), each: 1.05, share: 0.21, from: 0.72, to: 1 },
  ]) {
    const wide = W / lanes;
    const w = wide * 0.88;
    const h = w * share;
    const shift = r() * wide;
    for (let lane = -1; lane < lanes; lane++) {
      const many = Math.floor(each + r());
      for (let n = 0; n < many; n++) {
        const x = shift + lane * wide;
        const y = ((n + r()) / many) * (H - h);
        const near = 1 - Math.min(1, (1.3 * Math.abs(x + w / 2 - light)) / W);
        const o = (from + (to - from) * r()) * (0.4 + 0.6 * near);
        const c = colour();
        const tail = h * (2.5 + 6 * r());
        out += `<path fill="url(#${c.slice(1)})" opacity="${(o * 0.6).toFixed(2)}" d="M${round(x)} ${round(y - tail)}h${round(w)}v${round(tail)}h-${round(w)}z"/><path fill="${lit(c, o)}" d="M${round(x)} ${round(y)}h${round(w)}v${round(h)}h-${round(w)}z"/>`;
      }
    }
  }
  const trail = (c: string): string => `<linearGradient id="${c.slice(1)}" x2="0" y2="1"><stop stop-color="${c}" stop-opacity="0"/><stop offset="1" stop-color="${c}" stop-opacity=".5"/></linearGradient>`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${COLOR.lanes.map(trail).join('')}` +
    `<radialGradient id="g" gradientUnits="userSpaceOnUse" cx="${round(light)}" cy="0" r="${W * 0.7}"><stop stop-color="${own}" stop-opacity=".13"/><stop offset="1" stop-color="${own}" stop-opacity="0"/></radialGradient></defs>` +
    `<path fill="${lit(own, 0)}" d="M0 0h${W}v${H}H0z"/><path fill="url(#g)" d="M0 0h${W}v${H}H0z"/>${out}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27')}`;
}
