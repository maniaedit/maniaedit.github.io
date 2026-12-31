import { CLOCK } from '../numbers';

/**
 * The one song clock. It only does the arithmetic: every call is given the current time of the audio clock
 * (seconds, e.g. an AudioContext's), and tells when and from where the caller has to start the sound.
 *
 * Two times: `songTime` is what the audio clock is playing, `viewTime` what the screen shows. They differ by the
 * offset of the earphones, which moves the picture only.
 */
export class SongClock {
  private running = false;
  /** song ms at audio second `anchorSec`; paused: the time it stands at */
  private anchorMs = 0;
  private anchorSec = 0;
  private speed = 1;
  private offset = 0;
  /** where the picture last started from (play or seek); it never shows what lies before */
  private startMs = 0;
  /** the latest time shown since then */
  private shown = 0;

  get playing(): boolean {
    return this.running;
  }

  get rate(): number {
    return this.speed;
  }

  /** ms the sound reaches the ear later than the audio clock says; positive = the picture waits. */
  get visualOffset(): number {
    return this.offset;
  }

  /** Starts from where the clock stands. The sound is due at the returned audio time. */
  play(audioSec: number, leadSec: number = CLOCK.startLeadSec): number {
    if (!this.running) {
      this.running = true;
      this.anchor(this.anchorMs, audioSec + leadSec);
    }
    return this.anchorSec;
  }

  /** Stops at the time on screen, so the picture stands still where it was. Returns that time. */
  pause(audioSec: number): number {
    if (this.running) {
      const at = this.viewTime(audioSec);
      this.running = false;
      this.anchor(at, audioSec);
    }
    return this.anchorMs;
  }

  /** Jumps to a time, playing or not. While playing, the sound has to be started anew at the returned audio time. */
  seek(songMs: number, audioSec: number, leadSec: number = CLOCK.startLeadSec): number {
    this.anchor(songMs, audioSec + (this.running ? leadSec : 0));
    return this.anchorSec;
  }

  /** Changes the rate without a jump of the song. Returns the audio time from which the new rate counts. */
  setRate(rate: number, audioSec: number): number {
    if (!(rate > 0 && rate < Infinity)) throw new RangeError(`rate ${rate}`);
    if (this.running && audioSec > this.anchorSec) {
      this.anchorMs = this.songTime(audioSec);
      this.anchorSec = audioSec;
    }
    this.speed = rate;
    return this.anchorSec;
  }

  /** Moves the picture against the sound. The picture may step back here: the owner moved it. */
  setVisualOffset(ms: number): void {
    this.offset = ms;
    this.shown = this.startMs;
  }

  private anchor(songMs: number, audioSec: number): void {
    this.anchorMs = songMs;
    this.anchorSec = audioSec;
    this.startMs = songMs;
    this.shown = songMs;
  }

  /** Song ms the audio clock is at. Waits at the start until the sound is due. */
  songTime(audioSec: number): number {
    if (!this.running) return this.anchorMs;
    return this.anchorMs + Math.max(0, audioSec - this.anchorSec) * 1000 * this.speed;
  }

  /** Song ms to draw. Never goes back while playing, whatever the audio clock reports. */
  viewTime(audioSec: number): number {
    if (!this.running) return this.anchorMs;
    // the offset is real time, so at another rate it is worth a different stretch of song
    const t = this.anchorMs + ((audioSec - this.anchorSec) * 1000 - this.offset) * this.speed;
    this.shown = Math.max(this.shown, t);
    return this.shown;
  }

  /** Audio second at which a song time is due. Only meaningful while playing. */
  audioTimeOf(songMs: number): number {
    return this.anchorSec + (songMs - this.anchorMs) / 1000 / this.speed;
  }

  /**
   * How to start the audio file for the current anchor: at audio second `when`, from file second `from`.
   * `fileOffsetMs` = where song time 0 lies in the decoded file (its measured correction). Before the file begins,
   * the start is moved later instead.
   */
  fileStart(fileOffsetMs = 0): { when: number; from: number } {
    const inFile = this.anchorMs + fileOffsetMs;
    return {
      when: this.anchorSec + Math.max(0, -inFile) / 1000 / this.speed,
      from: Math.max(0, inFile) / 1000,
    };
  }
}

/**
 * Audio clocks advance in steps, which makes scrolling shake. This follows the screen's clock and is pulled gently
 * to the audio clock. The result never goes back.
 */
export class AudioTimeSmoother {
  private value = 0;
  private lastMs: number | null = null;

  /** Call after play, seek and return from the background: the next reading is taken as it is. */
  reset(): void {
    this.lastMs = null;
  }

  update(audioSec: number, frameMs: number): number {
    if (this.lastMs === null) {
      this.value = audioSec;
    } else {
      const guess = this.value + Math.max(0, frameMs - this.lastMs) / 1000;
      const error = audioSec - guess;
      const next = Math.abs(error) > CLOCK.smoothJumpSec ? audioSec : guess + error * CLOCK.smoothShare;
      this.value = Math.max(this.value, next);
    }
    this.lastMs = frameMs;
    return this.value;
  }
}
