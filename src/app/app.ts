/** Which screen is on, and what opens what. */
import { lastNoteTime } from '../core/time';
import { ZipError } from '../core/zip';
import { OPEN_ERROR, READ_ONLY, TEXT } from '../data/text.ko';
import { $, BACK, el } from '../view/dom';
import { audio } from './audio';
import { demoOsz } from './demo';
import { ExportCard } from './export';
import { Keeper } from './keeper';
import { log } from './log';
import { bpmRange, clockText } from './notes';
import { copyReport, reportText } from './report';
import { Song } from './song';
import { type Kept, Store } from './store';
import { Work } from './work';

type Screen = 'home' | 'list' | 'work' | 'report';
const DEMO_NAME = '7K-practice.osz';
const nextPaint = (): Promise<void> => new Promise(r => requestAnimationFrame(() => setTimeout(r)));

export class App {
  song: Song | null = null;
  private screen: Screen = 'home';
  private before: Screen = 'home';
  private busy = false;
  readonly store = new Store(() => this.showKeeping());
  readonly keeper = new Keeper(this.store, () => this.showKeeping());
  readonly work = new Work({
    edited: () => this.keeper.edited(),
    back: () => {
      this.leaveWork();
      this.showList();
    },
    export: () => this.openExport(),
  });
  readonly card = new ExportCard(() => {});

  constructor() {
    $('pick').querySelector('span')!.textContent = TEXT.open;
    $('demo').textContent = TEXT.demo;
    $('listBack').innerHTML = BACK;
    $('listExport').textContent = TEXT.export;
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
      audio.unlock();
      void this.load(async () => new Song(DEMO_NAME, demoOsz(), this.newKey()), null, false);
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
        if (!(e.target as Element | null)?.closest?.('#reportText')) e.preventDefault();
      });
    addEventListener('wheel', e => e.ctrlKey && e.preventDefault(), { passive: false });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) return;
      this.work.stop('here');
      this.work.cur?.gestures.cancelAll();
      this.keeper.closing();
    });
    addEventListener('pagehide', () => this.keeper.closing());
    void this.showKept();
  }
  private newKey(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  // ---- screens ----
  private go(screen: Screen): void {
    this.screen = screen;
    for (const s of ['home', 'list', 'work', 'report']) $(s).classList.toggle('on', s === screen);
    if (screen === 'work') this.work.layout();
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
      this.note('');
      this.showList();
      const only = song.set.difficulties;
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
      const edits = k.added || k.removed ? `+${k.added} −${k.removed}  ·  ` : '';
      text.append(el('b', '', k.name), el('small', '', `${edits}${when.getMonth() + 1}/${when.getDate()} ${two(when.getHours())}:${two(when.getMinutes())}`));
      row.append(text, el('em', '', TEXT.resume));
      row.addEventListener('click', () => {
        void this.load(
          async () => {
            const bytes = await this.store.file(k.key);
            if (!bytes) throw new Error('kept file is gone');
            return new Song(k.name, bytes, k.key, new Map(k.charts.map(c => [c.index, c])));
          },
          k,
          false,
        );
      });
      box.append(row);
    }
  }

  private showList(): void {
    const { song } = this;
    if (!song) return;
    $('fileName').textContent = song.name.replace(/\.(osz|olz)$/i, '');
    const box = $('charts');
    box.replaceChildren();
    const changes = new Map(song.summary().map(c => [c.index, c]));
    for (const d of song.set.difficulties) {
      const { doc } = d;
      const row = el('button', 'item');
      const text = el('span');
      row.append(text);
      if (!doc) {
        text.append(el('b', '', d.entry.name.split('/').pop() ?? ''), el('small', '', OPEN_ERROR[d.error ?? 'bad-data']));
        row.classList.add('off');
        box.append(row);
        continue;
      }
      const { chart, issues, readOnly } = doc;
      const mania = !readOnly.includes('not-mania');
      const last = lastNoteTime(chart.notes) ?? 0;
      const facts = [
        ...(d.nested ? [TEXT.nested] : []),
        ...(mania ? [`${chart.keys}K`, `${chart.notes.length.toLocaleString('en-US')} ${TEXT.notes}`, clockText(last, 0)] : []),
        `BPM ${bpmRange(chart.points, last).text || '?'}`,
        ...(mania && issues.length ? [`${TEXT.uneditable} ${issues.length}`] : []),
      ];
      text.append(el('b', '', doc.info.difficulty || '—'), el('small', '', facts.join('  ·  ')));
      if (readOnly.length) row.append(el('em', '', READ_ONLY[readOnly[0]!]));
      const c = changes.get(d.entry.index);
      if (c) row.append(el('em', 'edits', `+${c.added} −${c.removed}`));
      if (mania) row.addEventListener('click', () => this.openChart(d.entry.index));
      else row.classList.add('off');
      box.append(row);
    }
    this.go('list');
  }
  private openChart(index: number, time?: number): void {
    audio.unlock();
    this.go('work');
    this.work.open(this.song!, index, time);
  }

  // ---- export, report ----
  private openExport(): void {
    if (!this.song) return;
    this.work.cur?.gestures.cancelAll();
    void this.keeper.flush();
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
