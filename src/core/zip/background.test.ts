import { describe, expect, it } from 'vitest';
import { sampleOsu, utf8 } from '../testing/fixtures';
import { openOsz } from './osz';
import { writeZip } from './write';

/** Lines of [Events] and the file osu!lazer 2026.1204.0 showed for them after importing such a set; null = none. */
const LAZER: [events: string, file: string | null][] = [
  ['0,0,"plain.jpg",0,0', 'plain.jpg'],
  ['0,0,"PLAIN.jPg",0,0', 'plain.jpg'],
  ['0,0,plain.jpg', 'plain.jpg'],
  ['Background,0,"plain.jpg",0,0', 'plain.jpg'],
  ['0,0,"sub\\folder\\deep.png",0,0', 'Sub/Folder/Deep.PNG'],
  ['0,0,"Sub\\\\Folder\\\\Deep.PNG",0,0', 'Sub/Folder/Deep.PNG'],
  ['0,0,"Sub/Folder/Deep.PNG",0,0', 'Sub/Folder/Deep.PNG'],
  ['0,0,"Deep.PNG",0,0', null],
  ['0,0,"./plain.jpg",0,0', null],
  ['0,0," plain.jpg ",0,0', null],
  ['0,0,"plain.jpg" ,0,0', null],
  ['0,0,"a, b.jpg",0,0', null],
  ['0,0,"nope.jpg",0,0', null],
  ['0,0', null],
  ['Video,0,"clip.mp4"', null],
  ['Video,0,"clip.mp4"\r\n0,0,"plain.jpg",0,0', 'plain.jpg'],
  ['0,0,"plain.jpg",0,0\r\nVideo,0,"clip.mp4"', 'plain.jpg'],
  ['1,0,"plain.jpg"', 'plain.jpg'],
  ['0,0,"plain.jpg",0,0\r\n0,0,"plain.png",0,0', 'plain.png'],
  ['Sprite,Background,Centre,"plain.png",320,240', 'plain.png'],
  ['//Background and Video events', null],
];

describe('the background of a difficulty', () => {
  it('is the file lazer takes', () => {
    const files = ['plain.jpg', 'plain.png', 'Sub/Folder/Deep.PNG', 'clip.mp4', 'a, b.jpg'].map(name => ({ name, data: utf8(name) }));
    const charts = LAZER.map(([events], i) => ({ name: `${i}.osu`, data: utf8(sampleOsu({ difficulty: `${i}` }).replace('0,0,"bg.jpg",0,0', () => events)) }));
    const set = openOsz(writeZip(null, new Map(), [...charts, ...files]));
    expect(set.difficulties.map((d, i) => [LAZER[i]![0], d.background?.name ?? null])).toEqual(LAZER);
  });
});
