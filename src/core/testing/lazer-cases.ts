/**
 * Made-up files for which osu!lazer (ppy.osu.Game 2026.1204.0, run without a window) was asked what it makes of them.
 * Its answers are in lazer-answers.ts; they are measured, not worked out by hand. Change a case and its answer is void.
 */
interface Parts {
  /** the whole first line */
  first?: string;
  general?: readonly string[];
  difficulty?: readonly string[];
  events?: readonly string[];
  timing?: readonly string[];
  objects?: readonly string[];
  /** replaces everything after the first line */
  body?: readonly string[];
}

function file(p: Parts): string {
  const body = p.body ?? [
    '[General]', ...(p.general ?? ['AudioFilename: a.mp3', 'PreviewTime: 1000', 'Mode: 3']),
    '[Metadata]', 'Title:Made up', 'Artist:Nobody', 'Creator:somebody', 'Version:case', 'BeatmapID:0', 'BeatmapSetID:-1',
    '[Difficulty]', ...(p.difficulty ?? ['HPDrainRate:8', 'CircleSize:7', 'OverallDifficulty:8', 'ApproachRate:5', 'SliderMultiplier:1.4', 'SliderTickRate:1']),
    '[Events]', ...(p.events ?? ['0,0,"bg.jpg",0,0']),
    '[TimingPoints]', ...(p.timing ?? ['0,400,4,2,1,60,1,0']),
    '[HitObjects]', ...(p.objects ?? ['36,192,1000,1,0,0:0:0:0:', '475,192,3000,1,0,0:0:0:0:']),
  ];
  return [p.first ?? 'osu file format v14', ...body, ''].join('\n');
}

const tap = (time: number, x: number | string = 36): string => `${x},192,${time},1,0,0:0:0:0:`;
const keys = (value: string): string => file({ difficulty: [`CircleSize:${value}`], objects: [tap(1000, 0), tap(2000, 300), tap(3000, 511)] });
const timed = (...timing: string[]): string => file({ timing, objects: [tap(100), tap(4500), tap(9000)] });
const settings = (cs: number, rest: readonly string[]): string[] => [...rest, `CircleSize:${cs}`];
const spinners = (count: number): string[] => Array.from({ length: count }, (_, i) => `256,192,${1000 + i * 1000},12,0,${1500 + i * 1000},0:0:0:0:`);

