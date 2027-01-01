import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayDrag } from './play-drag';

let said: string[] = [];
let px = 0;
let may = true;
let room = Infinity;
let drag: PlayDrag;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
  [said, px, may, room] = [[], 0, true, Infinity];
  drag = new PlayDrag({
    may: () => may,
    start: () => said.push('start'),
    move: d => {
      px += d;
      const free = Math.abs(px) <= room;
      px = Math.max(-room, Math.min(room, px));
      return free;
    },
    end: () => said.push('end'),
  });
});
afterEach(() => void vi.useRealTimers());

const wait = (ms: number): void => void vi.advanceTimersByTime(ms);
const down = (id: number, x: number, y: number): void => drag.down({ id, x, y, t: performance.now() });
const move = (id: number, x: number, y: number): void => drag.move({ id, x, y, t: performance.now() });
/** by so many px in steps of 10 ms */
const swipe = (id: number, x: number, from: number, to: number, steps: number): void => {
  for (let i = 1; i <= steps; i++) {
    wait(10);
    move(id, x, from + ((to - from) * i) / steps);
  }
};

describe('a finger on the chart while it plays', () => {
  it('does nothing as long as it only lies there, trembles or goes sideways', () => {
    down(1, 100, 300);
    move(1, 104, 316);
    move(1, 160, 320);
    drag.up(1);
    expect([said, px, drag.active]).toEqual([[], 0, false]);
  });
  it('does nothing when px add up slowly, as under a thumb that grips the phone, and little when it then goes', () => {
    down(1, 100, 300);
    for (let y = 300; y <= 400; y += 2) {
      wait(100);
      move(1, 100, y);
    }
    expect([said, px]).toEqual([[], 0]);
    wait(5000);
    swipe(1, 100, 400, 430, 3);
    expect([said, px]).toEqual([['start'], 14]);
  });
  it('moves the picture by all it goes beyond the first 16 px, both ways, and the song goes on when it lifts', () => {
    down(1, 100, 300);
    move(1, 100, 350);
    expect([said, px]).toEqual([['start'], 34]);
    move(1, 100, 200);
    expect(px).toBe(-116);
    wait(200);
    drag.up(1);
    expect([said, px, drag.active]).toEqual([['start', 'end'], -116, false]);
  });
  it('turns back at once at the end of the chart', () => {
    room = 50;
    down(1, 100, 300);
    move(1, 100, 500);
    move(1, 100, 490);
    expect(px).toBe(40);
  });
  it('glides after a swipe, and the song waits until the chart stands', () => {
    down(1, 100, 300);
    swipe(1, 100, 300, 400, 5);
    drag.up(1);
    expect([said, drag.gliding]).toEqual([['start'], true]);
    const from = px;
    let frames = 0;
    for (; drag.gliding && frames < 500; frames++) drag.tick(1 / 60);
    expect(said).toEqual(['start', 'end']);
    expect(px - from).toBeGreaterThan(380); // 2000 px/s for 0.2 s, less the last 4 px
    expect(px - from).toBeLessThanOrEqual(400);
    expect(frames).toBeLessThan(90);
  });
  it('the glide ends at the end of the chart', () => {
    room = 120;
    down(1, 100, 300);
    swipe(1, 100, 300, 400, 5);
    drag.up(1);
    for (let i = 0; i < 10; i++) drag.tick(1 / 60);
    expect([said, px]).toEqual([['start', 'end'], 120]);
  });
  it('a touch catches the glide and has the chart at once', () => {
    down(1, 100, 300);
    swipe(1, 100, 300, 400, 5);
    drag.up(1);
    drag.tick(1 / 60);
    const at = px;
    down(2, 200, 300);
    drag.tick(1 / 60);
    expect([px, said]).toEqual([at, ['start']]);
    move(2, 200, 303);
    expect(px).toBe(at + 3);
    wait(200);
    drag.up(2);
    expect(said).toEqual(['start', 'end']);
  });
  it('a finger that the system took away does not fling', () => {
    down(1, 100, 300);
    swipe(1, 100, 300, 400, 5);
    drag.up(1, true);
    expect([said, drag.gliding]).toEqual([['start', 'end'], false]);
  });
  it('the other thumb takes over from one that rests, not from one that moves, and brings nothing along', () => {
    down(1, 100, 300);
    swipe(1, 100, 300, 400, 5);
    down(2, 300, 300);
    move(1, 100, 405);
    move(2, 300, 350);
    expect(px).toBe(89);
    wait(200);
    move(2, 300, 351);
    expect(px).toBe(89);
    move(2, 300, 386);
    expect(px).toBe(89 + 20);
    drag.up(1); // it has no say any more
    expect(said).toEqual(['start']);
    move(2, 300, 385);
    wait(200);
    drag.up(2);
    expect([px, said]).toEqual([108, ['start', 'end']]);
  });
  it('what the other thumb did while this one had the chart is not made up for when this one lifts', () => {
    down(1, 100, 300);
    down(2, 300, 300);
    for (let y = 320; y <= 500; y += 20) {
      wait(10);
      move(1, 100, y);
      move(2, 300, y);
    }
    wait(200);
    drag.up(1);
    move(2, 300, 501);
    expect([px, said, drag.active]).toEqual([184, ['start', 'end'], false]);
  });
  it('a thumb that was on the glass already takes the chart out of the glide of the other one, and keeps it', () => {
    down(2, 300, 300);
    down(1, 100, 300);
    swipe(1, 100, 300, 400, 5);
    drag.up(1);
    drag.tick(1 / 60);
    const at = px;
    move(2, 300, 320);
    expect([drag.gliding, px, said]).toEqual([false, at + 4, ['start']]);
    for (let i = 0; i < 100; i++) drag.tick(1 / 60);
    expect([px, said]).toEqual([at + 4, ['start']]);
    wait(200);
    drag.up(2);
    expect(said).toEqual(['start', 'end']);
  });
  it('gives way to the strip: what a finger does meanwhile does not count, after it it may drag again', () => {
    down(1, 100, 300);
    swipe(1, 100, 300, 400, 5);
    may = false;
    drag.giveWay();
    move(1, 100, 500);
    expect([px, drag.active]).toEqual([84, false]);
    may = true;
    move(1, 100, 505);
    expect([px, said]).toEqual([84, ['start']]);
    move(1, 100, 526);
    expect([px, said]).toEqual([94, ['start', 'start']]);
  });
  it('playing that ended drops it without a word; a page that lost its touches lets the song go on', () => {
    down(1, 100, 300);
    move(1, 100, 350);
    drag.drop();
    move(1, 100, 400);
    drag.up(1);
    expect([said, px]).toEqual([['start'], 34]);
    down(1, 100, 300);
    move(1, 100, 350);
    drag.letGo();
    drag.letGo();
    expect([said, drag.active]).toEqual([['start', 'start', 'end'], false]);
  });
});
