/** The work screen: EDIT and PLAY share the strip and the canvas. */
import type { Changed, Divisor } from '../core/time';
import { readEntry } from '../core/zip';
import { GRID, RATE } from '../core/numbers';
import { EDIT, FRAMES, PLAY, WAIT } from '../data/config';
import { TEXT } from '../data/text.ko';
import type { Clip } from '../view/clip';
import { $, type Act, el, eventTime, press as pressAnywhere, pressAndLift, type Repeat } from '../view/dom';
import { EditDrawer } from '../view/edit-draw';
import { clamp, type EditView } from '../view/edit-view';
import { Frames } from '../view/frames';
import { Gestures } from '../view/gestures';
import { HitLight } from '../view/hit-light';
import { ICON, iconButton, reword, tile } from '../view/look';
import { Paint } from '../view/paint';
import { PlayDrag } from '../view/play-drag';
import { type PlayChart, PlayDrawer } from '../view/play-draw';
import { Strip } from '../view/strip';
import { audio, soundType } from './audio';
import { log } from './log';
import { clockText, rateText } from './notes';
import { Player } from './player';
import { prefs, setPrefs } from './prefs';
import { warmUp } from './song-sound';
import type { OpenChart, Song } from './song';

type Tool = keyof typeof TEXT.tools;
const TOOL_ICON: Record<Tool, string> = { copy: ICON.copy, paste: ICON.paste, del: ICON.remove, flip: ICON.flip };

interface Current {
  song: Song;
  index: number;
  open: OpenChart;
  gestures: Gestures;
  drawer: EditDrawer;
}

function buzz(ms: number): void {
  try {
    if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(ms);
  } catch { /* refused */ }
}

export class Work {
  private readonly root = $('work');
  private readonly stage = $('stage');
  private readonly paint = new Paint($<HTMLCanvasElement>('cv'), $<HTMLCanvasElement>('cvBelow'));
  private readonly frames = new Frames(t => this.frame(t));
  private readonly playDrawer = new PlayDrawer(this.paint);
  private readonly light = new HitLight(this.paint);
  private readonly strip: Strip;
  /** a finger on the chart while it plays */
  private readonly drag = new PlayDrag({
    may: () => !this.strip.busy,
    start: () => {
      this.player!.scrubStart();
      this.player!.scrub(this.playTime); // what was drawn last, not where the clock has got to since
    },
    move: px => this.dragBy(px),
    end: () => {
      this.player?.scrubEnd();
      this.invalidate();
    },
  });
  cur: Current | null = null;
  player: Player | null = null;
  /** PLAY's, in hundredths. It lasts until the page is closed and is in no file. */
  rate: number = RATE.one;
  /** the one that a tap on its value left for 1.00x, and that the next tap brings back */
  private rateBefore: number = RATE.one;
  private playChart: PlayChart | null = null;
  /** where PLAY was pressed */
  private startLine = 0;
  private sound: { song: Song; index: number; buffer: AudioBuffer | null; ready: Promise<AudioBuffer | null>; settled: boolean } | null = null;
  private readonly tools = new Map<Tool, HTMLButtonElement>();
  /** what COPY took from the chart that was open last: it is there again if that one is opened again, else it goes */
  private copied: { key: string; index: number; clip: Clip | null } | null = null;
  private starting = 0;
  /** No footer button acts before `all` (playing ended by itself), and none near x before `until`. */
  private quiet = { all: 0, until: 0, x: NaN };
  /** The last step of a - or +: the top edge of the buttons below it is no aim of a thumb that taps there. */
  private stepped = { at: -Infinity, x: NaN };
  private pressX: number | null = null;
  /** The chart answers no finger that lands before this, nor one that lands beside a finger it did not answer. */
  private chartQuiet = 0;
  private readonly unheard = new Set<number>();
  private lastFrame = 0;
  private moving = false;
  private textAt = -Infinity;
  private textTimer: ReturnType<typeof setTimeout> | undefined;
  private wake: { release(): Promise<void> } | null = null;
  readonly totals = { touches: 0, added: 0, deleted: 0, long: 0, scrolls: 0, pinches: 0, smears: 0, keptTaps: 0, refused: 0, undos: 0, redos: 0 };

