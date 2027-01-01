/** One playback: the song clock, the sound, the tick sounds and the picture's time. */
import { AudioTimeSmoother, type NoteIndex, SongClock, TickScheduler } from '../core/time';
import { CLOCK, RATE } from '../core/numbers';
import { PLAY, RATE_SOUND, WAIT } from '../data/config';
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
  /** The rate the picture moves at, in hundredths: a new one counts there when it is heard. */
  shownRate: number;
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
    /** hundredths */
    private rate: number,
    public tick: boolean,
    /** the audio clock stopped by itself (a call, another app) */
    private readonly lost: () => void,
    /** the audio clock runs after all: from here on there is sound */
    private readonly joined: () => void,
  ) {
    this.since = from;
    this.shownRate = rate;
    this.clock.setVisualOffset(wait);
    this.clock.seek(from, audio.now());
    this.go();
    this.timer = setInterval(() => this.pump(), PLAY.tickTimerMs);
  }

  private go(): void {
    const t = audio.now();
    this.since = this.clock.songTime(t);
    this.clock.setRate(this.rate / RATE.one, t);
    this.due = this.clock.play(t, this.rate === RATE.one ? CLOCK.startLeadSec : RATE_SOUND.startLeadSec);
    this.still = true;
    const { when, from } = this.clock.fileStart();
    if (this.buffer) this.timed(() => audio.start(this.buffer!, when, from, this.rate));
    else audio.stop();
    this.ticker.restart(this.clock, t);
    this.smooth.reset();
    this.startedAt = performance.now();
    this.pump();
  }
  /** Sound at another rate is made before it plays: the report tells how long that takes this phone. */
  private timed<T>(make: () => T): T {
    const t0 = performance.now();
    const made = make();
    if (this.rate !== RATE.one) log.rate.ms = Math.max(log.rate.ms, performance.now() - t0);
    return made;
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
    if (!on) return audio.cancelTicks();
    this.ticker.rateChanged(this.clock, audio.now()); // those that went by unheard ahead of time
    this.pump();
  }

  /** Another rate from now on. The song stays where it is. */
  setRate(rate: number): void {
    this.rate = rate;
    const { clock } = this;
    const t = audio.now();
    if (!clock.playing) clock.setRate(rate / RATE.one, t); // a finger holds the song: it goes on at this rate
    else if (t < this.due) {
      // nothing sounded yet: it begins anew
      clock.pause(t);
      this.go();
    } else {
      log.rate.changes++;
      const at = this.timed(() => audio.setRate(rate));
      clock.setRate(rate / RATE.one, at);
      audio.cancelTicks(at);
      this.ticker.rateChanged(clock, at);
      this.pump();
    }
  }

  /** Song time for the picture. */
  time(frameMs: number): number {
    const sec = this.smooth.update(audio.now(), frameMs);
    this.shownRate = Math.round(this.clock.viewRate(sec) * RATE.one);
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
