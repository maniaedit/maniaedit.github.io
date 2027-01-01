/** The screens behind the list: settings of a difficulty, of the whole song, and a new difficulty. Everything counts at once. */
import { OSU } from '../core/numbers';
import { starText } from '../core/stars';
import { FORM } from '../data/config';
import { FIELD, PROBLEM, READ_ONLY, TEXT } from '../data/text.ko';
import { $, el, guardDoubleTap } from '../view/dom';
import { KeyChips, NumberField, TextField, type TextSource } from '../view/fields';
import { Cover, ICON, iconButton, ratedField, tile } from '../view/look';
import { clockText, parseClock } from './notes';
import { factsOf } from './rows';
import { type ChartValues, romanised, type Settings, type SongValues, type Values } from './settings';
import type { Song } from './song';

/** A question before something is deleted. Anything but the answer closes it. */
class Ask {
  private act: () => void = () => {};
  constructor() {
    $('askNo').textContent = TEXT.cancel;
    $('askNo').addEventListener('click', () => this.close());
    $('ask').querySelector('.shade')!.addEventListener('click', () => this.close());
    $('askYes').addEventListener('click', () => {
      const { act } = this;
      this.close();
      act();
    });
  }
  open(text: string, more: string, yes: string, act: () => void): void {
    this.act = act;
    $('askText').textContent = text;
    $('askMore').textContent = more;
    $('askYes').textContent = yes;
    $('ask').classList.add('on');
    guardDoubleTap();
  }
  close(): void {
    this.act = () => {};
    $('ask').classList.remove('on');
    guardDoubleTap();
  }
}

const noPreview = OSU.defaultPreviewTime;
export const previewText = (ms: number): string => (ms === noPreview ? '' : clockText(ms));

/** A field for one of the settings. `read` returns null for a text that means nothing. */
function sourceOf<V extends Partial<Values>, K extends keyof V & keyof Values>(s: Settings<V>, field: K, show: (value: V[K]) => string, read: (text: string) => V[K] | null): TextSource {
  const now = (): (() => void) => {
    const own = s.values[field];
    return () => void (own === undefined ? s.reset(field) : s.set(field, own as V[K]));
  };
  let before = now();
  return {
    get: () => {
      const { value, changed, mixed } = s.get(field);
      return { text: show(value), changed, mixed };
    },
    begin: () => (before = now()),
    set: text => {
      const value = read(text);
      const problem = value === null ? 'not-a-time' : s.set(field, value);
      if (problem) before(); // not the half of a name that was fine
      return problem && PROBLEM[problem];
    },
    reset: () => {
      const undo = now();
      const problem = s.reset(field);
      return problem ? PROBLEM[problem] : undo;
    },
    ...(field === 'title' || field === 'artist' ? { strip: romanised } : {}),
  };
}
const same = (text: string): string => text;
const nameOf = (s: Settings<ChartValues>): TextSource => sourceOf(s, 'name', same, same);
const previewOf = (s: Settings<SongValues>): TextSource =>
  sourceOf(s, 'preview', previewText, text => (text.trim() === '' ? noPreview : parseClock(text)));

export interface FormsOn {
  go(screen: 'setup' | 'info' | 'make'): void;
  /** back to the list */
  back(index?: number): void;
  edited(): void;
  open(index: number): void;
}

export class Forms {
  private readonly ask = new Ask();
  readonly covers: Record<'setup' | 'info' | 'make', Cover>;
  private readonly star = el('strong');
  private song!: Song;
  private index = 0;
  // --- the new difficulty that is being thought up ---
  private kind: 'blank' | 'copy' = 'blank';
  private source = 0;
  /** null = as the source */
  private keys: number | null = null;
  /** null = the suggested one */
  private name: string | null = null;

  constructor(private readonly on: FormsOn) {
    const cover = (id: 'setup' | 'info' | 'make'): Cover => {
      iconButton($(`${id}Back`), ICON.back, TEXT.back);
      $(`${id}Back`).addEventListener('click', () => on.back(id === 'setup' ? this.index : undefined));
      return new Cover($(id).querySelector('.cover')!, TEXT[id]);
    };
    this.covers = { setup: cover('setup'), info: cover('info'), make: cover('make') };
    $('setupStar').innerHTML = ICON.star;
    $('setupStar').append(this.star);
    tile($('setupRemove'), ICON.remove, TEXT.remove);
    tile($('setupCopy'), ICON.copy, TEXT.copy);
    tile($('setupOpen'), ICON.edit, TEXT.openChart);
    tile($('makeGo'), ICON.make, TEXT.makeNow);
    $('setupOpen').addEventListener('click', () => on.open(this.index));
    $('setupCopy').addEventListener('click', () => this.openMake(this.song, 'copy', this.index));
    $('setupRemove').addEventListener('click', () => {
      const { song, index } = this;
      this.ask.open(`${song.nameOf(index)} ${TEXT.remove}`, this.countText(song.notesOf(index).length), TEXT.remove, () => {
        song.remove(index);
        on.edited();
        on.back();
      });
    });
    $('makeGo').addEventListener('click', () => this.make());
  }
  private countText(n: number): string {
    return `${n.toLocaleString('en-US')} ${TEXT.notes}`;
  }

