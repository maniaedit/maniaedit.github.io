/** Which screen is on, and what opens what. */
import { ZipError } from '../core/zip';
import { DEMO, FORM, PLAY } from '../data/config';
import { OPEN_ERROR, TEXT } from '../data/text.ko';
import { drawnCover } from '../view/cover';
import { $, el, guardDoubleTap, guardTaps, press, swallow, watchDoubleTaps } from '../view/dom';
import { showWritten } from '../view/fields';
import { Cover, enter, ICON, iconButton, tile } from '../view/look';
import { audio } from './audio';
import { demoOsz } from './demo';
import { ExportCard } from './export';
import { Forms } from './forms';
import { Keeper } from './keeper';
import { log } from './log';
import { Backdrop, bitmapOf, Pictures, Sharp } from './pictures';
import { copyReport, reportText } from './report';
import { ChartRow, KeptRow } from './rows';
import { Song } from './song';
import { SoundPanel } from './sound-panel';
import { type Kept, Store } from './store';
import { Work } from './work';

const SCREENS = ['home', 'list', 'setup', 'info', 'make', 'work', 'report'] as const;
type Screen = (typeof SCREENS)[number];
const DEMO_NAME = '7K-practice.osz';
/** A song without a picture has a drawn one. It goes by the file, so that it stays the same with every other name. */
const drawnFor = (k: { key: string; name: string; size: number }): string => drawnCover(k.key.startsWith(DEMO.key) ? '' : `${k.name}|${k.size}`);
const nextPaint = (): Promise<void> => new Promise(r => requestAnimationFrame(() => setTimeout(r)));

export class App {
  song: Song | null = null;
  private screen: Screen = 'home';
  private before: Screen = 'home';
  private busy = false;
  readonly store = new Store(() => this.showKeeping(), k => {
    if (!k.key.startsWith(DEMO.key)) return null;
    const bytes = demoOsz();
    return bytes.length === k.size ? bytes : null;
  });
  readonly keeper = new Keeper(this.store, () => this.showKeeping());
  readonly pictures = new Pictures();
  readonly work = new Work({
    edited: () => this.keeper.edited(),
    back: () => {
      const at = this.work.cur?.index;
      this.leaveWork();
      this.showList(at);
    },
    export: () => this.openExport(),
  });
  readonly card = new ExportCard(() => {});
  private readonly sound = new SoundPanel({ wait: () => this.work.waitChanged() });
  private readonly forms = new Forms({
    go: screen => this.go(screen),
    back: index => this.showList(index),
    edited: () => this.keeper.edited(),
    open: index => this.openChart(index),
  });

  /** the picture of the open song, on whichever of its screens is on */
  private readonly picture = el('div', 'pic');
  private readonly covers: Partial<Record<Screen, Cover>>;
  private readonly behind = new Backdrop($('app'));
  private readonly homeSharp = new Sharp();
  private readonly homeBehind = new Backdrop($('home'));

