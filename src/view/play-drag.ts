/**
 * A finger on the chart while it plays: dragging it up or down moves the place, as in EDIT. No DOM, and no time of its
 * own: it says by how many px the picture moves, whoever owns the picture makes a time of that.
 * The song is silent from the moment a finger really drags until the chart stands still again. A finger that only lies
 * there, or goes sideways, does nothing.
 */
import { EDIT, PLAY } from '../data/config';
import { clamp } from './edit-view';
import type { TouchInfo } from './gestures';

export interface PlayDragEvents {
  /** false = something else has the song: what a finger does meanwhile counts for nothing */
  may(): boolean;
  /** the picture belongs to the finger from here on */
  start(): void;
  /** it goes down by so many px; false = it cannot go on that way */
  move(px: number): boolean;
  /** it stands still: the song goes on from here */
  end(): void;
}

interface Finger {
  x: number;
  y: number;
  /** where its drag began, when it has the chart */
  y0: number;
  /** where it was lately; the first one is where it was `withinMs` ago, or landed since */
  path: { t: number; x: number; y: number }[];
}

const now = (): number => performance.now();

export class PlayDrag {
  private readonly fingers = new Map<number, Finger>();
  private holder: Finger | null = null;
  /** px the chart still glides after the finger let go; null = it does not. Never together with a holder. */
  private left: number | null = null;

  constructor(private readonly on: PlayDragEvents) {}

  /** A finger or what is left of its swing moves the picture. */
  get active(): boolean {
    return this.holder !== null || this.left !== null;
  }
  get gliding(): boolean {
    return this.left !== null;
  }

  down({ id, x, y }: TouchInfo): void {
    const p: Finger = { x, y, y0: y, path: [{ t: now(), x, y }] };
    this.fingers.set(id, p);
    if (this.left !== null) this.hold(p); // it catches the chart in its glide and has it at once
  }
  private hold(p: Finger): void {
    if (this.holder) restart(this.holder); // it may take the chart back in the same way
    else if (this.left === null) this.on.start();
    this.left = null;
    this.holder = p;
  }

  move({ id, x, y }: TouchInfo): void {
    const p = this.fingers.get(id);
    if (!p) return;
    const t = now();
    let px = y - p.y;
    p.x = x;
    p.y = y;
    p.path.push({ t, x, y });
    while (p.path.length > 2 && t - p.path[1]!.t >= PLAY.drag.withinMs) p.path.shift();
    if (this.holder !== p) {
      // The other thumb takes the chart over only from one that rests. What it does before that counts for nothing.
      if (!this.on.may() || (this.holder && !resting(this.holder, t))) {
        restart(p);
        return;
      }
      const from = p.path[0]!;
      const dy = y - from.y;
      const { startPx } = PLAY.drag;
      if (Math.abs(dy) <= startPx || (Math.abs(dy) < Math.abs(x - from.x) && Math.abs(dy) <= EDIT.slideDyPx)) return;
      this.hold(p);
      p.y0 = from.y;
      px = dy - Math.sign(dy) * startPx; // all beyond that counts, also when a busy phone delivers a swipe as one move
    }
    this.on.move(px);
  }

  up(id: number, cancelled = false): void {
    const p = this.fingers.get(id);
    if (!p) return;
    this.fingers.delete(id);
    if (this.holder !== p) return;
    this.holder = null;
    for (const q of this.fingers.values()) restart(q);
    const speed = cancelled || Math.abs(p.y - p.y0) < EDIT.flingMinPx ? 0 : speedOf(p, now());
    if (Math.abs(speed) < EDIT.inertia.minFlingSpeed) this.on.end();
    else this.left = speed * EDIT.inertia.tau * PLAY.drag.glideTime;
  }

  /** Once per frame: the glide. It starts as fast as in EDIT and stops in half the time, where it is, on a row or not. */
  tick(dt: number): void {
    if (this.left === null) return;
    const { settleTau, tau: long, tailPx } = EDIT.inertia;
    const tau = settleTau + (long - settleTau) * Math.min(1, Math.abs(this.left) / (tailPx * PLAY.drag.glideTime));
    const px = this.left * (1 - Math.exp(-dt / (tau * PLAY.drag.glideTime)));
    this.left -= px;
    if (this.on.move(px) && Math.abs(this.left) > PLAY.drag.glideEndPx) return;
    this.left = null;
    this.on.end();
  }

  /** Something else moves the song from here on. The fingers may start anew after it. */
  giveWay(): void {
    this.holder = this.left = null;
    for (const p of this.fingers.values()) restart(p);
  }
  /** Playing ended: what is still on the glass has no part in what comes next. */
  drop(): void {
    this.fingers.clear();
    this.holder = this.left = null;
  }
  /** The page lost its touches: the song goes on from where the picture is. */
  letGo(): void {
    const { active } = this;
    this.drop();
    if (active) this.on.end();
  }
}

/** As if it had landed where it is. */
function restart(p: Finger): void {
  p.path = [{ t: now(), x: p.x, y: p.y }];
}
/** Did this finger hardly move of late? */
function resting(p: Finger, t: number): boolean {
  const from = t - EDIT.restMs;
  let y0 = p.path[0]!.y;
  for (const s of p.path) if (s.t <= from) y0 = s.y;
  return !p.path.some(s => s.t > from && Math.abs(s.y - y0) >= EDIT.restPx);
}
/** px per second when it was lifted; 0 when it rested before. */
function speedOf(p: Finger, t: number): number {
  const { sampleMs, stillMs, maxSpeed } = EDIT.inertia;
  const b = p.path.at(-1)!;
  const a = p.path.find((s, i) => b.t - s.t <= sampleMs || i === p.path.length - 2) ?? b;
  const dt = (b.t - a.t) / 1000;
  if (dt < 0.005 || t - b.t > stillMs) return 0;
  return clamp((b.y - a.y) / dt, -maxSpeed, maxSpeed);
}