  /** From its top. What is not on the screen does not scroll, so that comes second. */
  private show(screen: 'setup' | 'info' | 'make'): void {
    this.on.go(screen);
    $(screen).querySelector('.scroll')!.scrollTop = 0;
  }

  // ---- one difficulty ----
  openSetup(song: Song, index: number): void {
    this.song = song;
    this.index = index;
    const settings = song.settings(index)!;
    const box = $('setupFields');
    const edited = (): void => this.on.edited();
    const name = new TextField(FIELD.name, nameOf(settings), edited);
    const numbers = (['hp', 'od'] as const).map(f =>
      new NumberField(FIELD[f], { get: () => settings.get(f), set: v => void settings.set(f, v), reset: () => void settings.reset(f) }, edited));
    const chips = new KeyChips(FIELD.keys, k => this.chooseKeys(k, showKeys));
    const showKeys = (): void => {
      const { value, original } = song.keys(index);
      chips.show(value, original, song.canSetKeys(index) ? '' : this.whyNoKeys());
      $('setupFacts').textContent = `${value}K\u00a0· ${factsOf(song, index)}`;
      this.rate();
    };
    showKeys();
    for (const f of [name, ...numbers]) f.show();
    box.replaceChildren(name.root, chips.root, ...numbers.map(n => n.root));
    $('setupRemove').hidden = !song.isMade(index);
    $<HTMLButtonElement>('setupCopy').disabled = !song.canCopy(index);
    this.show('setup');
  }
  /** The rating of now. It may take its time, so it comes after the rest is on the screen; its place is kept. */
  private rate(): void {
    const { song, index } = this;
    const band = $('setupStar');
    band.classList.remove('known');
    setTimeout(() => {
      if (this.song !== song || this.index !== index || !$('setup').classList.contains('on')) return;
      const stars = song.stars(index);
      const doc = song.difficulties.find(d => d.entry.index === index)?.doc;
      if (stars === null || !doc) return;
      this.star.textContent = starText(stars);
      Object.assign(band.style, doc.readOnly.length ? { color: '', background: '' } : ratedField(stars));
      band.classList.add('known');
    });
  }
  private whyNoKeys(): string {
    const doc = this.song.difficulties.find(d => d.entry.index === this.index)!.doc!;
    return doc.readOnly[0] ? READ_ONLY[doc.readOnly[0]] : `${TEXT.uneditable} ${doc.issues.length}`;
  }
  private chooseKeys(keys: number, show: () => void): void {
    const { song, index } = this;
    const now = song.keys(index).value;
    if (keys === now) return;
    const change = (): void => {
      if (song.setKeys(index, keys)) this.on.edited();
      show();
    };
    const lost = song.notesLost(index, keys);
    if (lost) this.ask.open(`${this.countText(lost)} ${TEXT.remove}`, `${now}K → ${keys}K`, TEXT.remove, change);
    else change();
  }

  // ---- the whole song ----
  openInfo(song: Song): void {
    this.song = song;
    const { info } = song;
    const edited = (): void => {
      this.covers.info.of(song.heading);
      this.on.edited();
    };
    const text = (f: Exclude<keyof SongValues, 'preview'>): TextField => new TextField(FIELD[f], sourceOf(info, f, same, same), edited, { lines: f === 'tags' });
    const { place } = song;
    let beside: HTMLElement | undefined;
    if (place) {
      beside = el('button', 'place', TEXT.place);
      beside.append(el('span', '', clockText(place.time)));
      beside.addEventListener('pointerdown', e => e.preventDefault());
      beside.addEventListener('click', () => {
        info.set('preview', place.time);
        preview.show();
        edited();
      });
    }
    const preview = new TextField(FIELD.preview, previewOf(info), edited, { mode: 'decimal', select: () => true, beside });
    preview.input.placeholder = TEXT.none;
    const fields = [preview, text('artistUnicode'), text('artist'), text('titleUnicode'), text('title'), text('creator'), text('source'), text('tags')];
    for (const f of fields) f.show();
    const [p, a, ra, t, rt, creator, source, tags] = fields.map(f => f.root) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
    const pair = el('div', 'pair');
    pair.append(creator, source);
    const left = song.leftAlone.length;
    $('infoFields').replaceChildren(...(left ? [el('p', 'warn', `${TEXT.leftAlone} ${left}`)] : []), p, a, ra, t, rt, pair, tags);
    this.show('info');
    for (const f of fields) f.fit();
  }