  constructor() {
    watchDoubleTaps();
    // Next to the open sound panel: on the work screen the strip and the buttons do their work and it stays, so that
    // PLAY can be tried while the wait is set. A touch on the chart, or on any other screen, closes it and does no more.
    document.addEventListener('pointerdown', e => {
      const at = e.target as Element;
      const { open, hangs } = this.sound;
      if (!open || at.closest('#sound .levels, [data-sound]') || (hangs && !at.closest('#stage'))) return;
      swallow(e);
      this.sound.close();
      guardDoubleTap();
      if (hangs) this.work.ignore(e.pointerId);
    }, true);
    for (const b of document.querySelectorAll<HTMLElement>('[data-sound]')) {
      b.setAttribute('aria-label', TEXT.sound);
      press(b, () => {
        const screen = b.closest<HTMLElement>('#sheet, .screen')!;
        this.work.cur?.gestures.cancelAll();
        if (this.sound.open) this.sound.close();
        else this.sound.show(screen, screen.id === 'work' ? $('stage').getBoundingClientRect().top : null);
        guardDoubleTap();
      });
    }
    this.covers = { list: new Cover($('list').querySelector('.cover')!), ...this.forms.covers };
    this.pictures.sharp.canvas.id = 'picture';
    this.picture.append(this.pictures.sharp.canvas);
    $('noSong').style.backgroundImage = `url("${drawnCover('')}")`;
    tile($('pick'), ICON.open, TEXT.open);
    tile($('demo'), ICON.song, TEXT.demo);
    $('keptHead').textContent = TEXT.resume;
    iconButton($('listBack'), ICON.back, TEXT.leave);
    tile($('listExport'), ICON.export, TEXT.export);
    tile($('toInfo'), ICON.info, TEXT.info);
    tile($('toMake'), ICON.make, TEXT.make);
    $('toInfo').addEventListener('click', () => this.song && this.forms.openInfo(this.song));
    $('toMake').addEventListener('click', () => this.song && this.forms.openMake(this.song, 'blank'));
    $('report').querySelector('h1')!.textContent = TEXT.report;
    iconButton($('reportClose'), ICON.back, TEXT.close);
    tile($('reportCopy'), ICON.copy, TEXT.copy);
    for (const b of document.querySelectorAll<HTMLElement>('[data-report]')) {
      if (b.classList.contains('tile')) tile(b, ICON.report, TEXT.report);
      else b.textContent = TEXT.report;
      b.addEventListener('click', () => this.openReport());
    }
    $('reportClose').addEventListener('click', () => this.go(this.before));
    $('reportCopy').addEventListener('click', copyReport); // a real click: the clipboard accepts nothing less
    $('listExport').addEventListener('click', () => this.openExport());
    $('listBack').addEventListener('click', () => void this.goHome());
    $('demo').addEventListener('click', () => {
      void this.load(async () => new Song(DEMO_NAME, demoOsz(), DEMO.key + this.newKey()), null, false);
    });
    const file = $<HTMLInputElement>('file');
    file.addEventListener('change', () => {
      const f = file.files?.[0];
      if (f) void this.load(async () => new Song(f.name, new Uint8Array(await f.arrayBuffer()), this.newKey()), null, true);
      file.value = ''; // the same file can be picked again
    });
    this.keeper.where = () => {
      const { cur } = this.work;
      return cur ? { index: cur.index, time: Math.round(cur.open.view.line) } : null;
    };
    for (const type of ['pointerup', 'click', 'keydown']) document.addEventListener(type, () => audio.unlock(), true);
    for (const type of ['contextmenu', 'selectstart', 'dragstart'])
      document.addEventListener(type, e => {
        const at = e.target as Node | null; // text nodes too
        if (!(at instanceof Element ? at : at?.parentElement)?.closest('input, textarea')) e.preventDefault();
      });
    addEventListener('wheel', e => e.ctrlKey && e.preventDefault(), { passive: false });
    document.addEventListener('visibilitychange', () => {
      audio.hold(!document.hidden && this.work.cur !== null);
      if (!document.hidden) return;
      this.work.stop('here');
      this.work.cur?.gestures.cancelAll();
      this.keeper.closing();
    });
    addEventListener('pagehide', () => this.keeper.closing());
    for (const type of ['resize', 'scroll']) visualViewport?.addEventListener(type, () => this.keyboard());
    // in a text of many lines the caret comes after the focus, and under the finger it is in view anyway
    document.addEventListener('focusin', e => e.target instanceof HTMLInputElement && this.showField());
    void this.showKept();
  }
  private newKey(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  // ---- screens ----
  private go(screen: Screen): void {
    (document.activeElement as HTMLElement | null)?.blur(); // the keyboard goes with its field
    // there the button that opens the phone's files lies where "back" was, and a slow tap too many would open them
    if (screen === 'home') guardTaps(PLAY.home);
    else guardDoubleTap();
    this.sound.close();
    this.screen = screen;
    $('app').dataset.screen = screen;
    for (const s of SCREENS) $(s).classList.toggle('on', s === screen);
    const cover = this.covers[screen];
    if (cover) {
      cover.of(this.song!.heading);
      cover.hang(this.picture);
    }
    if (screen === 'work') this.work.layout();
    else enter($(screen));
    if (screen === 'list') void this.fillList(this.song!);
  }
  /** A keyboard covers the lower part of the page: the settings end above it, with the field that is written in in view. */
  private keyboard(): void {
    const v = visualViewport!;
    const covered = v.scale > 1.01 ? 0 : innerHeight - v.offsetTop - v.height;
    const open = covered > FORM.keyboardPx;
    const app = $('app');
    app.style.setProperty('--keyboard', open ? `${Math.round(covered)}px` : '0px');
    app.classList.toggle('typing', open);
    this.showField();
  }
  private showField(): void {
    showWritten(document.activeElement);
  }
  /** "Gone when this page is closed": only where that is true, and never before it is known. */
  private showKeeping(): void {
    const lost = this.store.works === false || !this.keeper.ok;
    for (const e of document.querySelectorAll('[data-unkept]')) this.work.mark(e, lost ? TEXT.notKept : '');
  }
  private note(text: string, bad = false): void {
    $('homeNote').textContent = text;
    $('homeNote').classList.toggle('bad', bad);
  }
  private leaveWork(): void {
    void this.keeper.flush();
    this.work.close();
  }
  private async goHome(): Promise<void> {
    this.note('');
    this.go('home');
    await this.keeper.flush();
    await this.showKept();
  }

  // ---- opening ----
  /** `url` = the small picture of it, where that is known already. */
  private async load(make: () => Promise<Song>, old: Kept | null, keepNow: boolean, url = ''): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.note(TEXT.opening);
    await nextPaint();
    try {
      const t0 = performance.now();
      const song = await make();
      log.openMs = Math.round(performance.now() - t0);
      if (!song.set.difficulties.length) throw Object.assign(new Error(), { code: 'no-charts' });
      this.song = song;
      this.keeper.open(song, old, keepNow);
      this.wear(url);
      void this.pictures.open(song, async () => old && this.store.cover(old.key)).then(made => {
        this.keeper.describe(song, made);
        if (song === this.song) this.wear(made?.small ?? drawnFor({ key: song.key, name: song.name, size: song.bytes.length }));
      });
      this.note('');
      this.showList();
      const only = song.difficulties;
      const at = old?.at;
      if (at && only.some(d => d.entry.index === at.index && d.doc)) this.openChart(at.index, at.time);
      else if (!keepNow && !old && only[0]) this.openChart(only[0].entry.index); // the practice song has one chart
    } catch (e) {
      const code = e instanceof ZipError ? e.code : (e as { code?: string }).code === 'no-charts' ? 'no-charts' : 'unreadable';
      log.openError = code;
      log.error('open', e);
      this.note(OPEN_ERROR[code], true);
    }
    this.busy = false;
  }

