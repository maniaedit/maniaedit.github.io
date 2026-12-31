/**
 * The export card. A page of its own simply downloads. The host of the page may offer `claude.use('downloads')`: it can be missing, take a minute to
 * answer, or be declined. Nothing is called exported before the save has resolved.
 */
import { EXPORT, LOOK, SAVE } from '../data/config';
import { FIELD, TEXT } from '../data/text.ko';
import { $, el, guardDoubleTap } from '../view/dom';
import { oneDigit } from '../view/fields';
import { backButton, enter, face, ICON, reword } from '../view/look';
import { previewText } from './forms';
import { log } from './log';
import { exportName } from './notes';
import { ground, paint } from './rows';
import type { Change, SongValues } from './settings';
import type { Song } from './song';

interface Downloads {
  save(request: { filename: string; data: Blob }): Promise<unknown>;
}
declare global {
  interface Window {
    claude?: { use?: (name: string) => Promise<unknown> };
  }
}

const codeOf = (e: unknown): string => String((e as { code?: unknown } | null)?.code ?? '');

const shown = ({ field }: Change, v: string | number): string =>
  field === 'keys' ? `${v}K` : field === 'preview' ? previewText(v as number) || TEXT.none : typeof v === 'number' ? oneDigit(v) : v || TEXT.none;

/** "OD 8.0 → 8.5". Of the tags, only those that came or went. */
function changeLine(c: Change, mixed: boolean): HTMLElement {
  const line = el('div', 'change');
  line.append(el('i', '', FIELD[c.field]));
  if (c.field === 'tags' && !mixed) {
    const [from, to] = [c.from, c.to].map(t => String(t).split(' ').filter(Boolean)) as [string[], string[]];
    const gone = from.filter(t => !to.includes(t));
    const come = to.filter(t => !from.includes(t));
    if (gone.length + come.length) {
      const words = el('span');
      if (come.length) words.append(el('b', 'plus', `+ ${come.join(' ')}`));
      if (gone.length) words.append(el('b', 'minus', `− ${gone.join(' ')}`));
      line.append(words);
      return line;
    }
  }
  const values = el('span');
  values.append(el('s', '', mixed ? TEXT.mixed : shown(c, c.from)), ' → ', el('b', '', shown(c, c.to)));
  line.append(values);
  return line;
}

export class ExportCard {
  private downloads: Downloads | null = null;
  private asking = true;
  private song: Song | null = null;
  private file: { name: string; bytes: Uint8Array } | null = null;
  private busy = false;
  private saves = 0;
  private savingSince = 0;
  /** the host lets no .osz through: the same bytes go out as .zip */
  private zipOnly = false;
  private turn = 0;
  /** how a save ended while its card was closed: shown the next time, unless the song has changed since */
  private unseen: { song: Song; revision: number; result: [string, string] } | null = null;

  constructor(private readonly exported: () => void) {
    $('sheetHead').textContent = TEXT.export;
    backButton($('sheetClose'), TEXT.close);
    face($('sheetSave'), ICON.save, TEXT.save);
    $('sheetClose').addEventListener('click', () => this.close());
    // a real click: the host and the share sheet accept nothing less
    $('sheetSave').addEventListener('click', () => void this.save());
    void this.ask();
  }

  private async ask(): Promise<void> {
    let answer: unknown = null;
    try {
      if (window.claude?.use) {
        const late = new Promise<null>(r => setTimeout(() => r(null), EXPORT.waitMs));
        const asked = window.claude.use('downloads');
        answer = await Promise.race([asked, late]);
        // an answer after the wait still counts
        if (!answer) void asked.then(d => this.settle(d), () => {});
      }
    } catch (e) {
      log.error('downloads', e);
    }
    this.settle(answer);
  }
  private settle(answer: unknown): void {
    const ok = typeof (answer as Downloads | null)?.save === 'function';
    this.downloads = ok ? (answer as Downloads) : null;
    this.asking = false;
    log.downloads = ok ? 'yes' : this.plain ? 'link' : 'no';
    if (!this.busy) this.show();
  }