  constructor(private readonly on: { edited(): void; back(): void; export(): void }) {
    this.strip = new Strip($<HTMLCanvasElement>('strip'), {
      may: () => this.player !== null || !this.cur?.gestures.dragging,
      start: () => {
        if (this.player) {
          this.drag.giveWay();
          this.player.scrubStart();
        } else if (this.cur) {
          this.cur.gestures.cancelAll();
          this.cur.open.view.held = true;
        }
      },
      move: t => {
        if (this.player) this.player.scrub((this.playTime = t));
        else if (this.cur) {
          const v = this.cur.open.view;
          v.view = v.line = t;
          v.flinging = false;
          v.step = null;
        }
        this.invalidate();
      },
      end: () => {
        if (this.player) this.player.scrubEnd();
        else if (this.cur) {
          this.cur.open.view.held = false;
          this.cur.open.view.settle();
        }
        this.invalidate();
      },
    });
    this.buildButtons();
    this.canvasTouches();
    const relayout = (): void => this.layout();
    addEventListener('resize', relayout);
    new ResizeObserver(relayout).observe(this.stage);
    // the phone took the pictures away while the page was out of sight: they are empty now
    for (const cv of [this.paint.canvas, this.strip.canvas])
      cv.addEventListener('contextrestored', () => {
        this.strip.changed();
        this.layout();
      });
  }

  // ---- buttons ----
  private buildButtons(): void {
    iconButton($('workBack'), ICON.back, TEXT.back);
    $('workBack').addEventListener('click', () => this.on.back());
    $('workExport').textContent = TEXT.export;
    $('workExport').addEventListener('click', () => this.on.export());
    tile($('undo'), ICON.undo, TEXT.undo);
    tile($('select'), ICON.select, TEXT.select);
    tile($('redo'), ICON.redo, TEXT.redo);
    tile($('play'), ICON.play, TEXT.play);
    tile($('stopBack'), ICON.toStart, TEXT.stopBack);
    tile($('stopHere'), ICON.pause, TEXT.stopHere);
    $('tick').textContent = TEXT.tick;
    $('sv').textContent = TEXT.sv;
    // The two footers lie in the same place: right after they changed, a press there was meant for the other one.
    // Whoever goes on tapping has not seen it yet, so each such press counts as the first one again.
    const unless = (act: Act): Act => (at, x, again, y) => {
      const { quiet } = this;
      if (at < quiet.all || (at < quiet.until && Math.abs(x - quiet.x) < PLAY.guardPx)) {
        if (!again) Object.assign(quiet, { until: at + PLAY.guardMs, x });
        return;
      }
      this.pressX = x;
      act(at, x, again, y);
    };
    const press = (b: HTMLElement, act: Act, repeat?: Repeat): void => pressAnywhere(b, unless(act), repeat);
    const step = (b: HTMLElement, act: (again: boolean) => void, repeat: Repeat): void =>
      press(b, (at, x, again) => {
        this.stepped = { at, x };
        act(again);
      }, repeat);
    const stop = (where: 'here' | 'back'): Act => (at, x, _again, y) => {
      const { stepped } = this;
      if (at - stepped.at < PLAY.edgeMs && y < PLAY.edgePx && Math.abs(x - stepped.x) < PLAY.guardPx) return;
      this.stop(where);
    };
    press($('undo'), () => this.travel(false));
    press($('redo'), () => this.travel(true));
    press($('select'), () => this.setSelect(!this.cur?.gestures.select.on));
    for (const name of Object.keys(TEXT.tools) as Tool[]) {
      const b = el('button', 'tile side') as HTMLButtonElement;
      tile(b, TOOL_ICON[name], TEXT.tools[name]);
      b.dataset.tool = name;
      this.tools.set(name, b);
      $('tools').append(b);
      press(b, () => this.useTool(name));
    }
    press($('play'), () => void this.play());
    press($('stopBack'), stop('back'));
    press($('stopHere'), stop('here'));
    for (const div of EDIT.snaps) {
      const b = el('button');
      b.dataset.snap = String(div);
      b.style.setProperty('--c', GRID.colors[div]);
      b.append(el('i', '', `1/${div}`));
      $('chips').append(b);
      press(b, () => this.setSnap(div));
    }
    press($('tick'), () => {
      setPrefs({ tick: !prefs.tick });
      this.player?.setTick(prefs.tick);
      this.showSettings();
    });
    const { repeatMs, repeatAfterMs: afterMs, step: tenth } = PLAY.speed;
    const speed = (d: number) => (again: boolean): void => {
      const whole = d > 0 ? Math.floor(prefs.speed) + 1 : Math.ceil(prefs.speed) - 1;
      setPrefs({ speed: again ? whole : prefs.speed + d });
      this.showSettings();
      this.invalidate();
    };
    for (const [id, name] of [['slower', TEXT.speed], ['faster', TEXT.speed], ['rateLess', TEXT.rate], ['rateMore', TEXT.rate]] as const) {
      const less = id === 'slower' || id === 'rateLess';
      iconButton($(id), less ? ICON.minus : ICON.plus, `${name} ${less ? '−' : '+'}`);
    }
    step($('slower'), speed(-tenth), { afterMs, everyMs: () => repeatMs });
    step($('faster'), speed(tenth), { afterMs, everyMs: () => repeatMs });
    for (const [id, d] of [['rateLess', -RATE.step], ['rateMore', RATE.step]] as const)
      step($(id), () => this.setRate(this.rate + d), { afterMs, everyMs: () => (PLAY.rate.restAt.includes(this.rate) ? PLAY.rate.restMs : repeatMs) });
    // The value: 1.00x, and back again. In EDIT it is there only when it is not 1.00x, and PLAY takes its place then.
    for (const id of ['rate', 'rateEdit']) pressAndLift($(id), unless((_at, x) => this.toggleRate(x)));
    press($('sv'), () => {
      setPrefs({ sv: !prefs.sv });
      this.showSettings();
      this.invalidate();
    });
    this.showSettings();
  }

