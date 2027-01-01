import { CLOCK } from '../numbers';
import type { SongClock } from './clock';

export interface ScheduledTick {
  /** song ms */
  time: number;
  /** audio second to play it at */
  when: number;
}

/**
 * Decides which tick sounds to hand to the audio clock now. Call it often (a timer is fine); each time it gives the
 * sounds of the next stretch, each exactly once. After play, seek or resume, call `restart` and cancel
 * what was already handed over.
 */
export class TickScheduler {
  /** song ms up to which everything was handed over */
  private done = 0;

  restart(clock: SongClock, audioSec: number): void {
    this.done = clock.songTime(audioSec);
  }

  /**
   * After `clock.setRate(rate, audioSec)`: the sounds due from `audioSec` on are given once more, at their new moments.
   * Cancel those, and only those, that were handed over for it or later.
   */
  rateChanged(clock: SongClock, audioSec: number): void {
    this.done = Math.min(this.done, clock.songTime(audioSec));
  }

  /** `timesIn(from, to)` lists the song times with from <= time < to, e.g. NoteIndex.headTimes. */
  next(clock: SongClock, audioSec: number, timesIn: (from: number, to: number) => readonly number[]): ScheduledTick[] {
    if (!clock.playing) return [];
    const until = clock.songTime(audioSec + CLOCK.tickAheadSec);
    if (!(until > this.done)) return [];
    const from = this.done;
    this.done = until;
    return timesIn(from, until)
      .map(time => ({ time, when: clock.audioTimeOf(time) }))
      .filter(t => t.when >= audioSec - CLOCK.tickLateSec)
      .map(t => ({ time: t.time, when: Math.max(t.when, audioSec) }));
  }
}
