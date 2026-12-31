import { random } from '../../../app/src/core/testing/fixtures';
const enc = (s: string) => new TextEncoder().encode(s);
type R = ReturnType<typeof random>;

const ODD_NUM = ['', ' ', 'abc', '1e3', '1.5e3', '1E+3', '0x10', '1_000', '+12', '-12', '--1', '1 2', ' 12', '12 ', '\t12', '12.', '.5', '.', '-.5', '-0', '00012', 'NaN', 'nan', '-NaN', 'Infinity', '-Infinity', '∞', '1e400', '2147483647', '2147483648', '-2147483647', '-2147483648', '99999999999', '1.7976931348623157e308', '１２', '12\u00a0', '12\u0000', '12;', "1'000", '(5)', '$5', '5%', '1e', '1e+', '4.9e-324', '123.456789012345678', '0.1'];
export const ODD_SAMPLES = ['', '0', '0:0', '0:0:0', '0:0:0:0', '0:0:0:0:', '1:2:3:40:', '3:1:12:70:clap.wav', '2:0:0:0:a b.wav', '2:3:1:-5:', '9:9:9:900:', '-1:0:0:0:', ':', ':0', '0:', '0::0:0:', '0:0:x:0:', '0:0:0:x:', '0:0:0:0:x:y:z', '0:0:0:0:x,y', 'a:b', '1.0:0:0:0:', ' 1: 2: 3: 4: f.wav', '0:0:0:0:파일.wav', '0:0:0:0:dir/x.ogg', '0:0:0:0:..\\x.ogg', '1:1:2147483648:0:', '+1:+2:+3:+4:', '0:0:0:0: ', '1|2:0'];

