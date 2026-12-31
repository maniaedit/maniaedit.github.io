/** How lazer shows a star rating: colour, colour of the text on it, and the text. After OsuColour.cs; licences in THIRD-PARTY.md. */
import { STAR_COLORS } from '../numbers';

export interface StarColour {
  background: string;
  /** readable on it */
  text: string;
}

export function starColour(stars: number): StarColour {
  const { spectrum, textSpectrum, dark, light, lightFrom, blendFrom } = STAR_COLORS;
  return {
    background: blend(spectrum, stars),
    text: stars < lightFrom ? dark : stars < blendFrom ? light : blend(textSpectrum, stars),
  };
}

/** Two decimals, never rounded up: 6.999 is not a 7. */
export function starText(stars: number): string {
  // absurd times, hundreds of seconds before 0, make it endless there too
  return Number.isFinite(stars) ? (Math.floor(stars * 100) / 100).toFixed(2) : '∞';
}

const blend = (stops: readonly (readonly [number, string])[], stars: number): string => {
  // to the nearest hundredth, unlike the text; the odd number is how .NET rounds halves up
  const at = Math.fround(Math.trunc(stars * 100 + 0.49999999999999994) / 100);
  const next = stops.findIndex(([from]) => at < Math.fround(from));
  if (next === 0) return stops[0]![1];
  if (next < 0) return stops.at(-1)![1];
  const [low, high] = [stops[next - 1]!, stops[next]!];
  const share = (at - low[0]) / (high[0] - low[0]);
  const [a, b] = [channels(low[1]), channels(high[1])];
  return `#${a.map((v, i) => hex(v + (b[i]! - v) * share)).join('')}`;
};

// Colours are mixed as light, not as the numbers that are written.
const channels = (color: string): number[] => [1, 3, 5].map((i) => toLight(parseInt(color.slice(i, i + 2), 16) / 255));
const toLight = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toWritten = (v: number): number => (v < 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const hex = (light: number): string => Math.round(toWritten(light) * 255).toString(16).padStart(2, '0');