  get isOpen(): boolean {
    return $('sheet').classList.contains('on');
  }
  open(song: Song): void {
    this.song = song;
    this.file = null;
    if (this.busy && performance.now() - this.savingSince > EXPORT.hungMs) {
      this.busy = false; // the host never answered
      this.saves++;
    }
    const turn = ++this.turn;
    $('sheetList').replaceChildren(...this.changes(song));
    $('sheetList').scrollTop = 0;
    $('sheetFacts').textContent = this.facts(song).join('\n');
    enter($('sheet'));
    $('sheet').classList.add('on');
    for (const row of $('sheetList').querySelectorAll<HTMLElement>('.item')) {
      const { offsetHeight: h } = row;
      if (h * LOOK.leanTan > LOOK.leanPx) row.style.setProperty('--lean', `skewX(${-Math.atan(LOOK.leanPx / h)}rad)`);
    }
    this.say(this.busy ? TEXT.saving : TEXT.preparing);
    this.show();
    if (this.busy) return; // the save of a moment ago still runs: its end opens the card anew
    // built before the button is pressed, so that the press itself can save
    setTimeout(() => {
      if (turn !== this.turn) return;
      try {
        this.file = { name: exportName(song.name, EXPORT.suffix, EXPORT.maxNameChars), bytes: song.export() };
        const { unseen } = this;
        this.unseen = null;
        if (unseen?.song === song && unseen.revision === song.revision) this.say(...unseen.result);
        else if (this.zipOnly) this.say(TEXT.zipOnly, 'bad');
        else this.say('');
        void this.colour(song, turn);
      } catch (e) {
        log.error('export', e);
        log.export = 'build failed';
        this.say(TEXT.buildFailed, 'bad');
      }
      this.show();
    }, SAVE.quietMs / 4);
  }
  close(): void {
    this.turn++;
    $('sheet').classList.remove('on');
    guardDoubleTap();
  }

  /** The rows get the colours of the list one by one, for a rating may take its time. */
  private async colour(song: Song, turn: number): Promise<void> {
    for (const row of document.querySelectorAll<HTMLElement>('#sheetList [data-index]')) {
      await new Promise(r => setTimeout(r));
      if (turn !== this.turn) return;
      const stars = song.stars(Number(row.dataset.index));
      if (stars !== null) paint(row, stars);
    }
  }

  /** Everything the new file has that the opened one has not. */
  private changes(song: Song): HTMLElement[] {
    const out: HTMLElement[] = [];
    const block = (name: string, marks: HTMLElement[], changes: readonly Change[], mixed: (c: Change) => boolean = () => false): HTMLElement => {
      const row = el('div', 'item');
      const head = el('div', 'diff');
      head.append(el('b', '', name), ...marks);
      const words = el('div', 'words');
      words.append(head, ...changes.map(c => changeLine(c, mixed(c))));
      row.append(ground(), words);
      row.style.setProperty('--i', String(Math.min(out.length, LOOK.enterRows)));
      out.push(row);
      return row;
    };
    const info = song.info.changes();
    if (info.length) block(TEXT.info, [], info, c => song.info.get(c.field as keyof SongValues).mixed);
    for (const c of song.summary()) {
      const marks = c.made
        ? [el('em', '', TEXT.isNew), el('span', '', `${c.notes.toLocaleString('en-US')} ${TEXT.notes}`)]
        : c.added || c.removed ? [el('span', 'plus', `+${c.added}`), el('span', 'minus', `−${c.removed}`)] : [];
      // all that a new one has is new
      block(c.name || '—', marks, c.made ? [] : c.changes).dataset.index = String(c.index);
    }
    return out.length ? out : [el('p', 'none', TEXT.unchanged)];
  }