export const CASES: Readonly<Record<string, string>> = {
  // ---- reading ----
  'x on the edge of a column': file({ objects: ['219.42857', '219.428571', '292.571428', '365.71428', '438.85714', '73.14286', '146.28571', '512', '-3'].map((x, i) => tap(1000 + i * 100, x)), first: 'osu file format v128' }),
  'x and time as .NET reads numbers': file({
    objects: [' 36 ,192,1000,1,0', '\u00a036,192,1100,1,0', '36,192,\u30001200,1,0', '\ufeff36,192,1300,1,0', '36\0,192,1400,1,0', '36,192,+1500,1,0', '131072.001,192,1600,1,0', '131073,192,1700,1,0', '36,192,1.8e3,1,0', '.5,5.,1900,1,0', '0x24,192,2000,1,0', '36,192,2100,1.0,0', '36,192,2200,1,'],
  }),
  'lines that begin with a space': file({ objects: [' 36,192,1000,1,0', '\t109,192,2000,1,0', '_36,192,2500,1,0', '  // 36,192,2600,1,0', '475,192,3000,1,0'], timing: ['0,400,4,2,1,60,1,0', ' 2000,-50,4,2,1,60,0,0'] }),
  'keys 7,0': keys('7,0'), 'keys 6.5': keys('6.5'), 'keys 6.5000001': keys('6.5000001'), 'keys 7.4999999': keys('7.4999999'), 'keys 7.5': keys('7.5'),
  'keys 0': keys('0'), 'keys 9': keys('9'), 'keys 10': keys('10'), 'keys 11': keys('11'), 'keys 13': keys('13'), 'keys 17': keys('17'), 'keys 19': keys('19'), 'keys 40': keys('40'),
  'a section of an unknown name counts as General': file({ body: ['[General]', 'Mode: 0', '[Difficulty]', 'CircleSize:7', '[Whatever]', 'Mode: 3', 'PreviewTime: 77', '[TimingPoints]', '0,400,4,2,1,60,1,0', '[HitObjects]', tap(1000)] }),
  'a section by its number': file({ body: ['[0]', 'Mode: 3', '[3]', 'CircleSize:4', '[ TimingPoints ]', '0,400,4,2,1,60,1,0', '[7]', tap(1000, 300)] }),
  'a mode out of range is not read': file({ general: ['Mode: 3', 'Mode: 7'] }),
  'timing before the mode has no SV': file({ body: ['[TimingPoints]', '0,400,4,2,1,60,1,0', '1000,-50,4,2,1,60,0,0', '[General]', 'Mode: 3', '[Difficulty]', 'CircleSize:7', '[TimingPoints]', '2000,-200,4,2,1,60,0,0', '[HitObjects]', tap(100), tap(4000)] }),
  'two kinds of object in one': file({ objects: [tap(1000), '36,192,2000,129,0,2500:0:0:0:0:'] }),
  'v3: 24 ms later, and long notes no shorter than that': file({ first: 'osu file format v3', objects: [tap(1000), '36,192,2000,128,0,2010:0:0:0:0:', '36,192,3000,128,0,3500:0:0:0:0:', '256,192,4000,12,0,4500'] }),
  'v4: the same': file({ first: 'osu file format v4', objects: ['36,192,2000,128,0,2010:0:0:0:0:', '36,192,3000,128,0,3500:0:0:0:0:'] }),
  'v5: no shift': file({ first: 'osu file format v5', objects: ['36,192,2000,128,0,2010:0:0:0:0:'] }),
  'first line without a number': file({ first: 'osu file format v' }),
  'first line with 14.0': file({ first: 'osu file format v14.0' }),
  'first line without the header': file({ first: '// made by hand' }),
  'names of files': file({ general: ['Mode: 3', 'AudioFilename: "Sub\\\\my song.mp3"'], events: ['0,0,"a, b.png",0,0'] }),
  'background as a video, and one only as a sprite': file({ events: ['Sprite,Background,Centre,"sprite.png",320,240', 'Video,0,"pic.PNG"'] }),

  // ---- sliders and spinners ----
  sliders: file({
    timing: ['0,500,4,2,1,60,1,0', '1000,-50,4,2,1,60,0,0', '3000,-2000,4,2,1,60,0,0', '5000,NaN,4,2,1,60,0,0', '6000,250,4,2,1,60,1,0'],
    objects: [
      '100,100,200,2,0,L|240:100,1,140', '100,100,1200,2,0,L|240:100,2,140', '400,100,3200,2,0,B|240:100,1,70', '400,100,5200,2,0,P|300:100|200:200,3,35.5',
      '400,100,6200,2,0,L|300:100,1', '400,100,7200,2,0,L|300:100,0,0', '400,100,7700,2,0,L|300:100|300:100,1,200', '400,100,8200,2,0,C|400:100,1,50', '400,100,8700,2,0,L|300:100,9001,10', '400,100,9200,2,0,L|300:x,1,10', '400,100,9700,2,0,L|300:100,x,10',
    ],
  }),
  'sliders before the first red line': file({ timing: ['5000,250,4,2,1,60,1,0'], difficulty: settings(7, ['SliderMultiplier:9']), objects: ['100,100,200,2,0,L|240:100,1,140'] }),
  spinners: file({ objects: spinners(12) }),
  'spinners with other settings': file({ difficulty: settings(7, ['HPDrainRate:6.5', 'OverallDifficulty:7.3', 'ApproachRate:9.5']), objects: spinners(12) }),
  'spinners without ApproachRate, 4K': file({ difficulty: settings(4, ['HPDrainRate:3', 'OverallDifficulty:2.5']), objects: spinners(12) }),
  'spinners in 8K, some short with a finish': file({ difficulty: settings(8, ['HPDrainRate:5', 'OverallDifficulty:5', 'ApproachRate:5']), objects: ['256,192,1000,12,4,1500', '256,192,2000,12,4,3500', '256,192,4000,12,0,4099', '256,192,5000,12,0,5100', '256,192,6000,12,0,5000', '256,192,7000,12,2,7300.9'] }),

  // ---- timing and scrolling ----
  'a green line that changes nothing, before the red one': timed('0,-100,4,2,1,60,0,0', '1000,400,4,2,1,60,1,0'),
  'a green line before the red one': timed('0,-50,4,2,1,60,0,0', '1000,400,4,2,1,60,1,0', '5000,-100,4,2,1,60,0,0'),
  'the same, but it turns kiai on': timed('0,-100,4,2,1,60,0,1', '1000,400,4,2,1,60,1,0'),
  'lines out of order': timed('0,500,4,2,1,60,1,0', '4000,-100,4,2,1,60,0,0', '2000,-50,4,2,1,60,0,0'),
  'lines out of order, the later one is not the same': timed('0,500,4,2,1,60,1,0', '4000,-25,4,2,1,60,0,0', '2000,-50,4,2,1,60,0,0', '4000,-100,4,2,1,60,0,0'),
  'two green lines at one time': timed('0,500,4,2,1,60,1,0', '2000,-50,4,2,1,60,0,0', '2000,-200,4,2,1,60,0,0'),
  'green, then red, at one time': timed('0,-50,4,2,1,60,0,0', '0,500,4,2,1,60,1,0', '3000,250,4,2,1,60,1,0'),
  'measure lines of a red line before 0, the first one left out': timed('-500,400,4,2,1,60,1,8'),
  'measure lines of red lines that leave the first one out': timed('0,400,4,2,1,60,1,8', '4100,300,3,2,1,60,1,8'),
  'no red line': timed('0,-50,4,2,1,60,0,0'),
  'no line at all': file({ timing: [], difficulty: settings(7, ['SliderMultiplier:2.2']), objects: [tap(100), tap(4500), tap(9000)] }),
  'the most common beat stays within the red lines': timed('0,476.190476190476,4,2,1,60,1,0'),
  'two tempos': timed('0,400,4,2,1,60,1,0', '6000,300,4,2,1,60,1,0', '7000,-50,4,2,1,60,0,0'),
};
