/** One playback: the song clock, the sound, the tick sounds and the picture's time. */
import { AudioTimeSmoother, type NoteIndex, SongClock, TickScheduler } from '../core/time';
import { CLOCK } from '../core/numbers';
import { PLAY } from '../data/config';
import { audio } from './audio';
import { log } from './log';

export class Player {
  readonly clock = new SongClock();
  private readonly smooth = new AudioTimeSmoother();
  private readonly ticker = new TickScheduler();
  private timer: ReturnType<typeof setInterval> | undefined;
  private startedAt = 0;
  scrubbing = false;

  constructor(
    private readonly buffer: AudioBuffer | null,
    private readonly notes: NoteIndex,
    readonly from: number,
    offset: number,
    public tick: boolean,
    /** the audio clock stopped by itself (a call, another app) */
    private readonly lost: () => void,
    /** the audio clock runs after all: from here on there is sound */
    private readonly joined: () => void,
  ) {
    this.clock.setVisualOffset(offset);
    this.clock.seek(from, audio.now());
    this.go();
    this.timer = setInterval(() => this.pump(), PLAY.tickTimerMs);
  }

  private go(): void {
    const t = audio.now();
    // An early picture starts at the line like any other; the sound follows by as much as the picture is ahead.
    this.clock.play(t, CLOCK.startLeadSec + Math.max(0, -this.clock.visualOffset) / 1000);
    const { when, from } = this.clock.fileStart();
    if (this.buffer) audio.start(this.buffer, when, from);
    else audio.stop();
    this.ticker.restart(this.clock, t);
    this.smooth.reset();
    this.startedAt = performance.now();
    this.pump();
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
    if (performance.now() - this.startedAt < PLAY.listenMs && log.audio) log.audio.peak = Math.max(log.audio.peak, audio.peak());
  }
  setTick(on: boolean): void {
    this.tick = on;
    if (!on) audio.cancelTicks();
  }

  /** Song time for the picture. */
  time(frameMs: number): number {
    return this.clock.viewTime(this.smooth.update(audio.now(), frameMs));
  }
  scrubStart(): void {
    this.scrubbing = true;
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
  stop(): number {
    clearInterval(this.timer);
    const at = this.clock.pause(audio.now());
    audio.stop();
    return at;
  }
}
