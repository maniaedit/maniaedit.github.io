/**
 * The unstable sort of .NET Framework 4.0, which lazer still uses here: it decides in which order the notes of a chord
 * are counted. After LegacySortHelper.cs of osu!lazer; licences in THIRD-PARTY.md.
 */
import { STARS } from '../numbers';

export function legacySort(items: Int32Array, compare: (a: number, b: number) => number): void {
  if (items.length > 0) quickSort(items, 0, items.length - 1, compare, STARS.sortDepth);
}

type Compare = Parameters<typeof legacySort>[1];

function swap(items: Int32Array, a: number, b: number): void {
  const item = items[a]!;
  items[a] = items[b]!;
  items[b] = item;
}

function swapIfGreater(items: Int32Array, a: number, b: number, compare: Compare): void {
  if (a !== b && compare(items[a]!, items[b]!) > 0) swap(items, a, b);
}

function quickSort(items: Int32Array, left: number, right: number, compare: Compare, depth: number): void {
  do {
    if (depth === 0) {
      heapSort(items, left, right, compare);
      return;
    }
    let i = left;
    let j = right;
    const middle = i + ((j - i) >> 1);
    swapIfGreater(items, i, middle, compare);
    swapIfGreater(items, i, j, compare);
    swapIfGreater(items, middle, j, compare);
    const pivot = items[middle]!;
    do {
      while (compare(items[i]!, pivot) < 0) i++;
      while (compare(pivot, items[j]!) < 0) j--;
      if (i > j) break;
      if (i < j) swap(items, i, j);
      i++;
      j--;
    } while (i <= j);
    depth--;
    if (j - left <= right - i) {
      if (left < j) quickSort(items, left, j, compare, depth);
      left = i;
    } else {
      if (i < right) quickSort(items, i, right, compare, depth);
      right = j;
    }
  } while (left < right);
}

function heapSort(items: Int32Array, low: number, high: number, compare: Compare): void {
  const n = high - low + 1;
  for (let i = n >> 1; i >= 1; i--) downHeap(items, i, n, low, compare);
  for (let i = n; i > 1; i--) {
    swap(items, low, low + i - 1);
    downHeap(items, 1, i - 1, low, compare);
  }
}

/** Places count from 1 here. */
function downHeap(items: Int32Array, i: number, n: number, low: number, compare: Compare): void {
  const item = items[low + i - 1]!;
  while (i <= n >> 1) {
    let child = 2 * i;
    if (child < n && compare(items[low + child - 1]!, items[low + child]!) < 0) child++;
    if (!(compare(item, items[low + child - 1]!) < 0)) break;
    items[low + i - 1] = items[low + child - 1]!;
    i = child;
  }
  items[low + i - 1] = item;
}
