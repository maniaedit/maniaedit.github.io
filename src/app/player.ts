/** One playback: the song clock, the sound, the tick sounds and the picture's time. */
import { AudioTimeSmoother, type NoteIndex, SongClock, TickScheduler } from '../core/time';
import { CLOCK } from '../core/numbers';
import { PLAY, WAIT } from '../data/config';
import { audio } from './audio';
import { log } from './log';

export class Player {
  readonly clock = new SongClock();
  private readonly smooth = new AudioTimeSmoother();
  private readonly ticker = new TickScheduler();
  private timer: ReturnType<typeof setInterval> | undefined;
  private startedAt = 0;
  /** audio second the song starts at, and the song time of that */
  private due = 0;
  since: number;
  scrubbing = false;
  /** The picture stands still: the sound that belongs to it is not heard yet, or a finger moves it. */
  still = true;
  private again = false;
  private lookAt = 0;

  constructor(
    private readonly buffer: AudioBuffer | null,
    private readonly notes: NoteIndex,
    /** the sound starts here ... */
    from: number,
    /** ... and the picture stands here, no more than a moment later */
    private floor: number,
    wait: number,
    public tick: boolean,
    /** the audio clock stopped by itself (a call, another app) */
    private readonly lost: () => void,
    /** the audio clock runs after all: from here on there is sound */
    private readonly joined: () => void,
  ) {
    this.since = from;
    this.clock.setVisualOffset(wait);
    this.clock.seek(from, audio.now());
    this.go();
    this.timer = setInterval(() => this.pump(), PLAY.tickTimerMs);
  }

  private go(): void {
    const t = audio.now();
    this.since = this.clock.songTime(t);
    this.due = this.clock.play(t, CLOCK.startLeadSec);
    this.still = true;
    const { when, from } = this.clock.fileStart();
    if (this.buffer) audio.start(this.buffer, when, from);
    else audio.stop();
    this.ticker.restart(this.clock, t);
    this.smooth.reset();
    this.startedAt = performance.now();
    this.pump();
  }
  /** The picture stands still because its sound is on the way: nothing from `since` on was heard yet. */
  get waiting(): boolean {
    return this.still && !this.scrubbing;
  }
  private pump(): void {
    if (audio.silent && audio.awake()) {
      this.clock.pause(audio.now());
      audio.silent = false;
      if (!this.scrubbing) this.go();
      this.joined();
    }
    if (!this.clock.playing) return;
    if (!audio.silent && audio.ctx && audio.ctx.state !== 'running') {
      this.lost();
      return;
    }
    const due = this.ticker.next(this.clock, audio.now(), (a, b) => this.notes.headTimes(a, b));
    if (this.tick) for (const t of due) audio.tickAt(t.when);
    const age = performance.now() - this.startedAt;
    if (age >= this.lookAt) {
      this.lookAt = age + WAIT.lookMs;
      audio.look();
    }
    if (age < PLAY.listenMs && log.audio) log.audio.peak = Math.max(log.audio.peak, audio.peak());
    if (!this.again && age >= WAIT.againMs && log.audio && !audio.silent) {
      this.again = true;
      log.audio.later = audio.reported.output;
    }
  }
  setTick(on: boolean): void {
    this.tick = on;
    if (!on) audio.cancelTicks();
  }

  /** Song time for the picture. */
  time(frameMs: number): number {
    const sec = this.smooth.update(audio.now(), frameMs);
    this.still = this.scrubbing || sec < this.due + this.clock.visualOffset / 1000;
    return Math.max(this.floor, this.clock.viewTime(sec));
  }
  scrubStart(): void {
    this.scrubbing = this.still = true;
    this.floor = -Infinity;
    this.clock.pause(audio.now());
    audio.stop();
  }
  scrub(time: number): void {
    this.clock.seek(time, audio.now());
  }
  scrubEnd(): void {
    this.scrubbing = false;
    log.seeks++;
    this.go();
  }
  stop(): void {
    clearInterval(this.timer);
    this.clock.pause(audio.now());
    audio.stop();
  }
}
