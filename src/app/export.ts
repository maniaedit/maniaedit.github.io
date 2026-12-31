/**
 * The export card. A page of its own simply downloads. The host of the page may offer `claude.use('downloads')`: it can be missing, take a minute to
 * answer, or be declined. Nothing is called exported before the save has resolved.
 */
import { EXPORT, SAVE } from '../data/config';
import { TEXT } from '../data/text.ko';
import { $, el } from '../view/dom';
import { log } from './log';
import { exportName } from './notes';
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
    $('sheetClose').textContent = TEXT.close;
    $('sheetClose').addEventListener('click', () => this.close());
    document.querySelector('.shade')!.addEventListener('click', () => this.close());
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
    const list = $('sheetList');
    list.replaceChildren();
    const changes = song.summary();
    for (const c of changes) {
      const row = el('div', 'diff');
      row.append(el('b', '', c.name || '—'), el('span', 'plus', `+${c.added}`), el('span', 'minus', `−${c.removed}`));
      list.append(row);
    }
    if (!changes.length) list.append(el('div', 'diff none', TEXT.unchanged));
    $('sheetFacts').textContent = this.facts(song, changes.length > 0).join('\n');
    $('sheet').classList.add('on');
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
  }

  /** What osu!lazer will make of the file. It asks the first .osu for the ID of the set. */
  private facts(song: Song, edited: boolean): string[] {
    const { difficulties, renamed, clashes } = song.set;
    const out: string[] = [];
    if (clashes.length) out.push(`${TEXT.clash} ${clashes[0]!.split('/').pop()}`);
    else if (edited) out.push((difficulties[0]?.doc?.info.beatmapSetId ?? 0) > 0 ? TEXT.replaces : TEXT.another);
    if (difficulties.some(d => d.doc && !d.audio)) out.push(TEXT.noAudio);
    if (renamed.size) out.push(`${TEXT.repaired} ${renamed.size}`);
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
    b.textContent = this.asking ? TEXT.preparing : this.zipOnly ? TEXT.saveZip : TEXT.save;
    if (this.file && !this.asking && !this.downloads && !this.plain && !this.busy) {
      if (this.shareData()) b.textContent = TEXT.share;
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