  private setRate(rate: number): void {
    const to = clamp(rate, RATE.min, RATE.max);
    if (to === this.rate) return;
    this.rate = to;
    if (this.player) this.player.setRate(to);
    else if (this.cur) this.cur.open.view.rate = to;
    this.showSettings();
    this.invalidate();
  }
  private toggleRate(x: number): void {
    if (!this.player) {
      const { gestures } = this.cur!;
      if (gestures.dragging) return; // as with a pinch: no zoom under a long note that is being dragged
      gestures.cancelAll();
      Object.assign(this.quiet, { until: performance.now() + PLAY.guardMs, x });
    }
    const { rate } = this;
    this.setRate(rate === RATE.one ? this.rateBefore : RATE.one);
    if (rate !== RATE.one) this.rateBefore = rate;
  }
  /** SPEED as the scroll with SV takes it. As in lazer, a note is as long on its way at any rate. */
  private scrollSpeed(view: EditView): number {
    return prefs.speed / (view.rate / RATE.one);
  }

  /** The wait was changed, maybe while playing: the picture moves, the sound goes on. */
  waitChanged(): void {
    this.player?.clock.setVisualOffset(prefs.wait);
    this.invalidate();
  }
  private showSettings(): void {
    $('tick').classList.toggle('on', prefs.tick);
    $('sv').classList.toggle('on', prefs.sv);
    $('speed').innerHTML = '';
    $('speed').append(prefs.speed.toFixed(1), el('small', '', TEXT.speed));
    // SPEED belongs to the scroll with SV; without it the zoom of EDIT counts
    this.root.classList.toggle('sv', prefs.sv);
    $('rate').textContent = $('rateEdit').textContent = rateText(this.rate);
    this.root.classList.toggle('rated', this.rate !== RATE.one);
    $('rateLess').classList.toggle('end', this.rate === RATE.min);
    $('rateMore').classList.toggle('end', this.rate === RATE.max);
  }
  private setSnap(div: Divisor): void {
    setPrefs({ div });
    this.cur?.open.view.setDiv(div);
    this.showSnap();
    this.invalidate();
  }
  private showSnap(): void {
    const v = this.cur?.open.view;
    const div = (this.shownDiv = v ? v.divIn(v.grid.sectionAt(v.view).index) : prefs.div);
    for (const b of $('chips').children) {
      const on = (b as HTMLElement).dataset.snap === String(prefs.div);
      b.classList.toggle('on', on);
      b.classList.toggle('far', on && div !== prefs.div); // too fine for this zoom: its rows are not there
    }
  }
  private shownDiv = 0;

