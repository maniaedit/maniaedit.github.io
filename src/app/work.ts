/** The work screen: EDIT and PLAY share the strip and the canvas. */
import type { Divisor } from '../core/time';
import { readEntry } from '../core/zip';
import { GRID } from '../core/numbers';
import { EDIT, PLAY } from '../data/config';
import { TEXT } from '../data/text.ko';
import { $, BACK, el, eventTime, press as pressAnywhere } from '../view/dom';
import { EditDrawer } from '../view/edit-draw';
import { clamp } from '../view/edit-view';
import { Gestures } from '../view/gestures';
import { Paint } from '../view/paint';
import { type PlayChart, PlayDrawer } from '../view/play-draw';
import { Strip } from '../view/strip';
import { audio, soundType } from './audio';
import { log } from './log';
import { clockText } from './notes';
import { Player } from './player';
import { prefs, setPrefs } from './prefs';
import type { OpenChart, Song } from './song';

interface Current {
  song: Song;
  index: number;
  open: OpenChart;
  gestures: Gestures;
  drawer: EditDrawer;
}

export class Work {
  private readonly root = $('work');
  private readonly stage = $('stage');
  private readonly paint = new Paint($<HTMLCanvasElement>('cv'));
  private readonly playDrawer = new PlayDrawer(this.paint);
  private readonly strip: Strip;
  cur: Current | null = null;
  player: Player | null = null;
  private playChart: PlayChart | null = null;
  /** where PLAY was pressed */
  private startLine = 0;
  private sound: { song: Song; index: number; buffer: AudioBuffer | null; ready: Promise<AudioBuffer | null>; settled: boolean } | null = null;
  private starting = 0;
  /** No footer button near x acts before `until`; none at all when playing ended by itself, nor a touch on the chart. */
  private quiet: { until: number; x: number | null } = { until: 0, x: null };
  private pressX: number | null = null;
  private chartQuiet = 0;
  private raf = 0;
  private lastFrame = 0;
  private moving = false;
  private textAt = 0;
  private wake: { release(): Promise<void> } | null = null;
  readonly totals = { touches: 0, added: 0, deleted: 0, long: 0, scrolls: 0, pinches: 0, smears: 0, keptTaps: 0, refused: 0, undos: 0, redos: 0 };

