/** First index in 0..length for which `isAtOrAfter` holds; it must be false…false true…true. */
export function firstIndex(length: number, isAtOrAfter: (i: number) => boolean): number {
  let lo = 0;
  let hi = length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (isAtOrAfter(mid)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}
