/**
 * When the next picture is drawn. Chrome on Android gives a page no more than 60 frames a second on a faster screen,
 * except while a finger moves. A worker gets a frame for every refresh, and what is drawn on a canvas that was given
 * away (Paint) does not wait for the page. So what moves by itself is drawn at the worker's ticks, if it ticks faster
 * than the page. All else, and everything where that is not so, is drawn at the page's own frames: those are the
 * shorter way to the screen, by about a refresh.
 */
import { FRAMES } from '../data/config';

/** What the worker does: nothing, count its frames, or send each of them. */
const REST = 0;
const COUNT = 1;
const TICK = 2;

/** One tick is on its way at a time; if the page is late it gets the newest one. `gap` is the mean of some gaps, in ms. */
const WORKER = `let job=0,raf=0,last=0,n=0,gap=0,busy=false,late=0;
const send=t=>{busy=true;late=0;postMessage([performance.timeOrigin+t,gap])};
const frame=t=>{raf=job&&requestAnimationFrame(frame);if(!job)return;
if(!last)last=t;else if(++n===${FRAMES.count}){gap=(t-last)/n;n=0;last=t;if(job===${COUNT})send(t)}
if(job===${TICK}){if(busy)late=t;else send(t)}};
onmessage=e=>{const was=job;job=e.data;busy=false;if(!job||!was)last=n=gap=late=0;
if(job&&!raf)raf=requestAnimationFrame(frame);if(late&&job===${TICK})send(late)}`;

const median = (list: readonly number[]): number => [...list].sort((a, b) => a - b)[list.length >> 1] ?? 0;

export class Frames {
  /** What is drawn now belongs to a tick of the worker. */
  free = false;
  /** ms between two frames of the page, and of the worker, when both were last counted side by side; 0 = not known */
  pageGap = 0;
  tickGap = 0;
  private worker: Worker | null = null;
  private job = REST;
  /** the page's frame that is asked for, or: a tick is waited for */
  private raf = 0;
  private asked = false;
  private alarm: ReturnType<typeof setInterval> | undefined;
  private quiet = 0;
  private readonly gaps: number[] = [];
  private own = false;
  /** ticks are not tried before; how long that was from the last time; and since when they are taken */
  private again = 0;
  private rest: number = FRAMES.againMs / 2;
  private since = 0;
  private lastOwn = 0;
  private last = 0;

  constructor(private readonly draw: (t: number) => void) {
    if (!('transferControlToOffscreen' in HTMLCanvasElement.prototype)) return;
    try {
      const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }));
      this.worker = new Worker(url);
      this.worker.onmessage = (e: MessageEvent<[number, number]>) => this.tick(...e.data);
      this.worker.onerror = e => {
        e.preventDefault();
        this.worker = null;
        this.toPage();
      };
    } catch { /* not allowed here */ }
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) return;
      this.toPage(); // such a frame comes when the page is seen again
      this.tell(REST);
    });
  }

  private get faster(): boolean {
    return this.tickGap > 0 && this.pageGap < FRAMES.pageMs && this.tickGap < this.pageGap * FRAMES.faster;
  }
  /** One more picture, please. `own`: it moves by itself, no finger moves it. */
  next(own: boolean): void {
    own &&= this.worker !== null && !document.hidden;
    if (!own) this.asked = false;
    if (this.raf || this.asked) return;
    if (own && this.faster && performance.now() >= this.again) {
      this.asked = true;
      this.tell(TICK);
    } else {
      this.own = own;
      this.raf = requestAnimationFrame(t => this.page(t));
      this.tell(own ? COUNT : REST);
    }
  }
  /** Nothing that was asked for comes: the caller draws now. */
  cancel(): void {
    cancelAnimationFrame(this.raf);
    this.raf = this.lastOwn = 0;
    this.asked = this.free = false;
    this.tell(REST);
  }
  /** Both are counted anew, side by side. */
  compare(): void {
    this.gaps.length = this.pageGap = this.tickGap = this.lastOwn = 0;
    this.toPage(); // no tick is waited for while the worker rests
    this.tell(REST);
  }

  private page(t: number): void {
    this.raf = 0;
    if (this.own && this.lastOwn && this.gaps.push(t - this.lastOwn) >= FRAMES.pageCount) this.pageGap = median(this.gaps.splice(0));
    this.lastOwn = this.own ? t : 0;
    this.show(t);
  }
  private tick(at: number, gap: number): void {
    this.quiet = 0;
    if (gap && this.job) this.tickGap = gap;
    if (this.job === TICK && !this.faster && this.asked) this.tooMany();
    if (!this.asked) return;
    this.asked = false;
    this.lastOwn = 0;
    this.free = true;
    // the worker counts from its own start
    const t = at - performance.timeOrigin;
    const now = performance.now();
    this.show(Math.abs(now - t) < FRAMES.clockMs ? t : now);
    this.free = false;
    // It came to rest. The last picture is for the page's own canvas: that one is kept when the page is out of sight.
    if (!this.raf && !this.asked) this.next(false);
  }
  private tooMany(): void {
    const now = performance.now();
    this.rest = now - this.since > this.rest ? FRAMES.againMs : Math.min(this.rest * 2, FRAMES.againMaxMs);
    this.again = now + this.rest;
  }
  private show(t: number): void {
    this.last = Math.max(this.last, t); // from one clock to the other time does not go back
    this.draw(this.last);
    if (!this.raf && !this.asked) this.tell(REST);
  }

  private toPage(): void {
    if (!this.asked) return;
    this.asked = false;
    this.next(false);
  }
  private tell(job: number): void {
    if (job === this.job && job !== TICK) return;
    if ((job === TICK) !== (this.job === TICK)) {
      clearInterval(this.alarm);
      this.quiet = 0;
      this.since = performance.now();
      if (job === TICK)
        this.alarm = setInterval(() => {
          if (++this.quiet < FRAMES.quiet) return;
          this.tickGap = 0; // it is silent; should it count again, it is heard again
          this.toPage();
        }, FRAMES.alarmMs);
    }
    this.job = job;
    this.worker?.postMessage(job);
  }
}