  /** On the covers of the open song until the sharp picture is there, and behind everything. */
  private wear(url: string): void {
    this.picture.style.backgroundImage = url && `url("${url}")`;
    void this.behind.show(url);
  }

  private readonly keptRows = new Map<string, KeptRow>();
  private async showKept(): Promise<void> {
    const list = await this.store.list();
    const { onlyHere } = this.keeper;
    if (onlyHere && !list.some(k => k.key === onlyHere.key)) list.unshift(onlyHere);
    const rows = list.map((k, i) => {
      const row = this.keptRows.get(k.key) ?? new KeptRow(k => this.resume(k));
      this.keptRows.set(k.key, row);
      row.show(k, i);
      return row;
    });
    for (const key of this.keptRows.keys()) if (!list.some(k => k.key === key)) this.keptRows.delete(key);
    $('keptHead').hidden = !list.length;
    $('noSong').hidden = list.length > 0;
    const box = $('kept');
    if (rows.length !== box.children.length || rows.some((r, i) => r.root !== box.children[i])) box.replaceChildren(...rows.map(r => r.root));
    const newest = list[0];
    this.homeSharp.turnTo(newest?.key ?? '');
    rows[0]?.art.append(this.homeSharp.canvas);
    // the words come first
    const pictures = await this.store.pictures();
    // those of the song that was open may not have reached the store yet
    const { song } = this;
    const made = song && this.keptRows.has(song.key) && !pictures.has(song.key) ? await this.pictures.made : null;
    if (made && song === this.song) pictures.set(song!.key, made.small);
    for (const [key, row] of this.keptRows) row.picture(pictures.get(key) ?? drawnFor(row.kept));
    void this.homeBehind.show(rows[0]?.url ?? drawnCover(''));
    if (!newest || this.homeSharp.canvas.dataset.picture === 'here') return;
    const cover = (await this.store.cover(newest.key)) ?? (newest.key === song?.key ? made?.cover : null);
    const bitmap = cover ? await bitmapOf(cover) : null;
    this.homeSharp.put(newest.key, bitmap);
    bitmap?.close();
  }
  private resume(k: Kept): void {
    if (this.keeper.isAheadOf(k.key)) {
      this.showList(); // what could not be written is only here
      return;
    }
    void this.load(
      async () => {
        const bytes = await this.store.file(k.key);
        if (!bytes) throw new Error('kept file is gone');
        return new Song(k.name, bytes, k.key, k);
      },
      k,
      false,
      this.keptRows.get(k.key)?.url,
    );
  }