  // ---- SELECT ----
  private setSelect(on: boolean): void {
    const { cur } = this;
    if (cur) {
      cur.gestures.cancelAll();
      cur.gestures.select.turn(on);
    }
    this.root.classList.toggle('select', on);
    $('select').classList.toggle('on', on);
    this.showTools();
    this.invalidate();
  }
  private showTools(): void {
    const select = this.cur?.gestures.select;
    if (!select?.on) return;
    const { can } = select;
    for (const [name, b] of this.tools) if (b.disabled === can[name]) b.disabled = !can[name];
  }
  private useTool(tool: Tool): void {
    if (!this.cur || this.player) return;
    const { open, gestures } = this.cur;
    const { select } = gestures;
    gestures.finish();
    if (!select.can[tool]) return;
    const change = select[tool]();
    audio.tone(!change ? 'step' : change.added.length ? 'add' : 'del');
    if (change) {
      buzz(EDIT.vibrate.edit);
      this.afterEdit();
    }
    // it may have been scrolled away since it was selected; where PASTE goes on is on the strip, and the chart stays where it is
    if (change && tool !== 'paste') this.reveal(change, open.view);
    this.showTools();
    this.invalidate();
  }

  // ---- UNDO and REDO ----
  private showUndo(): void {
    const c = this.cur?.open.chart;
    $<HTMLButtonElement>('undo').disabled = !c?.canUndo;
    $<HTMLButtonElement>('redo').disabled = !c?.canRedo;
  }
  private travel(forward: boolean): void {
    if (!this.cur || this.player) return;
    const { open, gestures } = this.cur;
    const change = forward ? open.chart.redo() : open.chart.undo();
    if (!change) return;
    this.totals[forward ? 'redos' : 'undos']++;
    gestures.select.travelled(change, forward);
    // the lanes under the other thumb are other ones now; and notes all over the song say nothing about a place
    if (change.keys) gestures.cancelAll();
    else this.reveal(change, open.view);
    audio.tone(change.added.length ? 'add' : 'del');
    this.afterEdit();
  }
  private reveal({ added, removed }: Changed, view: EditView): void {
    view.revealOne([...added, ...removed].map(n => n.time));
  }
  private afterEdit(): void {
    this.cur?.open.updateRange();
    this.strip.changed();
    this.showUndo();
    this.invalidate();
    this.on.edited();
  }

