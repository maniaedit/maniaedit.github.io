import { describe, expect, it } from 'vitest';
import { sampleOsu, utf8 } from '../core/testing/fixtures';
import { writeZip } from '../core/zip';
import { SAVE } from '../data/config';
import { Keeper } from './keeper';
import type { Picture } from './pictures';
import { Song } from './song';
import type { Kept, Store } from './store';

/** A store that can be told to fail. Only its answers matter here; the real one is tried in the browser (e2e). */
function setup() {
  const s = { works: true, files: [] as string[], records: [] as Kept[], spares: [] as Kept[], completed: [] as unknown[][] };
  const store = {
    addFile: async (k: Kept) => (s.works && (s.files.push(k.key), s.records.push({ ...k })), s.works),
    save: async (k: Kept) => (s.works ? (s.records.push({ ...k }), k.key) : null),
    complete: async (key: string, { title, artist }: Kept, picture: Picture | null) => void s.completed.push([key, title, artist, picture]),
    keepSpare: (k: Kept) => void s.spares.push({ ...k }),
  } as unknown as Store;
  const song = new Song('a.osz', writeZip(null, new Map(), [{ name: 'a.osu', data: utf8(sampleOsu()) }]), 'k');
  return { s, song, keeper: new Keeper(store, () => {}), edit: () => song.info.set('tags', `${song.info.values.tags} x`) };
}

const small = (url: string): Picture => ({ small: url, cover: null, fresh: true });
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
  it('the picture goes to the store once, when the file is there, and is in no record', async () => {
    const { s, song, keeper, edit } = setup();
    s.works = false;
    keeper.open(song, null, true);
    keeper.describe(song, small('data:small'));
    await answered();
    expect(s.completed).toEqual([]);
    s.works = true;
    for (let i = 0; i < 2; i++) {
      edit();
      keeper.edited();
      await keeper.flush();
    }
    expect(s.completed).toEqual([['k', '지어낸 곡', '아무개', small('data:small')]]);
    expect(s.records).toHaveLength(2);
    expect(JSON.stringify(s.records)).not.toContain('data:');
    expect(s.records.at(-1)).toMatchObject({ title: '지어낸 곡', artist: '아무개' });
  });
  it('a song without a picture still gets its names, one that is not open any more nothing', async () => {
    const { s, song, keeper } = setup();
    const old = { format: SAVE.format, key: 'k', name: 'a.osz', title: '', artist: '', editedAt: 7, by: 'x', on: 3 } as Kept;
    keeper.open(song, old, false);
    keeper.describe(setup().song, small('data:other'));
    keeper.describe(song, null);
    await answered();
    expect(s.completed).toEqual([['k', '지어낸 곡', '아무개', null]]);
    expect(s.records).toEqual([]);
  });
  it('the names of the record follow the settings', async () => {
    const { s, song, keeper } = setup();
    keeper.open(song, null, true);
    await answered();
    song.info.set('titleUnicode', '새 제목');
    keeper.edited();
    await keeper.flush();
    expect(s.records.map(r => r.title)).toEqual(['지어낸 곡', '새 제목']);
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