  // ---- a new one ----
  /** Without a source: the difficulty that was last in EDIT, or else the first that will do, mania before others. */
  openMake(song: Song, kind: 'blank' | 'copy', source?: number): void {
    this.song = song;
    this.kind = kind;
    this.keys = this.name = null;
    const all = Forms.sources(song);
    const last = song.place?.index;
    this.source = source ?? (last !== undefined && all.includes(last) ? last : (all.find(i => song.isMania(i)) ?? all[0]!));

    const kinds = el('div', 'cells two');
    for (const [k, label] of [['blank', TEXT.blank], ['copy', TEXT.copy]] as const) {
      const b = el('button', '', label);
      b.dataset.kind = k;
      b.addEventListener('click', () => {
        this.kind = k;
        this.showMake();
      });
      kinds.append(b);
    }
    const pick = el('select') as HTMLSelectElement;
    pick.setAttribute('aria-label', TEXT.source);
    for (const i of all) {
      const o = el('option', '', this.label(i)) as HTMLOptionElement;
      o.value = String(i);
      pick.append(o);
    }
    pick.value = String(this.source);
    pick.addEventListener('change', () => {
      this.source = Number(pick.value);
      this.showMake();
    });
    const from = el('div', 'field');
    const head = el('div', 'head');
    head.append(el('b', '', TEXT.source));
    const box = el('div', 'box pick');
    box.append(pick);
    from.append(head, box);

    this.makeKeys = new KeyChips(FIELD.keys, k => {
      this.keys = k;
      this.showMake();
    });
    this.makeName = new TextField(FIELD.name, {
      get: () => ({ text: this.name ?? this.suggested(), changed: this.name !== null, mixed: false }),
      begin: () => {},
      set: text => {
        this.name = text;
        const problem = this.song.checkName(text);
        return problem && PROBLEM[problem];
      },
      reset: () => {
        const { name } = this;
        this.name = null;
        return () => (this.name = name);
      },
    }, () => this.showGo(), { select: () => this.name === null });
    $('makeFields').replaceChildren(kinds, ...(all.length > 1 ? [from] : []), this.makeKeys.root, this.makeName.root);
    this.showMake();
    this.show('make');
  }
  private makeKeys!: KeyChips;
  private makeName!: TextField;

  /** Difficulties a new one can be made from. */
  static sources(song: Song): number[] {
    return song.difficulties.map(d => d.entry.index).filter(i => song.canBlank(i) || song.canCopy(i));
  }
  private label(index: number): string {
    const { song } = this;
    const name = song.nameOf(index) || '—';
    return song.isMania(index) ? `[${song.keys(index).value}K] ${name}` : name;
  }
  /** Of the source, where that is a number a new chart can have. */
  private get wantedKeys(): number {
    const { min, max } = OSU.editableKeys;
    const { value } = this.song.keys(this.source);
    return this.keys ?? (this.song.isMania(this.source) && value >= min && value <= max ? value : FORM.newKeys);
  }
  private suggested(): string {
    return this.song.suggestName(this.source, this.kind, this.wantedKeys);
  }
  private showMake(): void {
    const { song, source } = this;
    const can = { blank: song.canBlank(source), copy: song.canCopy(source) };
    if (!can[this.kind]) this.kind = can.blank ? 'blank' : 'copy';
    for (const b of document.querySelectorAll<HTMLButtonElement>('#makeFields [data-kind]')) {
      const k = b.dataset.kind as 'blank' | 'copy';
      b.disabled = !can[k];
      b.classList.toggle('on', k === this.kind);
      b.setAttribute('aria-pressed', String(k === this.kind));
    }
    const { wantedKeys: keys } = this;
    const copy = this.kind === 'copy';
    this.makeKeys.root.hidden = copy && !song.canSetKeys(source);
    const lost = copy && song.canSetKeys(source) ? song.notesLost(source, keys) : 0;
    this.makeKeys.show(keys, copy ? song.keys(source).value : null, '', lost ? `−${this.countText(lost)}` : '');
    if (this.name === null) this.makeName.show();
    this.showGo();
  }
  private showGo(): void {
    $<HTMLButtonElement>('makeGo').disabled = this.song.checkName(this.name ?? this.suggested()) !== null;
  }
  private make(): void {
    const { song, source, kind } = this;
    const name = this.name ?? this.suggested();
    if (song.checkName(name)) return;
    const index = kind === 'copy' ? song.copy(source, name, song.canSetKeys(source) ? this.wantedKeys : undefined) : song.blank(source, this.wantedKeys, name);
    this.on.edited();
    // a copy of what can only be looked at, or that is no mania, is nothing to go into EDIT with
    if (song.difficulties.at(-1)!.doc!.readOnly.length) this.on.back(index);
    else this.on.open(index);
  }
}
