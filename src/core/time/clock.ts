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
  /** the stretches before the last change of the rate: each counts from its `sec` on */
  private before: { ms: number; sec: number; speed: number }[] = [];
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

  /**
   * Changes the rate without a jump of the song, from `audioSec` on, which may lie a moment ahead: until then the old
   * rate goes on. The picture follows when the sound of that moment is heard. Returns the audio time from which the
   * new rate counts.
   */
  setRate(rate: number, audioSec: number): number {
    if (!(rate > 0 && rate < Infinity)) throw new RangeError(`rate ${rate}`);
    if (this.running && audioSec > this.anchorSec) {
      const ms = this.at(audioSec);
      this.before.push({ ms: this.anchorMs, sec: this.anchorSec, speed: this.speed });
      if (this.before.length > CLOCK.ratesKept) this.before.shift();
      this.anchorMs = ms;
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
    this.before = [];
    this.startMs = songMs;
    this.shown = songMs;
  }

  /** The stretch of one rate that an audio time lies in; `late` = so many ms of real time earlier. */
  private stretchAt(audioSec: number, late: number): { ms: number; sec: number; speed: number } {
    let from = { ms: this.anchorMs, sec: this.anchorSec, speed: this.speed };
    for (let i = this.before.length - 1; i >= 0 && (audioSec - from.sec) * 1000 < late; i--) from = this.before[i]!;
    return from;
  }
  /** Song ms at an audio time while playing, also before the sound begins. */
  private at(audioSec: number, late = 0): number {
    const from = this.stretchAt(audioSec, late);
    return from.ms + ((audioSec - from.sec) * 1000 - late) * from.speed;
  }

  /** Song ms the audio clock is at. Waits at the start until the sound is due. */
  songTime(audioSec: number): number {
    if (!this.running) return this.anchorMs;
    return Math.max(this.before[0]?.ms ?? this.anchorMs, this.at(audioSec));
  }

  /** Song ms to draw. Never goes back while playing, whatever the audio clock reports. */
  viewTime(audioSec: number): number {
    if (!this.running) return this.anchorMs;
    // the offset is real time, so at another rate it is worth a different stretch of song
    this.shown = Math.max(this.shown, this.at(audioSec, this.offset));
    return this.shown;
  }

  /** The rate the picture moves at: a new one counts there when its sound is heard. */
  viewRate(audioSec: number): number {
    return this.running ? this.stretchAt(audioSec, this.offset).speed : this.speed;
  }

  /** Audio second at which a song time is due. Only meaningful while playing. */
  audioTimeOf(songMs: number): number {
    let from = { ms: this.anchorMs, sec: this.anchorSec, speed: this.speed };
    for (let i = this.before.length - 1; i >= 0 && songMs < from.ms; i--) from = this.before[i]!;
    return from.sec + (songMs - from.ms) / 1000 / from.speed;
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
 * to the audio clock, by the time that went by and not by the number of frames: so a screen of 120 Hz is as even as
 * one of 60. The result never goes back.
 */
export class AudioTimeSmoother {
  private value = 0;
  private lastMs: number | null = null;
  /** seconds since the start, or since the two clocks were last far apart */
  private age = 0;

  /** Call after play, seek and return from the background: the next reading is taken as it is. */
  reset(): void {
    this.lastMs = null;
  }

  update(audioSec: number, frameMs: number): number {
    if (this.lastMs === null) {
      this.value = audioSec;
      this.age = 0;
    } else {
      const { quick, slow, far, jump } = CLOCK.smoothSec;
      const dt = Math.max(0, frameMs - this.lastMs) / 1000;
      const guess = this.value + dt;
      const error = audioSec - guess;
      const off = Math.abs(error);
      this.age = off > far ? 0 : this.age + dt;
      const share = 1 - Math.exp(-dt / Math.min(slow, Math.max(quick, this.age)));
      this.value = Math.max(this.value, off > jump ? audioSec : guess + error * share);
    }
    this.lastMs = frameMs;
    return this.value;
  }
}