  private readonly chartRows = new Map<number, ChartRow>();
  /** the song the rows are of */
  private listed: Song | null = null;
  /** `at` = the difficulty that shall be in view: the one just left, or a new one. */
  private showList(at?: number): void {
    const { song } = this;
    if (!song) return;
    const box = $('charts');
    const fresh = song !== this.listed;
    if (fresh) {
      for (const row of this.chartRows.values()) row.root.remove();
      this.chartRows.clear();
      this.listed = song;
    }
    const last = song.place?.index;
    for (const d of song.difficulties) {
      const { index } = d.entry;
      let row = this.chartRows.get(index);
      if (!row) {
        row = new ChartRow(song, d, { open: () => this.openChart(index), setup: () => this.forms.openSetup(song, index) });
        this.chartRows.set(index, row);
        box.insertBefore(row.root, box.lastElementChild); // after the others, before the button at the end
      }
      row.show(index === last);
    }
    for (const [index, row] of this.chartRows) {
      if (song.difficulties.some(d => d.entry.index === index)) continue;
      row.root.remove();
      this.chartRows.delete(index);
    }
    $('toInfo').classList.toggle('changed', song.info.changes().length > 0);
    $<HTMLButtonElement>('toMake').disabled = Forms.sources(song).length === 0;
    this.go('list');
    if (fresh) box.parentElement!.scrollTop = 0;
    this.chartRows.get(at ?? (fresh ? last : undefined) ?? -1)?.root.scrollIntoView({ block: 'nearest' });
  }
  /** What takes its time comes after the list is on the screen: the star ratings, one row at a time. */
  private async fillList(song: Song): Promise<void> {
    const turn = ++this.filling;
    await nextPaint();
    const over = (): boolean => turn !== this.filling || this.song !== song || this.screen !== 'list';
    if (over()) return;
    for (const row of [...this.chartRows.values()]) {
      row.rate();
      await new Promise(r => setTimeout(r));
      if (over()) return;
    }
  }
  private filling = 0;
  private openChart(index: number, time?: number): void {
    this.go('work');
    this.work.open(this.song!, index, time);
  }

  // ---- export, report ----
  private openExport(): void {
    if (!this.song) return;
    this.work.cur?.gestures.cancelAll();
    void this.keeper.flush();
    guardDoubleTap();
    this.sound.close();
    this.card.open(this.song);
  }
  private openReport(): void {
    this.work.cur?.gestures.cancelAll();
    this.before = this.screen;
    const storage = this.store.works === null ? 'asked' : this.store.works ? 'yes' : 'refused';
    $<HTMLTextAreaElement>('reportText').value = reportText(this.song, this.work, storage);
    this.go('report');
  }
}
