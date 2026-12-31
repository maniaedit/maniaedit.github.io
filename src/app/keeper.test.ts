import { describe, expect, it } from 'vitest';
import { sampleOsu, utf8 } from '../core/testing/fixtures';
import { writeZip } from '../core/zip';
import { Keeper } from './keeper';
import { Song } from './song';
import type { Kept, Store } from './store';

/** A store that can be told to fail. Only its answers matter here; the real one is tried in the browser (e2e). */
function setup() {
  const s = { works: true, files: [] as string[], records: [] as Kept[], spares: [] as Kept[] };
  const store = {
    addFile: async (k: Kept) => (s.works && (s.files.push(k.key), s.records.push({ ...k })), s.works),
    save: async (k: Kept) => (s.works ? (s.records.push({ ...k }), k.key) : null),
    keepSpare: (k: Kept) => void s.spares.push({ ...k }),
  } as unknown as Store;
  const song = new Song('a.osz', writeZip(null, new Map(), [{ name: 'a.osu', data: utf8(sampleOsu()) }]), 'k');
  return { s, song, keeper: new Keeper(store, () => {}), edit: () => song.info.set('tags', `${song.info.values.tags} x`) };
}

/** until what is on its way to the store has its answer */
const answered = (): Promise<void> => new Promise(r => setTimeout(r));

describe('keeper', () => {
  it('what could not be written is written with the next chance, without a new edit, and leaves a spare copy', async () => {
    const { s, song, keeper, edit } = setup();
    keeper.open(song, null, true);
    await answered();
    s.works = false;
    edit();
    keeper.edited();
    expect([await keeper.flush(), keeper.ok, keeper.isAheadOf('k'), keeper.isAheadOf('other')]).toEqual([false, false, true, false]);
    keeper.closing();
    expect(s.spares).toMatchObject([{ key: 'k', info: { tags: song.info.values.tags } }]);
    await answered();
    s.works = true;
    expect([await keeper.flush(), keeper.ok, keeper.isAheadOf('k')]).toEqual([true, true, false]);
    expect(s.records.at(-1)!.info).toEqual({ tags: song.info.values.tags });
    const n = s.records.length;
    expect([await keeper.flush(), s.records.length]).toEqual([true, n]);
    keeper.closing();
    expect(s.spares).toHaveLength(1);
  });
  it('a file that could not be stored is tried again too, before anything counts as kept', async () => {
    const { s, song, keeper, edit } = setup();
    s.works = false;
    keeper.open(song, null, true);
    await answered();
    expect(keeper.ok).toBe(false);
    s.works = true;
    edit();
    keeper.edited();
    await answered();
    expect([await keeper.flush(), keeper.ok, s.files]).toEqual([true, true, ['k']]);
    expect(s.records.at(-1)!.info).toEqual({ tags: song.info.values.tags });
  });
  it('the first edit of a song kept from then on has a spare copy while its file is on its way', async () => {
    const { s, song, keeper, edit } = setup();
    keeper.open(song, null, false);
    keeper.closing();
    expect(s.spares).toEqual([]);
    edit();
    keeper.edited();
    keeper.closing();
    expect(s.spares).toMatchObject([{ key: 'k', info: { tags: song.info.values.tags } }]);
    await answered();
    expect([await keeper.flush(), s.files]).toEqual([true, ['k']]);
  });
  it('a failure of the song before says nothing about the one of now', async () => {
    const { s, song, keeper, edit } = setup();
    keeper.open(song, null, true);
    s.works = false;
    edit();
    keeper.edited();
    const late = keeper.flush();
    s.works = true;
    const other = setup().song;
    keeper.open(other, null, true);
    await late;
    expect([keeper.ok, keeper.isAheadOf('k')]).toEqual([true, false]);
  });
});
