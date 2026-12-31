/** Which screen is on, and what opens what. */
import { lastNoteTime } from '../core/time';
import { ZipError } from '../core/zip';
import { FORM } from '../data/config';
import { OPEN_ERROR, READ_ONLY, TEXT } from '../data/text.ko';
import { $, BACK, el, guardDoubleTap, press, swallow, watchDoubleTaps } from '../view/dom';
import { showWritten, SLIDERS } from '../view/fields';
import { audio } from './audio';
import { demoOsz } from './demo';
import { ExportCard } from './export';
import { Forms } from './forms';
import { Keeper } from './keeper';
import { log } from './log';
import { bpmRange, clockText } from './notes';
import { Pictures } from './pictures';
import { copyReport, reportText } from './report';
import { Song } from './song';
import { SoundPanel } from './sound-panel';
import { type Kept, Store } from './store';
import { Work } from './work';

const SCREENS = ['home', 'list', 'setup', 'info', 'make', 'work', 'report'] as const;
type Screen = (typeof SCREENS)[number];
const DEMO_NAME = '7K-practice.osz';
const DEMO_KEY = 'practice-';
const nextPaint = (): Promise<void> => new Promise(r => requestAnimationFrame(() => setTimeout(r)));

export class App {
  song: Song | null = null;
  private screen: Screen = 'home';
  private before: Screen = 'home';
  private busy = false;
  readonly store = new Store(() => this.showKeeping(), k => {
    if (!k.key.startsWith(DEMO_KEY)) return null;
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

  constructor() {
    watchDoubleTaps();
    // Next to the open sound panel: on the work screen the strip and the buttons do their work and it stays, so that
    // PLAY can be tried while the wait is set. A touch on the chart, or on any other screen, closes it and does no more.
    document.addEventListener('pointerdown', e => {
      const at = e.target as Element;
      if (!this.sound.open || at.closest('#sound, [data-sound]') || (this.screen === 'work' && !at.closest('#stage'))) return;
      swallow(e);
      this.sound.toggle(false);
      guardDoubleTap();
      if (this.screen === 'work') this.work.ignore(e.pointerId);
    }, true);
    for (const b of document.querySelectorAll<HTMLElement>('[data-sound]')) {
      b.setAttribute('aria-label', TEXT.sound);
      press(b, () => {
        this.work.cur?.gestures.cancelAll();
        this.sound.toggle(!this.sound.open, (this.screen === 'work' ? $('stage').getBoundingClientRect().top : b.getBoundingClientRect().bottom));
        guardDoubleTap();
      });
    }
    $('pick').querySelector('span')!.textContent = TEXT.open;
    $('demo').textContent = TEXT.demo;
    $('listBack').innerHTML = BACK;
    $('listExport').textContent = TEXT.export;
    $('toInfo').textContent = TEXT.info;
    $('toMake').textContent = TEXT.make;
    $('toInfo').addEventListener('click', () => this.song && this.forms.openInfo(this.song));
    $('toMake').addEventListener('click', () => this.song && this.forms.openMake(this.song, 'blank'));
    $('reportClose').textContent = TEXT.close;
    $('reportCopy').textContent = TEXT.copy;
    for (const b of document.querySelectorAll('[data-report]')) {
      b.textContent = TEXT.report;
      b.addEventListener('click', () => this.openReport());
    }
    $('reportClose').addEventListener('click', () => this.go(this.before));
    $('reportCopy').addEventListener('click', copyReport); // a real click: the clipboard accepts nothing less
    $('listExport').addEventListener('click', () => this.openExport());
    $('listBack').addEventListener('click', () => void this.goHome());
    $('demo').addEventListener('click', () => {
      void this.load(async () => new Song(DEMO_NAME, demoOsz(), DEMO_KEY + this.newKey()), null, false);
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
    guardDoubleTap();
    this.sound.toggle(false);
    this.screen = screen;
    for (const s of SCREENS) $(s).classList.toggle('on', s === screen);
    if (screen === 'work') this.work.layout();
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
  private async load(make: () => Promise<Song>, old: Kept | null, keepNow: boolean): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.note(TEXT.opening);
    $('kept').hidden = true;
    await nextPaint();
    try {
      const t0 = performance.now();
      const song = await make();
      log.openMs = Math.round(performance.now() - t0);
      if (!song.set.difficulties.length) throw Object.assign(new Error(), { code: 'no-charts' });
      this.song = song;
      this.keeper.open(song, old, keepNow);
      void this.pictures.open(song).then(small => this.keeper.describe(song, small));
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
    $('kept').hidden = false;
    this.busy = false;
  }

  private async showKept(): Promise<void> {
    const list = await this.store.list();
    const box = $('kept');
    box.replaceChildren();
    for (const k of list) {
      const row = el('button', 'item');
      const text = el('span');
      const when = new Date(Math.max(k.openedAt, k.editedAt));
      const two = (n: number): string => String(n).padStart(2, '0');
      const edits = [
        ...(k.added || k.removed ? [`+${k.added} −${k.removed}`] : []),
        ...(k.made.length ? [`${TEXT.make} ${k.made.length}`] : []),
        // a chart without other notes is kept for its key count
        ...(k.settings.length || Object.keys(k.info).length || (k.charts.length && !k.added && !k.removed) ? [TEXT.settings] : []),
        '',
      ].join('  ·  ');
      text.append(el('b', '', k.name), el('small', '', `${edits}${when.getMonth() + 1}/${when.getDate()} ${two(when.getHours())}:${two(when.getMinutes())}`));
      row.append(text, el('em', '', TEXT.resume));
      row.addEventListener('click', () => {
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
        );
      });
      box.append(row);
    }
  }

  /** `at` = the difficulty that shall be in view: the one just left, or a new one. */
  private showList(at?: number): void {
    const { song } = this;
    if (!song) return;
    $('fileName').textContent = song.name.replace(/\.(osz|olz)$/i, '');
    const box = $('charts');
    box.replaceChildren();
    const changes = new Map(song.summary().map(c => [c.index, c]));
    let seen: HTMLElement | null = null;
    for (const d of song.difficulties) {
      const { doc } = d;
      const { index } = d.entry;
      const row = el('div', 'item');
      const open = el('button', 'open') as HTMLButtonElement;
      const marks = el('span', 'marks');
      row.append(open);
      box.append(row);
      if (!doc) {
        open.append(el('b', '', d.entry.name.split('/').pop() ?? ''), el('small', '', OPEN_ERROR[d.error ?? 'bad-data']));
        open.disabled = true;
        continue;
      }
      const { chart, issues, readOnly } = doc;
      const mania = song.isMania(index);
      const notes = song.notesOf(index);
      const last = lastNoteTime(notes) ?? 0;
      const facts = [
        ...(d.nested ? [TEXT.nested] : []),
        ...(mania ? [`${song.keys(index).value}K`, `${notes.length.toLocaleString('en-US')} ${TEXT.notes}`, clockText(last, 0)] : []),
        `BPM ${bpmRange(chart.points, last).text || '?'}`,
        ...(mania && issues.length ? [`${TEXT.uneditable} ${issues.length}`] : []),
      ];
      const c = changes.get(index);
      if (c?.made) marks.append(el('em', 'edits', TEXT.isNew));
      if (c && (c.added || c.removed)) marks.append(el('em', 'edits', `+${c.added} −${c.removed}`));
      if (c?.changes.length) marks.append(el('em', 'edits', TEXT.settings));
      if (song.sharesName(index)) marks.append(el('em', 'alert', TEXT.sameName));
      if (readOnly.length) marks.append(el('em', '', READ_ONLY[readOnly[0]!]));
      open.append(el('b', '', song.nameOf(index) || '—'), el('small', '', facts.join('  ·  ')), marks);
      if (mania) open.addEventListener('click', () => this.openChart(index));
      else open.disabled = true;
      if (song.settings(index)) {
        const gear = el('button', 'gear');
        gear.innerHTML = SLIDERS;
        gear.setAttribute('aria-label', TEXT.setup);
        gear.addEventListener('click', () => this.forms.openSetup(song, index));
        row.append(gear);
      }
      if (index === at) seen = row;
    }
    $('toInfo').classList.toggle('changed', song.info.changes().length > 0);
    $<HTMLButtonElement>('toMake').disabled = Forms.sources(song).length === 0;
    this.go('list');
    seen?.scrollIntoView({ block: 'nearest' });
  }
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
    this.sound.toggle(false);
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