  // ---- touches on the chart: EDIT's gestures, or the drag through the song while it plays ----
  /** The picture goes down by so many px: in time without SV, by SV with it. False at either end of the song. */
  private dragBy(px: number): boolean {
    const { view, endTime } = this.cur!.open;
    const at = this.playTime;
    const to = prefs.sv ? this.playDrawer.timeAfter(this.playChart!, at, px, this.scrollSpeed(view), view.lineY) : at + px / view.pxPerMs;
    this.playTime = clamp(to, view.from, Math.max(at, Math.min(view.to, endTime))); // not into the empty rows where PLAY is over
    this.player!.scrub(this.playTime);
    this.invalidate();
    return this.playTime === to;
  }
  private canvasTouches(): void {
    const cv = this.paint.canvas;
    const info = (e: PointerEvent): { id: number; x: number; y: number; t: number } => {
      const r = cv.getBoundingClientRect();
      return { id: e.pointerId, x: e.clientX - r.left, y: e.clientY - r.top, t: eventTime(e) };
    };
    const land = (e: PointerEvent): void => {
      e.preventDefault();
      if (this.starting || !this.cur) return;
      if (eventTime(e) < this.chartQuiet || this.unheard.size) return void this.unheard.add(e.pointerId);
      try {
        cv.setPointerCapture(e.pointerId);
      } catch { /* the finger is already gone */ }
      if (this.player) this.drag.down(info(e));
      else this.cur.gestures.down(info(e));
    };
    cv.addEventListener('pointerdown', land);
    // The browser gives a thick thumb on the lowest px of the chart to the button below: a swipe up from there is a drag.
    this.root.querySelector<HTMLElement>('footer.playing')!.addEventListener('pointerdown', e => {
      if (!this.player || e.clientY >= cv.getBoundingClientRect().bottom) return;
      e.stopPropagation();
      land(e);
    }, true);
    cv.addEventListener('pointermove', e => {
      this.drag.move(info(e));
      this.cur?.gestures.move(info(e));
    });
    for (const type of ['pointerup', 'pointercancel'] as const)
      cv.addEventListener(type, e => {
        this.drag.up(e.pointerId, type === 'pointercancel');
        if (this.drag.gliding) this.invalidate();
        this.cur?.gestures.up(e.pointerId, info(e).t, type === 'pointercancel');
        this.showMarks();
      });
    for (const type of ['pointerup', 'pointercancel'] as const) document.addEventListener(type, e => this.unheard.delete(e.pointerId), true);
    addEventListener('blur', () => {
      this.unheard.clear();
      this.drag.letGo();
      this.cur?.gestures.cancelAll();
    });
  }
  /** This finger on the chart meant something else (it closed a panel): so does the rest of its hand. */
  ignore(finger: number): void {
    this.unheard.add(finger);
    this.chartQuiet = performance.now() + PLAY.guardMs;
  }

  /**
   * A mark in the row under the top bar. The first one opens that row and makes the chart lower, which a finger on it
   * would feel as a move: so it waits until no finger is there.
   */
  mark(e: Element, text: string): void {
    this.waiting.set(e, text);
    this.showMarks();
  }
  private readonly waiting = new Map<Element, string>();
  private showMarks(): void {
    if (this.cur?.gestures.fingers.size) return;
    for (const [e, text] of this.waiting) e.textContent = text;
    this.waiting.clear();
  }

  // ---- opening a chart ----
  open(song: Song, index: number, time?: number): void {
    this.close();
    audio.hold(true);
    const open = song.chart(index);
    const gestures = new Gestures(open.view, open.editable, {
      sound: name => audio.tone(name),
      buzz,
      redraw: () => this.invalidate(),
      edited: () => this.afterEdit(),
      refused: () => {
        drawer.refusedAt = performance.now();
        this.invalidate();
      },
      zoomed: () => setPrefs({ ppb: open.view.base }),
    });
    if (this.copied?.key === song.key && this.copied.index === index) gestures.select.clip = this.copied.clip;
    const drawer = new EditDrawer(this.paint, open.view, gestures, open.marks, open.measureAt);
    this.cur = { song, index, open, gestures, drawer };
    open.view.base = prefs.ppb;
    open.view.rate = this.rate;
    open.view.div = prefs.div;
    open.view.jump(time ?? open.view.line);
    this.strip.src = {
      notes: open.chart.notes,
      fixed: open.fixed,
      from: 0,
      to: 1,
      reds: open.grid.sections.map(s => s.time),
      range: () => {
        const v = open.view;
        if (this.playChart && prefs.sv) return this.playDrawer.range(this.playChart, this.now(), this.scrollSpeed(v), v.lineY);
        return { from: v.timeAtY(v.H), to: v.timeAtY(0) };
      },
      now: () => (this.player ? this.now() : open.view.view),
      mark: () => (this.player ? null : gestures.select.span),
    };
    $('where').firstElementChild!.textContent = song.nameOf(index) || '—';
    $('lock').replaceChildren();
    if (!open.editable) tile($('lock'), ICON.lock, TEXT.viewOnly);
    $<HTMLButtonElement>('select').disabled = !open.editable;
    this.setSelect(false);
    this.showUndo();
    this.showSnap();
    this.setMode(false);
    this.loadSound(song, open);
    this.syncRange();
    this.layout();
  }
  close(): void {
    this.stop('here');
    this.starting = 0;
    if (!this.cur) return;
    this.collect();
    this.copied = { key: this.cur.song.key, index: this.cur.index, clip: this.cur.gestures.select.clip };
    this.cur = null;
    this.strip.release();
    audio.hold(false);
  }
  /** Adds the counts of the open chart to the totals. */
  collect(): void {
    const c = this.cur?.gestures.counts;
    if (!c) return;
    for (const k of Object.keys(c) as (keyof typeof c)[]) {
      this.totals[k] += c[k];
      c[k] = 0;
    }
  }
  private syncRange(): void {
    const { cur } = this;
    if (!cur || !this.strip.src) return;
    this.strip.src.from = cur.open.view.from;
    this.strip.src.to = cur.open.view.to;
    this.strip.changed();
  }

