/** Made-up files for tests. Nothing here comes from a real map or song. */

export interface SampleOptions {
  version?: number;
  mode?: number;
  keys?: number | string;
  eol?: string;
  bom?: boolean;
  /** false = the last line has no line ending */
  finalEol?: boolean;
  audio?: string;
  background?: string;
  difficulty?: string;
  timing?: string[];
  objects?: string[];
}

export const SAMPLE_TIMING = ['500,400.5,4,2,0,60,1,0', '500,-50,4,2,0,60,0,0', '3703.5,-133.333333333333,4,2,1,60,0,1'];

export const SAMPLE_OBJECTS = [
  '36,192,500,1,0,0:0:0:0:',
  '109,192,500,5,8,2:3:1:70:clap.wav',
  '256,192,900,128,2,1300:0:1:0:0:',
  '475,100,900,1,0',
  '329,192,1301,132,4,1701:2:2:3:40:end.wav',
  '182,192,2102,1,0,0:0:0:0:',
];

export function sampleOsu(options: SampleOptions = {}): string {
  const eol = options.eol ?? '\r\n';
  const lines = [
    `osu file format v${options.version ?? 14}`,
    '',
    '[General]',
    `AudioFilename: ${options.audio ?? 'audio.mp3'}`,
    'AudioLeadIn: 0',
    'PreviewTime: 1234',
    `Mode: ${options.mode ?? 3}`,
    'SpecialStyle: 0',
    '',
    '[Editor]',
    'DistanceSpacing: 1.2',
    'BeatDivisor: 4',
    '',
    '[Metadata]',
    'Title:Made Up // not a comment',
    'TitleUnicode:지어낸 곡',
    'Artist:Nobody',
    'ArtistUnicode:아무개',
    'Creator:somebody else',
    `Version:${options.difficulty ?? '7K Test'}`,
    'Source:',
    'Tags:one two',
    'BeatmapID:4321',
    'BeatmapSetID:987',
    '',
    '[Difficulty]',
    'HPDrainRate:8',
    `CircleSize:${options.keys ?? 7}`,
    'OverallDifficulty:8',
    'ApproachRate:5',
    'SliderMultiplier:1.4',
    'SliderTickRate:1',
    '',
    '[Events]',
    '//Background and Video events',
    `0,0,"${options.background ?? 'bg.jpg'}",0,0`,
    '//Break Periods',
    '2,5000,6000',
    '',
    '[TimingPoints]',
    ...(options.timing ?? SAMPLE_TIMING),
    '',
    '[MadeUpSection]',
    'Anything: goes, here // really',
    '',
    '[HitObjects]',
    ...(options.objects ?? SAMPLE_OBJECTS),
  ];
  return (options.bom ? '\ufeff' : '') + lines.join(eol) + (options.finalEol === false ? '' : eol);
}

export const utf8 = (text: string): Uint8Array => new Uint8Array(new TextEncoder().encode(text));
export const text = (bytes: Uint8Array): string => new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);

/** Repeatable random numbers. */
export function random(seed: number): { int(below: number): number; pick<T>(list: readonly T[]): T; chance(p: number): boolean } {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (below: number): number => Math.floor(next() * below);
  return { int, pick: (list) => list[int(list.length)]!, chance: (p) => next() < p };
}

export interface RawZipFile {
  name: Uint8Array;
  data: Uint8Array;
  /** packed bytes when `method` is not 0 */
  packed?: Uint8Array;
  method?: number;
  flags?: number;
  crc: number;
  /** sizes and checksum after the data, zeros in the local header */
  descriptor?: boolean;
  extra?: Uint8Array;
  localExtra?: Uint8Array;
  claimedSize?: number;
  /** points at this other file's data instead of its own */
  shareWith?: number;
}

/** A zip built by hand, byte by byte, so that odd and hostile ones can be made too. */
export function rawZip(files: readonly RawZipFile[], comment: Uint8Array = new Uint8Array(0)): Uint8Array {
  const out: number[] = [];
  const u16 = (v: number): void => void out.push(v & 255, (v >>> 8) & 255);
  const u32 = (v: number): void => (u16(v & 0xffff), u16(v >>> 16));
  const all = (b: Uint8Array): void => b.forEach((x) => void out.push(x));
  const none = new Uint8Array(0);
  const offsets: number[] = [];
  const flagsOf = (f: RawZipFile): number => (f.flags ?? 0) | (f.descriptor ? 8 : 0);
  for (const f of files) {
    if (f.shareWith !== undefined) {
      offsets.push(offsets[f.shareWith]!);
      continue;
    }
    offsets.push(out.length);
    const body = f.packed ?? f.data;
    u32(0x04034b50);
    u16(20);
    u16(flagsOf(f));
    u16(f.method ?? 0);
    u16(0x6000);
    u16(0x5a21);
    u32(f.descriptor ? 0 : f.crc);
    u32(f.descriptor ? 0 : body.length);
    u32(f.descriptor ? 0 : (f.claimedSize ?? f.data.length));
    u16(f.name.length);
    u16((f.localExtra ?? none).length);
    all(f.name);
    all(f.localExtra ?? none);
    all(body);
    if (f.descriptor) {
      u32(0x08074b50);
      u32(f.crc);
      u32(body.length);
      u32(f.data.length);
    }
  }
  const list = out.length;
  files.forEach((f, i) => {
    const body = f.packed ?? f.data;
    u32(0x02014b50);
    u16(20);
    u16(20);
    u16(flagsOf(f));
    u16(f.method ?? 0);
    u16(0x6000);
    u16(0x5a21);
    u32(f.crc);
    u32(body.length);
    u32(f.claimedSize ?? f.data.length);
    u16(f.name.length);
    u16((f.extra ?? none).length);
    u16(0);
    u16(0);
    u16(0);
    u32(0);
    u32(offsets[i]!);
    all(f.name);
    all(f.extra ?? none);
  });
  const size = out.length - list;
  u32(0x06054b50);
  u16(0);
  u16(0);
  u16(files.length);
  u16(files.length);
  u32(size);
  u32(list);
  u16(comment.length);
  all(comment);
  return Uint8Array.from(out);
}