  constructor(private readonly on: { edited(): void; back(): void; export(): void }) {
    this.strip = new Strip($<HTMLCanvasElement>('strip'), {
      may: () => this.player !== null || !this.cur?.gestures.dragging,
      start: () => {
        if (this.player) this.player.scrubStart();
        else if (this.cur) {
          this.cur.gestures.cancelAll();
          this.cur.open.view.held = true;
        }
      },
      move: t => {
        if (this.player) this.player.scrub(t);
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
  }

  // ---- buttons ----
  private buildButtons(): void {
    $('workBack').innerHTML = BACK;
    $('workBack').setAttribute('aria-label', TEXT.back);
    $('workBack').addEventListener('click', () => this.on.back());
    $('workExport').textContent = TEXT.export;
    $('workExport').addEventListener('click', () => this.on.export());
    $('undo').textContent = TEXT.undo;
    $('redo').textContent = TEXT.redo;
    $('stopBack').textContent = TEXT.stopBack;
    $('stopHere').textContent = TEXT.stopHere;
    $('tick').textContent = TEXT.tick;
    // The two footers lie in the same place: right after they changed, a press there was meant for the other one.
    const press: typeof pressAnywhere = (b, act, repeat) =>
      pressAnywhere(b, (at, x, again) => {
        const { until, x: near } = this.quiet;
        if (at < until && (near === null || Math.abs(x - near) < PLAY.guardPx)) return;
        this.pressX = x;
        act(at, x, again);
      }, repeat);
    press($('undo'), () => this.travel(false));
    press($('redo'), () => this.travel(true));
    press($('play'), () => void this.play());
    press($('stopBack'), () => this.stop('back'));
    press($('stopHere'), () => this.stop('here'));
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
    const { repeatMs: everyMs, repeatAfterMs: afterMs, step } = PLAY.speed;
    const speed = (d: number) => (_at: number, _x: number, again: boolean): void => {
      const whole = d > 0 ? Math.floor(prefs.speed) + 1 : Math.ceil(prefs.speed) - 1;
      setPrefs({ speed: again ? whole : prefs.speed + d });
      this.showSettings();
      this.invalidate();
    };
    press($('slower'), speed(-step), { afterMs, everyMs });
    press($('faster'), speed(step), { afterMs, everyMs });
    press($('offset'), () => {
      $('offsetRow').classList.toggle('on');
      this.showSettings();
    });
    for (const b of document.querySelectorAll<HTMLElement>('#offsetRow [data-step]'))
      press(b, () => this.setOffset(prefs.offset + Number(b.dataset.step) * PLAY.offset.step), { afterMs, everyMs });
    const slider = $('slider');
    const slide = (e: PointerEvent): void => {
      const r = slider.getBoundingClientRect();
      const { min, max } = PLAY.offset;
      const ms = min + clamp((e.clientX - r.left) / r.width, 0, 1) * (max - min);
      this.setOffset(Math.abs(ms) < 6 ? 0 : Math.round(ms));
    };
    let finger: number | null = null;
    slider.addEventListener('pointerdown', e => {
      e.preventDefault();
      finger = e.pointerId;
      try {
        slider.setPointerCapture(e.pointerId);
      } catch { /* the finger is already gone */ }
      slide(e);
    });
    slider.addEventListener('pointermove', e => {
      if (e.pointerId === finger) slide(e);
    });
    for (const type of ['pointerup', 'pointercancel'] as const) slider.addEventListener(type, () => (finger = null));
    this.showSettings();
  }

  private setOffset(ms: number): void {
    setPrefs({ offset: ms });
    this.player?.clock.setVisualOffset(prefs.offset);
    this.showSettings();
  }
  private showSettings(): void {
    $('tick').classList.toggle('on', prefs.tick);
    $('speed').innerHTML = '';
    $('speed').append(prefs.speed.toFixed(1), el('small', '', TEXT.speed));
    const sign = prefs.offset > 0 ? '+' : '';
    $('offset').textContent = `${TEXT.offset} ${sign}${prefs.offset}`;
    $('offset').classList.toggle('on', $('offsetRow').classList.contains('on'));
    const { min, max } = PLAY.offset;
    const mark = document.querySelector('#slider s') as HTMLElement;
    const { latency } = audio;
    mark.textContent = latency > 0 && latency <= max ? `${TEXT.latency} ${latency}` : '';
    mark.style.left = `${((latency - min) / (max - min)) * 100}%`;
    (document.querySelector('#slider b') as HTMLElement).style.left = `${((prefs.offset - min) / (max - min)) * 100}%`;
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
    // the lanes under the other thumb are other ones now; and notes all over the song say nothing about a place
    if (change.keys) gestures.cancelAll();
    else open.view.revealOne([...change.added, ...change.removed].map(n => n.time));
    audio.tone(change.added.length ? 'add' : 'del');
    this.afterEdit();
  }
  private afterEdit(): void {
    this.cur?.open.updateRange();
    this.strip.changed();
    this.showUndo();
    this.invalidate();
    this.on.edited();
  }

  // ---- touches on the chart: only EDIT listens ----
  private canvasTouches(): void {
    const cv = this.paint.canvas;
    const info = (e: PointerEvent): { id: number; x: number; y: number; t: number } => {
      const r = cv.getBoundingClientRect();
      return { id: e.pointerId, x: e.clientX - r.left, y: e.clientY - r.top, t: eventTime(e) };
    };
    cv.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (this.player || this.starting || !this.cur || eventTime(e) < this.chartQuiet) return;
      try {
        cv.setPointerCapture(e.pointerId);
      } catch { /* the finger is already gone */ }
      this.cur.gestures.down(info(e));
    });
    cv.addEventListener('pointermove', e => this.cur?.gestures.move(info(e)));
    for (const type of ['pointerup', 'pointercancel'] as const)
      cv.addEventListener(type, e => {
        this.cur?.gestures.up(e.pointerId, info(e).t, type === 'pointercancel');
        this.showMarks();
      });
    addEventListener('blur', () => this.cur?.gestures.cancelAll());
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
    const open = song.chart(index);
    const gestures = new Gestures(open.view, open.editable, {
      sound: name => audio.tone(name),
      buzz: ms => {
        try {
          if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(ms);
        } catch { /* refused */ }
      },
      redraw: () => this.invalidate(),
      edited: () => this.afterEdit(),
      refused: () => {
        drawer.refusedAt = performance.now();
        this.invalidate();
      },
      zoomed: () => setPrefs({ ppb: open.view.ppb }),
    });
    const drawer = new EditDrawer(this.paint, open.view, gestures, open.marks, open.measureAt);
    this.cur = { song, index, open, gestures, drawer };
    open.view.ppb = prefs.ppb;
    open.view.div = prefs.div;
    open.view.jump(time ?? open.view.line);
    this.strip.src = {
      notes: open.chart.notes,
      fixed: open.fixed,
      from: 0,
      to: 1,
      reds: open.grid.sections.map(s => s.time),
      range: () => {
        if (this.player && this.playChart) return this.playDrawer.range(this.playChart, this.now(), prefs.speed);
        const v = open.view;
        return { from: v.timeAtY(v.H), to: v.timeAtY(0) };
      },
      now: () => (this.player ? this.now() : open.view.view),
    };
    $('where').firstElementChild!.textContent = song.nameOf(index) || '—';
    $('lock').textContent = open.editable ? '' : TEXT.viewOnly;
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
    this.cur = null;
    this.strip.release();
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

  /** "No sound": the file has none that can be played, or this playback goes without. */
  private showMute(): void {
    const { sound } = this;
    this.mark($('mute'), (sound?.settled && !sound.buffer) || (this.player && audio.silent) ? TEXT.noSound : '');
  }

  // ---- playing ----
  private setMode(play: boolean): void {
    if (this.root.classList.contains('play') !== play) this.quiet = { until: performance.now() + PLAY.guardMs, x: this.pressX };
    this.root.classList.toggle('play', play);
    $('play').textContent = TEXT.play;
    if (!play) $('offsetRow').classList.remove('on');
    this.showSettings();
    this.layout();
  }
  async play(): Promise<void> {
    const { cur, sound } = this;
    if (!cur || !sound || this.player) return;
    if (this.starting) {
      if (performance.now() - this.starting < PLAY.guardMs) return; // a double tap
      this.starting = 0; // pressed again while waiting: never mind
      $('play').textContent = TEXT.play;
      return;
    }
    const turn = (this.starting = performance.now() || 1);
    cur.gestures.cancelAll();
    this.strip.release();
    cur.open.view.jump(cur.open.view.line);
    if (!sound.settled) $('play').textContent = TEXT.loading;
    const t0 = performance.now();
    const [buffer, heard] = await Promise.all([sound.ready, audio.ready()]);
    if (this.starting !== turn || this.cur !== cur) return;
    this.starting = 0;
    if (document.hidden) {
      $('play').textContent = TEXT.play;
      return;
    }
    const { ctx } = audio;
    log.plays++;
    log.audio = {
      state: heard ? 'running' : `silent (${ctx?.state ?? 'none'})`,
      startMs: Math.round(performance.now() - t0),
      peak: 0,
      output: Math.round((ctx?.outputLatency ?? 0) * 1000),
      base: Math.round((ctx?.baseLatency ?? 0) * 1000),
    };
    this.startLine = cur.open.view.line;
    this.playChart = cur.open.playChart();
    // a note on the start line may be written a ms before it: start just ahead of it
    this.player = new Player(buffer, this.playChart.notes, Math.floor(this.startLine) - PLAY.startEarlyMs, prefs.offset, prefs.tick, () => this.ended('here'), () => {
      if (log.audio) log.audio.state = 'running late';
      this.showMute();
    });
    this.playTime = this.player.from;
    this.setMode(true);
    this.showMute();
    this.lastFrame = 0;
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
    const at = player.stop();
    this.player = null;
    this.playChart = null;
    cur.open.view.jump(where === 'here' ? at : this.startLine);
    this.setMode(false);
    this.showMute();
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
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.frame(performance.now()); // at once: a resized canvas is empty
  }
  invalidate(): void {
    if (!this.raf) this.raf = requestAnimationFrame(t => this.frame(t));
  }
  private frame(t: number): void {
    this.raf = 0;
    const { cur } = this;
    if (!cur || !this.root.classList.contains('on')) return;
    const t0 = performance.now();
    let again: boolean;
    if (this.player && this.playChart) {
      const now = (this.playTime = this.player.time(t));
      this.playDrawer.draw(this.playChart, now, prefs.speed);
      if (now > cur.open.endTime + PLAY.endMs && !this.player.scrubbing) {
        this.ended('back'); // whoever checks the last section wants to go on there
        return;
      }
      this.strip.draw();
      this.showTime(now, t);
      again = !this.player.scrubbing;
      log.play.add(performance.now() - t0, t, this.moving && again);
    } else {
      const { view } = cur.open;
      const dt = this.lastFrame && t - this.lastFrame < 100 ? (t - this.lastFrame) / 1000 : 1 / 60;
      const step = cur.gestures.tick();
      again = view.advance(dt) || step;
      this.lastFrame = again ? t : 0;
      again = cur.drawer.draw() || again;
      this.strip.draw();
      this.showTime(view.view, t);
      if (view.divIn(view.grid.sectionAt(view.view).index) !== this.shownDiv) this.showSnap();
      log.edit.add(performance.now() - t0, t, this.moving);
    }
    this.moving = again;
    if (again) this.invalidate();
  }
  private lastText = '';
  private showTime(ms: number, t: number): void {
    if (this.player && t - this.textAt < 90 && t >= this.textAt) return;
    this.textAt = t;
    const text = `${clockText(ms + 0.001)}  ·  ${TEXT.measure}${this.cur!.open.measureAt(ms)}`;
    if (text === this.lastText) return;
    this.lastText = text;
    (this.player ? $('playPos') : $('where').lastElementChild!).textContent = text;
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