  private loadSound(song: Song, open: OpenChart): void {
    const entry = open.diff.audio;
    const index = entry?.index ?? -1;
    if (this.sound?.song !== song || this.sound.index !== index) {
      const state: NonNullable<Work['sound']> = { song, index, buffer: null, settled: false, ready: Promise.resolve(null) };
      state.ready = (async () => {
        if (!entry) return null;
        const t0 = performance.now();
        let bytes: Uint8Array | null = null;
        try {
          await new Promise(r => setTimeout(r, 30)); // the screen comes first
          bytes = readEntry(entry);
          state.buffer = await audio.decode(bytes);
          void warmUp(state.buffer);
        } catch (e) {
          log.error('decode', e);
        }
        log.decode = {
          type: bytes ? soundType(bytes) : '?',
          bytes: entry.size,
          ms: Math.round(performance.now() - t0),
          ok: state.buffer !== null,
          seconds: Math.round((state.buffer?.duration ?? 0) * 10) / 10,
          rate: state.buffer?.sampleRate ?? 0,
        };
        return state.buffer;
      })().finally(() => (state.settled = true));
      this.sound = state;
    }
    const { sound } = this;
    const show = (): void => {
      if (this.cur?.open !== open || this.sound !== sound) return;
      if (sound.buffer) open.setSongLength(sound.buffer.duration * 1000);
      this.showMute();
      this.syncRange();
      this.invalidate();
    };
    show();
    if (!sound.settled) void sound.ready.then(() => setTimeout(show));
  }

  /** The file has no sound that can be played. */
  private showMute(): void {
    const { sound } = this;
    this.mark($('mute'), sound?.settled && !sound.buffer ? TEXT.noSound : '');
  }
  /** In PLAY, in the place of buttons that only EDIT has: this playback goes without sound, the picture waits for it, or the rate, which a thumb on its - may hide. */
  private showStatus(): void {
    const { player } = this;
    const text = !player ? '' : audio.silent && this.sound?.buffer ? TEXT.noSound : player.waiting && prefs.wait ? TEXT.waiting : this.rate === RATE.one ? '' : rateText(this.rate);
    if ($('status').textContent !== text) $('status').textContent = text;
  }