export function genFile(seed: number, level: 'plain' | 'mild' | 'odd'): Uint8Array {
  const solo = process.env.SOLO === "1";
  const r = random(seed);
  const p = level === 'plain' ? 0 : level === 'mild' ? 0.02 : 0.12;
  const odd = (x = 1) => r.chance(p * x);
  const eol = r.pick(['\r\n', '\r\n', '\n', ...(level === 'odd' ? ['\r'] : [])]);
  const version = level === 'plain' ? r.pick([14, 14, 14, 128, 12, 9, 7]) : r.pick([14, 14, 128, 128, 13, 11, 10, 8, 6, 5, 5, 4, 3]);
  const num = (n: number | string, w = 1) => (odd(w) ? (r.chance(0.5) ? r.pick(ODD_NUM) : ` ${n}${r.pick(['', ' '])}`) : String(n));
  const dec = (n: number) => (level !== 'plain' && r.chance(0.15) ? String(n + r.pick([0.5, 0.25, 0.333333333333, 0.1, 0.999999])) : String(n));
  const decTimes = level === 'odd' && r.chance(0.12);

  const timing: string[] = [];
  let t = r.int(3000) - (r.chance(0.2) ? 1500 : 0);
  const reds = 1 + r.int(4), total = 5000 + r.int(60000);
  for (let i = 0; i < reds; i++) {
    const bl = r.pick([400.5, 333.333333333333, 60000 / (90 + r.int(200)), 500, 300, ...(level === 'odd' ? [0, 1, 5.9, 60001, -100, 1e-7, 100000] : [])]);
    timing.push([num(dec(t)), num(bl, 0.5), num(r.pick([4, 4, 3, 7, ...(level === 'odd' ? [0, '04', -1, 1000] : [])]), 0.5), num(r.int(4), 0.5), num(r.int(3), 0.5), num(r.pick([100, 60, 5, 0]), 0.5), num(1, 0.3), num(r.pick([0, 1, 8, 9]), 0.5)].slice(0, odd(2) ? r.int(8) + 1 : 8).join(','));
    if (r.chance(0.2)) timing.push(`${t},${r.pick([-100, -50, 250])},4,2,0,60,${r.pick([0, 1])},0`);
    t += r.int(Math.ceil((total * 2) / reds));
  }
  const greens = r.int(r.pick([2, 10, 60]));
  const g0 = r.int(3000);
  const greenLines: [number, string][] = [];
  for (let i = 0; i < greens; i++) {
    const at = r.chance(0.15) && timing.length ? Number(timing[r.int(timing.length)]!.split(',')[0]) || 0 : g0 + r.int(total);
    const bl = r.pick([-100, -50, -133.333333333333, -200, -25, -10, -1000, -(1 + r.int(1000)) / 7, ...(level === 'odd' ? ['NaN', 0, 100, -1e6, -0.5, -10000, -10001] : [])]);
    greenLines.push([at, [num(dec(at)), num(bl, 0.5), num(4, 0.3), num(r.int(4), 0.3), num(r.int(3), 0.3), num(r.pick([100, 60, 5]), 0.3), num(0, 0.3), num(r.pick([0, 1]), 0.3)].slice(0, odd() ? r.int(8) + 1 : 8).join(',')]);
  }
  greenLines.sort((x, y) => x[0] - y[0]);
  let points = [...timing.map(s => [Number(s.split(',')[0]) || 0, s] as [number, string]), ...greenLines];
  if (!(level === 'odd' && r.chance(0.3))) points.sort((x, y) => x[0] - y[0]);

  const objs: [number, string][] = [];
  const count = r.pick([0, 1, 5, 40, 40, 120, 300]);
  const x7 = (c: number) => { const mid = Math.floor(((c + 0.5) * 512) / 7); const k = level === 'plain' ? 0 : r.int(8);
    if (k === 1) return Math.floor((c * 512) / 7); if (k === 2) return Math.ceil((c * 512) / 7); if (k === 3) return ((c * 512) / 7).toFixed(r.int(7)); if (k === 4) return String((c * 512) / 7); if (k === 5) return r.pick([0, 512, 511, 513, -1, 600, -100000, 131072, 131073]); return mid; };
  let at = r.int(2000) - (r.chance(0.1) ? 1500 : 0);
  for (let i = 0; i < count; i++) {
    at += r.pick([0, 0, 0, 60, 75, 83, 100, 150, 400]);
    const col = r.int(7), tt = decTimes ? dec(at) : String(at);
    const y = r.pick(['192', '192', '0', '384', '100', ...(level === 'odd' ? ['-5', '999', '1.5'] : [])]);
    const hs = r.pick([0, 0, 0, 2, 4, 8, 10, 14, 1, ...(level === 'odd' ? [16, 255, -1] : [])]);
    const smp = odd(2) ? r.pick(ODD_SAMPLES) : r.pick(['0:0:0:0:', '0:0:0:0:', '0:0:0:0:', '2:3:1:70:', '1:0:0:0:', '0:2:4:35:', `0:0:0:${r.int(100)}:sound ${r.int(5)}.wav`]);
    let line: string;
    const k = r.int(100);
    if (k < 20) { // hold
      const end = level !== 'plain' && r.chance(0.15) ? at - r.int(200) : level !== 'plain' && r.chance(0.05) ? at : at + 1 + r.int(2000);
      const type = r.pick([128, 128, 132, ...(level === 'odd' ? (solo ? [144, 192] : [144, 129, 130, 136, 192]) : [])]);
      line = [num(x7(col), 0.5), num(y, 0.3), num(tt, 0.5), num(type, solo ? 0 : 0.3), num(hs, 0.3), odd() ? r.pick(['', ':', num(end), `${end}:`, `:${smp}`, `${end}:${smp}`, `${end}.5:${smp}`, `${r.pick(ODD_NUM)}:${smp}`]) : `${end}${smp ? ':' + smp : ''}`].slice(0, odd() ? r.int(6) + 1 : 6).join(',');
    } else if (k < 23 && level !== 'plain') line = `${x7(col)},${y},${tt},${r.pick([2, 6])},${hs},${r.pick(['L|100:100', 'B|100:100|200:200', 'P|100:100|200:50', 'L|', 'Q', ''])},${r.pick(['1', '2', '9001', 'x'])},${r.pick(['100', '0', '-5', '1e3', '99999999'])}${r.pick(['', ',0|0,0:0|0:0,0:0:0:0:', ',2|4|8,1:2|2:1'])}`;
    else if (k < 25 && level !== 'plain') line = `${r.pick([256, x7(col)])},192,${tt},${r.pick([8, 12])},${hs},${r.pick([at + r.int(1500), at - 5, 'x', ''])}${r.pick(['', ',0:0:0:0:', ',2:1:0:0:'])}`;
    else {
      const type = r.pick([1, 1, 1, 5, 21, ...(level === 'odd' ? (solo ? [17, 0, 4, 64, 65, 1025] : [17, 0, 4, 64, 3, 9, 65, 1025]) : [])]);
      line = [num(x7(col), 0.5), num(y, 0.3), num(tt, 0.5), num(type, solo ? 0 : 0.3), num(hs, 0.3), ...(r.chance(0.1) ? [] : [smp])].slice(0, odd(0.5) ? r.int(6) + 1 : 6).join(',');
    }
    if (odd(0.3)) line = r.pick([` ${line}`, `\t${line}`, `_${line}`, `${line} `, `${line}\t`, `${line} // note`, `${line}//x`, `//${line}`, ` // ${line}`, `/${line}`, `${line},`, `${line},1,2`, '', '   ', 'garbage', '[', ']', '[]', line.replaceAll(',', ', '), line.replaceAll(',', ' ,'), line.replace(',', ';')]);
    objs.push([at, line]);
    if (odd(0.2)) objs.push([at, line]);
  }
  if (level !== 'plain' && r.chance(0.3)) for (let i = 0; i < objs.length / 10; i++) { const j = r.int(objs.length), m = r.int(objs.length); [objs[j], objs[m]] = [objs[m]!, objs[j]!]; }

  const cs = level === 'odd' && r.chance(0.12) ? r.pick(['7.0', '6.5', '7.5', '6.51', '7.49', '7,0', ' 7 ', '+7', '7e0', '6', '8', 'x', '', '0', '-7', '70', '7.', '18', '11']) : '7';
  const sec = (name: string, body: string[]) => [`[${name}]`, ...body, ''];
  const kv = (k: string, v: string) => (odd(0.6) ? r.pick([`${k}:${v}`, `${k} : ${v}`, ` ${k}: ${v}`, `${k}:  ${v}  `, `${k.toLowerCase()}: ${v}`, `${k}`, `${k}: ${v} // c`, `${k}:${v}:extra`, `${k}: ${v}\n${k}: ${v}`.replace('\n', eol)]) : `${k}: ${v}`);
  const general = sec('General', [kv('AudioFilename', r.pick(['audio.mp3', 'a b.ogg', 'dir\\song.mp3', '노래.mp3'])), kv('AudioLeadIn', String(r.int(2000))), kv('PreviewTime', String(r.int(50000) - 1)), kv('Countdown', '0'), kv('SampleSet', r.pick(['Normal', 'Soft', 'Drum', 'None', ...(odd() ? ['x', '2'] : [])])), kv('SampleVolume', '80').slice(0, r.chance(0.3) ? 99 : 0), kv('StackLeniency', '0.7'), odd(0.3) ? kv('Mode', '3') : 'Mode: 3', kv('SpecialStyle', '0')]);
  const editor = sec('Editor', [kv('Bookmarks', '100,200,x,300'), kv('DistanceSpacing', '1.2'), kv('BeatDivisor', '4'), kv('GridSize', '8'), kv('TimelineZoom', '2.5')]);
  const meta = sec('Metadata', [kv('Title', r.pick(['Made Up', 'A // B', 'x: y', '[z]'])), kv('TitleUnicode', '지어낸'), kv('Artist', 'No|One'), kv('ArtistUnicode', '아무'), kv('Creator', 'someone'), kv('Version', r.pick(['7K', '7K // hard', '[7K] A', ' spaced '])), kv('Source', ''), kv('Tags', 'a b c'), kv('BeatmapID', String(r.int(1e6))), kv('BeatmapSetID', String(r.int(1e6)))]);
  const diff = sec('Difficulty', [kv('HPDrainRate', '8'), odd(0.3) ? kv('CircleSize', cs) : `CircleSize:${cs}`, kv('OverallDifficulty', '8.5'), kv('ApproachRate', '5'), kv('SliderMultiplier', '1.4'), kv('SliderTickRate', '1')]);
  const events = sec('Events', ['//Background and Video events', r.pick(['0,0,"bg.jpg",0,0', '0,0,bg.png', '0,0,"a,b.jpg",0,0', 'Background,0,"d\\bg.jpg"', '1,0,"old.jpg"', 'Video,100,"v.mp4"', 'Video,1,"v.avi",0,0', '0,0', '0,0,""']), '2,5000,6000', 'Sprite,Foreground,Centre,"sb\\a.png",320,240', ' F,0,100,200,0,1', '_M,0,1,2,3,4,5,6', 'Sample,100,0,"x.wav",70']);
  const tp = sec('TimingPoints', points.map(x => x[1]));
  const ho = sec('HitObjects', objs.map(x => x[1]));
  let all = [general, editor, meta, diff, events, tp, ...(r.chance(0.3) ? [sec('Colours', ['Combo1 : 255,0,0', 'SliderBorder: 1,2,3'])] : []), ho];
  if (odd(0.8)) all.splice(1 + r.int(all.length - 1), 0, sec(r.pick(['MadeUp', 'hitobjects', 'Hit Objects', 'Mania', 'Fonts', ' ']), r.pick([['Anything: 1', '1,2,3'], ['36,192,500,1,0,0:0:0:0:'], ['Title: x'], ['Mode: 0'], ['AudioFilename: other.mp3', 'PreviewTime: 77']])));
  if (odd(0.6)) { const i = 1 + r.int(all.length - 1), j = 1 + r.int(all.length - 1); [all[i], all[j]] = [all[j]!, all[i]!]; }
  if (odd(0.3) && objs.length > 2) all.push(sec('HitObjects', [`${x7(3)},192,${at + 50},1,0,0:0:0:0:`]));
  if (odd(0.2)) all = all.filter(s => s[0] !== '[HitObjects]');
  let head = odd(0.4) ? r.pick([`osu file format v${version} `, ` osu file format v${version}`, `${eol}osu file format v${version}`, `${eol}  ${eol}osu file format v${version}`, 'osu file format', 'garbage', '', `osu file format v${version}${eol}osu file format v3`, `// c${eol}osu file format v${version}`, 'osu file format v14.0', 'osu file format v 14']) : `osu file format v${version}`;
  let text = [head, '', ...all.flat()].join(eol);
  while (r.chance(0.5) && text.endsWith(eol)) text = text.slice(0, -eol.length);
  if (r.chance(0.1)) text = '\ufeff' + text;
  if (level === 'odd' && r.chance(0.1)) text = text.replaceAll(eol, () => r.pick(['\r\n', '\n', '\r', '\r\r\n']));
  return enc(text);
}