  /** What goes wrong with this file, or does not go along. */
  private facts(song: Song): string[] {
    const { difficulties, clashes } = song.set;
    const out: string[] = [];
    if (clashes.length) out.push(`${TEXT.clash} ${clashes[0]!.split('/').pop()}`);
    // what was made there would be missing in lazer
    for (const c of song.summary()) {
      const d = difficulties.find(d => d.entry.index === c.index);
      if (d?.nested) out.push(`${TEXT.ignored} ${d.entry.name.slice(song.set.root.length)}`);
    }
    if (difficulties.some(d => d.doc && !d.audio)) out.push(TEXT.noAudio);
    if (song.info.changes().length && song.leftAlone.length) out.push(`${TEXT.leftAlone} ${song.leftAlone.length}`);
    if (song.losesStoryboard) out.push(TEXT.noStoryboard);
    return out;
  }

  /** the name the file will really have */
  private nameOut(song: Song): string {
    return exportName(song.name, EXPORT.suffix, EXPORT.maxNameChars) + (this.zipOnly ? '.zip' : '');
  }
  private say(text: string, kind = ''): void {
    $('sheetState').textContent = text;
    $('sheetState').className = kind;
  }
  private blob(): Blob {
    return new Blob([this.file!.bytes as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' });
  }
  private shareData(): ShareData | null {
    if (!this.file) return null;
    try {
      const data = { files: [new File([this.blob()], this.file.name, { type: 'application/octet-stream' })] };
      return navigator.canShare?.(data) ? data : null;
    } catch {
      return null;
    }
  }
  /** An ordinary web page: there is no host to ask, the browser downloads. Inside a frame that may be forbidden, silently. */
  private get plain(): boolean {
    return !window.claude && window.top === window.self;
  }
  private download(name: string): void {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(this.blob());
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), EXPORT.linkMs);
  }
  private show(): void {
    if (!this.isOpen) return;
    if (this.song) $('sheetName').textContent = this.nameOut(this.song);
    const b = $<HTMLButtonElement>('sheetSave');
    b.disabled = this.busy || !this.file || this.asking;
    reword(b, this.asking ? TEXT.preparing : this.zipOnly ? TEXT.saveZip : TEXT.save);
    if (this.file && !this.asking && !this.downloads && !this.plain && !this.busy) {
      if (this.shareData()) reword(b, TEXT.share);
      else {
        b.disabled = true;
        this.say(TEXT.notPossible, 'bad');
        log.export = 'not possible';
      }
    }
  }

  private async save(): Promise<void> {
    if (this.busy || !this.file || !this.song) return;
    const { turn, song, file } = this;
    if (this.plain) {
      try {
        this.download(file.name);
        log.export = `started ${file.bytes.length} B`;
        this.say(TEXT.started);
      } catch (e) {
        log.export = 'failed link';
        log.error('save', e);
        this.say(TEXT.notSaved, 'bad');
      }
      return;
    }
    const { revision } = song;
    this.busy = true;
    const id = ++this.saves;
    this.savingSince = performance.now();
    this.say(TEXT.saving);
    this.show();
    let result: [string, string];
    try {
      if (this.downloads) {
        await this.downloads.save({ filename: this.nameOut(song), data: this.blob() });
      } else {
        const data = this.shareData();
        if (!data) throw new Error('no way to save');
        await navigator.share(data);
      }
      result = [this.zipOnly ? TEXT.savedZip : TEXT.saved, 'good'];
      log.export = `saved${this.zipOnly ? ' as zip' : ''} ${file.bytes.length} B`;
      this.exported();
    } catch (e) {
      const code = codeOf(e);
      const declined = code === 'declined' || (e as Error | null)?.name === 'AbortError';
      log.export = declined ? 'declined' : `failed ${code || ((e as Error | null)?.name ?? '?')}`;
      if (!declined) log.error('save', e);
      const blocked = !this.zipOnly && (code === 'rejected_extension' || code === 'extension_not_enabled');
      if (blocked) this.zipOnly = true;
      result = declined ? [TEXT.declined, 'bad'] : blocked ? [TEXT.zipOnly, 'bad'] : [TEXT.notSaved, 'bad'];
    }
    if (id !== this.saves) return;
    this.busy = false;
    if (turn !== this.turn) {
      this.unseen = { song, revision, result };
      if (this.isOpen) this.open(this.song);
      return;
    }
    this.say(...result);
    this.show();
  }
}