  // ---- playing ----
  private setMode(play: boolean): void {
    if (this.root.classList.contains('play') !== play) this.quiet = this.pressX === null ? { all: performance.now() + PLAY.guardMs, until: 0, x: NaN } : { all: 0, until: performance.now() + PLAY.guardMs, x: this.pressX };
    this.root.classList.toggle('play', play);
    this.moving = false;
    reword($('play'), TEXT.play);
    this.showStatus();
    this.showSettings();
    this.layout();
  }
  async play(): Promise<void> {
    const { cur, sound } = this;
    if (!cur || !sound || this.player) return;
    if (this.starting) {
      // it starts in a moment by itself; and a double tap is one press
      if (sound.settled || performance.now() - this.starting < PLAY.guardMs) return;
      this.starting = 0; // pressed again while the song is being opened: never mind
      reword($('play'), TEXT.play);
      return;
    }
    const turn = (this.starting = performance.now() || 1);
    cur.gestures.cancelAll();
    this.strip.release();
    const { view } = cur.open;
    view.stopFling(); // from the row that is there now, not from where it was going
    if (view.view !== view.line) view.jump(view.line);
    this.invalidate();
    if (!sound.settled) reword($('play'), TEXT.loading);
    const t0 = performance.now();
    const { awakeMs } = audio;
    const [buffer, heard] = await Promise.all([sound.ready, audio.ready()]);
    const t1 = performance.now();
    if (heard && audio.awakeMs < WAIT.coldMs && this.starting === turn) {
      reword($('play'), TEXT.waiting);
      await audio.settled();
    }
    if (this.starting !== turn || this.cur !== cur) return;
    this.starting = 0;
    if (document.hidden) {
      reword($('play'), TEXT.play);
      return;
    }
    log.plays++;
    log.audio = {
      state: heard ? 'running' : `silent (${audio.ctx?.state ?? 'none'})`,
      startMs: Math.round(performance.now() - t0),
      awakeMs: Math.round(awakeMs),
      coldMs: Math.round(performance.now() - t1),
      peak: 0,
      later: null,
      ...audio.reported,
    };
    this.startLine = view.line;
    this.playChart = cur.open.playChart();
    // a note on the start line may be written a ms before it: start just ahead of it
    this.player = new Player(buffer, this.playChart.notes, Math.floor(this.startLine) - PLAY.startEarlyMs, this.startLine, prefs.wait, this.rate, prefs.tick, () => this.ended('here'), () => {
      if (log.audio) log.audio.state = 'running late';
    });
    this.playTime = this.startLine;
    this.setMode(true);
    this.lastFrame = 0;
    this.frames.compare();
    void this.keepAwake();
    this.invalidate();
  }
  /** Playing ended without a press. A finger on its way may still land: it means the play view. */
  private ended(where: 'here' | 'back'): void {
    this.pressX = null;
    this.stop(where);
    this.chartQuiet = performance.now() + PLAY.guardMs;
  }
  /** Back to EDIT: where it stopped, or where it started. */
  stop(where: 'here' | 'back'): void {
    const { player, cur } = this;
    if (!player || !cur) return;
    this.strip.release();
    this.drag.drop();
    player.stop();
    log.screen = { page: this.frames.pageGap, worker: this.frames.tickGap };
    this.player = null;
    this.playChart = null;
    cur.open.view.rate = this.rate; // the picture may not have got there yet
    // what was on the screen last is what stays there
    cur.open.view.rest(where === 'here' ? this.playTime : this.startLine);
    this.setMode(false);
    this.wake?.release().catch(() => {});
    this.wake = null;
    this.invalidate();
  }
  private async keepAwake(): Promise<void> {
    // asking where it is not allowed (a sandboxed frame) would leave an error in the console
    const policy = (document as { featurePolicy?: { allowsFeature(name: string): boolean } }).featurePolicy;
    if (policy && !policy.allowsFeature('screen-wake-lock')) return;
    try {
      const lock = await navigator.wakeLock?.request('screen');
      if (this.player) this.wake = lock ?? null;
      else await lock?.release();
    } catch { /* not allowed here: the screen may go dark */ }
  }
  /** song time of the picture, read once per frame */
  private playTime = 0;
  private now(): number {
    return this.player ? this.playTime : (this.cur?.open.view.view ?? 0);
  }

