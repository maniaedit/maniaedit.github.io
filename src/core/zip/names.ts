/** Names of files in a set, as osu! makes and compares them. */
import type { OsuDoc, OsuInfo } from '../osu/parse';

/**
 * Names with the same key are one name for lazer, which compares with .NET's OrdinalIgnoreCase: every character on its
 * own, and none outside of ASCII is equal to one in it (ſ is no s). Lower case would tell µ from μ and σ from ς.
 */
export const nameKey = (name: string): string =>
  Array.from(name, (c) => {
    const upper = c.toUpperCase();
    return [...upper].length > 1 || (c > '\x7f' && upper <= '\x7f') ? c : upper;
  }).join('');

const valid = (name: string): string => name.replace(/[\u0000-\u001f"*/:<>?\\|]/g, '');

type Names = Pick<OsuInfo, 'artist' | 'title' | 'creator'>;

/** The name osu! gives a .osu file. */
export const fileNameOf = ({ artist, title, creator, difficulty }: Names & Pick<OsuInfo, 'difficulty'>): string =>
  valid(`${artist} - ${title} (${creator}) [${difficulty}].osu`);

/** Where lazer looks for the storyboard of a whole set: called after its first difficulty, here with other `names`. */
export function storyboardNameOf({ info, fields }: OsuDoc, names: Partial<Names> = {}): string {
  const { artist, title, creator } = { ...info, ...names };
  /** what lazer takes when there is no such line */
  const or = (value: string, key: string, none: string): string => (value === '' && !fields.has(`Metadata.${key}`) ? none : value);
  const by = or(artist, 'Artist', 'Unknown');
  const who = or(creator, 'Creator', 'Unknown Creator');
  const song = by ? `${by} - ${or(title, 'Title', 'Unknown')}` : info.audio.replace(/^.*\//, '').replace(/\.[^.]*$/, '');
  return valid(`${song}${who && ` (${who})`}.osb`);
}