  // ---- drawing ----
  layout(): void {
    if (!this.root.classList.contains('on')) return;
    const r = this.stage.getBoundingClientRect();
    this.paint.fit(r.width, r.height);
    this.cur?.open.view.resize(r.width, r.height);
    this.strip.resize(this.root.clientWidth);
    this.lastText = '';
    this.frames.cancel();
    this.frame(performance.now()); // at once: a resized canvas is empty
  }
  invalidate(): void {
    // what a finger moves comes with the page's frames: there they are as many as the screen has, and the shorter way
    const { player, cur } = this;
    this.frames.next(player ? !player.scrubbing || this.drag.gliding : this.moving && !cur?.gestures.fingers.size && !this.strip.busy);
  }
  private frame(t: number): void {
    const { cur } = this;
    if (!cur || !this.root.classList.contains('on')) return;
    const t0 = performance.now();
    const dt = this.lastFrame && t - this.lastFrame < 100 ? (t - this.lastFrame) / 1000 : 1 / 60;
    if (this.player) {
      this.drag.tick(dt);
      this.lastFrame = this.drag.gliding ? t : 0;
    }
    this.paint.begin(this.frames.free);
    let again: boolean;
    if (this.player && this.playChart) {
      const { player, playChart, light } = this;
      const { view } = cur.open;
      const before = this.playTime;
      const now = (this.playTime = player.time(t));
      view.rate = player.shownRate;
      light.look(playChart.notes, playChart.lanes, view.lineY, now, player.since, player.still, view.rate);
      if (prefs.sv) this.playDrawer.draw(playChart, now, player.waiting ? player.since : now, this.scrollSpeed(view), view.lineY, light);
      else {
        view.view = now;
        cur.drawer.draw(light);
      }
      if (now > cur.open.endTime + PLAY.endMs * (view.rate / RATE.one) && !this.player.scrubbing) {
        this.ended('back'); // whoever checks the last section wants to go on there
        return;
      }
      this.strip.draw();
      this.showTime();
      this.showStatus();
      again = !this.player.scrubbing || this.drag.gliding;
      this.paint.end();
      log.play.add(performance.now() - t0, t, this.moving && again, this.frames.free, player.still ? NaN : (now - before) / (view.rate / RATE.one));
    } else {
      const { view } = cur.open;
      const step = cur.gestures.tick();
      again = view.advance(dt) || step;
      this.lastFrame = again ? t : 0;
      again = cur.drawer.draw() || again;
      this.strip.draw();
      this.showTime();
      this.showTools();
      if (view.divIn(view.grid.sectionAt(view.view).index) !== this.shownDiv) this.showSnap();
      this.paint.end();
      log.edit.add(performance.now() - t0, t, this.moving, this.frames.free);
    }
    this.moving = again;
    if (again) this.invalidate();
  }
  private lastText = '';
  /** At once if it was not written lately, else in a moment: the last one is always written. */
  private showTime(): void {
    if (this.textTimer) return;
    const left = this.textAt + FRAMES.textMs - performance.now();
    if (left > 0) {
      this.textTimer = setTimeout(() => {
        this.textTimer = undefined;
        this.textAt = -Infinity;
        this.showTime();
      }, left);
      return;
    }
    if (!this.cur) return;
    this.textAt = performance.now();
    const ms = this.now();
    const text = `${clockText(ms + 0.001)}  ·  ${TEXT.measure}${this.cur.open.measureAt(ms)}`;
    if (text === this.lastText) return;
    this.lastText = text;
    $('where').lastElementChild!.textContent = text;
  }
  /** For the scripted tests. */
  state(): Record<string, unknown> {
    const v = this.cur?.open.view;
    const r = this.paint.canvas.getBoundingClientRect();
    return {
      mode: this.player ? 'play' : 'edit',
      time: this.player ? this.now() : v?.view,
      line: v?.line,
      ppb: v?.ppb,
      base: v?.base,
      rate: this.rate,
      div: v?.div,
      rows: v?.divIn(v.grid.sectionAt(v.view).index),
      beat: v?.beat,
      from: v?.from,
      to: v?.to,
      settled: !!v && v.line === v.view && !v.held,
      fingers: [...(this.cur?.gestures.fingers.values() ?? [])].map(f => ({ mode: f.mode, armed: f.armed, rows: f.stretch?.rows ?? null })),
      G: { left: r.left, top: r.top, W: this.paint.W, H: this.paint.H, laneW: v?.laneW, lineY: v?.lineY },
      starting: this.starting !== 0,
      sound: this.sound?.settled ? (this.sound.buffer ? 'ok' : 'none') : 'loading',
    };
  }
}

