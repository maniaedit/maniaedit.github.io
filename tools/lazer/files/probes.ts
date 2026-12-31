import { ODD_SAMPLES } from './gen';
const enc = (s: string) => new TextEncoder().encode(s);
const NUMS = ['', ' ', 'abc', '1e3', '1.5e3', '1E+3', '0x10', '+12', '-12', '1 2', ' 12', '12 ', '\t12', '12.', '.5', '.', '-0', '0012', 'NaN', 'nan', '-NaN', '+NaN', 'Infinity', '-Infinity', '∞', '-∞', '1e400', '2147483647', '2147483647.5', '2147483648', '-2147483647', '-2147483648', '１２', '12\u00a0', '\u300012', '12\u0085', '12\ufeff', '12\u0000', '\u000b12', '1e', '4.9e-324', '123.456789012345678', '131072', '131072.001', '131072.01', '131073', '-131072', '−5'];
export function probes(): [string, Uint8Array][] {
  const out: [string, Uint8Array][] = [];
  const T = ['0,500,4,2,1,60,1,0', '1000,-50,4,3,2,40,0,1'];
  const H = ['36,192,500,1,0,0:0:0:0:', '109,192,900,128,2,1300:0:1:0:0:', '182,192,1500,5,8,2:3:1:70:c.wav'];
  const file = (o: { head?: string; gen?: string[]; diff?: string[]; meta?: string[]; ev?: string[]; t?: string[]; h?: string[]; pre?: string[]; order?: string } = {}) => {
    const s: Record<string, string[]> = { G: ['[General]', ...(o.gen ?? ['AudioFilename: a.mp3', 'PreviewTime: 5', 'Mode: 3'])], M: ['[Metadata]', ...(o.meta ?? ['Title:T', 'Artist:A', 'Creator:C', 'Version:V', 'BeatmapID:1', 'BeatmapSetID:2'])], D: ['[Difficulty]', ...(o.diff ?? ['HPDrainRate:8', 'CircleSize:7', 'OverallDifficulty:8'])], E: ['[Events]', ...(o.ev ?? ['0,0,"bg.jpg",0,0'])], T: ['[TimingPoints]', ...(o.t ?? T)], X: o.pre ?? [], H: ['[HitObjects]', ...(o.h ?? H)] };
    return enc([o.head ?? 'osu file format v14', ...[...(o.order ?? 'GMDETXH')].flatMap(k => s[k]!)].join('\r\n') + '\r\n');
  };
  const add = (n: string, o: Parameters<typeof file>[0]) => out.push([n, file(o)]);
  for (const n of NUMS) {
    add(`note x=${n}`, { h: [...H, `${n},192,2000,1,0,0:0:0:0:`] });
    add(`note time=${n}`, { h: [...H, `256,192,${n},1,0,0:0:0:0:`] });
    add(`note y=${n}`, { h: [...H, `256,${n},2000,1,0,0:0:0:0:`] });
    add(`note type=${n}`, { h: [...H, `256,192,2000,${n},0,0:0:0:0:`] });
    add(`note sound=${n}`, { h: [...H, `256,192,2000,1,${n},0:0:0:0:`] });
    add(`hold end=${n}`, { h: [...H, `256,192,5,128,0,${n}:0:0:0:0:`] });
    add(`hold end only=${n}`, { h: [...H, `256,192,5,128,0,${n}`] });
    add(`timing time=${n}`, { t: [...T, `${n},300,4,2,1,60,1,0`] });
    add(`red beat=${n}`, { t: [...T, `1200,${n},4,2,1,60,1,0`] });
    add(`green beat=${n}`, { t: [...T, `1200,${n},4,2,1,60,0,0`] });
    add(`green beat=-${n}`, { t: [...T, `1200,-${n},4,2,1,60,0,0`] });
    ['meter', 'set', 'index', 'volume', 'uninherited', 'effects'].forEach((k, i) => { const f = ['1200', '300', '4', '2', '1', '60', '1', '0']; f[i + 2] = n; add(`timing ${k}=${n}`, { t: [...T, f.join(',')] }); });
    add(`circlesize=${n}`, { diff: ['HPDrainRate:8', `CircleSize:${n}`] });
    add(`circlesize then ${n}`, { diff: ['CircleSize:7', `CircleSize:${n}`] });
    add(`mode then ${n}`, { gen: ['Mode: 3', `Mode: ${n}`] });
    add(`preview=${n}`, { gen: ['Mode: 3', `PreviewTime: ${n}`] });
    add(`setid=${n}`, { meta: ['BeatmapSetID:5', `BeatmapSetID:${n}`, `BeatmapID:${n}`] });
    add(`header v${n}`, { head: `osu file format v${n}` });
  }
  for (const s of ODD_SAMPLES) { add(`note sample=${s}`, { h: [...H, `256,192,2000,1,2,${s}`] }); add(`hold sample=${s}`, { h: [...H, `256,192,2000,128,2,2500:${s}`] }); add(`spinner sample=${s}`, { h: [...H, `256,192,2000,8,2,2500,${s}`] }); }
  for (let n = 1; n < 10; n++) add(`timing ${n} fields`, { t: [...T, '1200,300,3,1,2,30,0,8,9'.split(',').slice(0, n).join(',')] });
  for (let n = 1; n < 8; n++) { add(`note ${n} fields`, { h: [...H, '256,192,2000,1,2,0:0:0:0:,7'.split(',').slice(0, n).join(',')] }); add(`hold ${n} fields`, { h: [...H, '256,192,2000,128,2,2500:0:0:0:0:,7'.split(',').slice(0, n).join(',')] }); }
  for (const cs of ['6.5', '6.51', '7.49', '7.5', '6.499999', '6.5000001', '7.4999999', '7,0', '7,5', '0', '-7', '10', '11', '14', '18', '19', '100', '7:1']) add(`circlesize=${cs}`, { diff: [`CircleSize:${cs}`] });
  for (const v of [3, 4, 5, 14, 127, 128, 129, 200]) {
    for (let c = 0; c <= 7; c++) for (const f of [(e: number) => Math.floor(e), (e: number) => Math.ceil(e), (e: number) => e.toFixed(1), (e: number) => e.toFixed(3), (e: number) => e.toFixed(5), (e: number) => String(e), (e: number) => (e - 0.00001).toFixed(5), (e: number) => (e - 0.000001).toFixed(6), (e: number) => (e + 0.00001).toFixed(5)]) { const x = f((c * 512) / 7); add(`v${v} edge x=${x}`, { head: `osu file format v${v}`, h: [`${x},192,2000,1,0,0:0:0:0:`] }); }
    for (const e of [1900, 1999, 2000, 2001, 2010, 2024, 2025, 2100]) add(`v${v} hold 2000-${e}`, { head: `osu file format v${v}`, h: [`256,192,2000,128,0,${e}:0:0:0:0:`] });
    add(`v${v} hold no end`, { head: `osu file format v${v}`, h: ['256,192,2000,128,0'] });
    for (const x of ['-0.5', '-1', '512', '511.9', '512.5', '600']) add(`v${v} x=${x}`, { head: `osu file format v${v}`, h: [`${x},192,2000,1,0,0:0:0:0:`] });
  }
  for (let type = 0; type < 260; type += type < 20 ? 1 : 1) if (type < 20 || type > 126 && type < 150 || [32, 33, 48, 64, 65, 112, 113, 192, 193, 256 + 1].includes(type)) { add(`type ${type} hold body`, { h: [...H, `256,192,2000,${type},0,2500:0:0:0:0:`] }); add(`type ${type} slider body`, { h: [...H, `256,192,2000,${type},0,L|300:192,1,100`] }); add(`type ${type} spinner body`, { h: [...H, `256,192,2000,${type},0,2500,0:0:0:0:`] }); add(`type ${type} short body`, { h: [...H, `256,192,2000,${type},0`] }); }
  for (const t of [257, 512, 1024, 1025, -1, -127, 1152, 65537]) add(`type ${t}`, { h: [...H, `256,192,2000,${t},0,2500:0:0:0:0:`] });
  for (const l of ['36,192,500,1,0,0:0:0:0:', '256,192,2000,1,0,0:0:0:0:']) for (const [n, m] of Object.entries({ space: ` ${l}`, tab: `\t${l}`, nbsp: `\u00a0${l}`, bom: `\ufeff${l}`, zwsp: `\u200b${l}`, underscore: `_${l}`, spaces: l.replaceAll(',', ' , '), trailspace: `${l}  `, trail85: `${l}\u0085`, comment: `${l} // x`, comment0: `${l}//`, slash: `/${l}`, comment1: `//${l}`, spacecomment: `  //${l}`, midcomment: l.replace(',1,', ',1//,'), comma: `${l},`, semi: l.replaceAll(',', ';'), quote: `"${l}"`, formfeed: `\f${l}`, vt: l + '\u000b', ls: l + '\u2028', nul: l + '\u0000' })) add(`line ${n} ${l.slice(0, 3)}`, { h: [...H, m, '475,192,3000,1,0,0:0:0:0:'] });
  for (const l of T.concat('700,-200,4,2,1,60,0,0')) for (const [n, m] of Object.entries({ space: ` ${l}`, tab: `\t${l}`, underscore: `_${l}`, spaces: l.replaceAll(',', ' , '), spacesafter: l.replaceAll(',', ', '), spacesbefore: l.replaceAll(',', ' ,'), comment: `${l} // x`, comma: `${l},`, nbsp: `\u00a0${l}` })) add(`timing line ${n} ${l}`, { t: [m] });
  add('dup note', { h: [...H, '256,192,2000,1,0,0:0:0:0:', '256,192,2000,1,0,0:0:0:0:'] });
  add('dup note different sound', { h: [...H, '256,192,2000,1,2,0:0:0:0:', '256,192,2000,1,8,0:0:0:0:'] });
  add('dup note and hold', { h: [...H, '256,192,2000,1,0,0:0:0:0:', '256,192,2000,128,0,2500:0:0:0:0:'] });
  add('dup hold', { h: [...H, '256,192,2000,128,0,2500:0:0:0:0:', '256,192,2000,128,0,2500:0:0:0:0:'] });
  add('note inside hold', { h: [...H, '256,192,2000,128,0,2500:0:0:0:0:', '256,192,2200,1,0,0:0:0:0:'] });
  for (const [n, p] of Object.entries({ bezier: 'B|100:100|200:200,1,300', linear: 'L|300:192,1,100', repeats: 'L|300:192,3,100', zero: 'L|256:192,1,0', nolen: 'L|300:192,1', perfect: 'P|300:192|350:100,1,140', reps9001: 'L|300:192,9001,1', nopath: ',1,100', lpipe: 'L|,1,100', samples: 'L|300:192,2,100,2|4|8,1:2|2:1|3:3,0:0:0:0:', badrep: 'L|300:192,x,100', badlen: 'L|300:192,1,x' })) { add(`slider ${n}`, { h: [...H, `256,192,2000,2,0,${p}`] }); add(`slider ${n} at 1x sv before`, { h: [`256,192,200,2,0,${p}`, ...H] }); }
  for (const [n, p] of Object.entries({ long: '3000', short: '2099', ms100: '2100', same: '2000', before: '1500', none: '', bad: 'x', dec: '2600.5' })) add(`spinner ${n}`, { h: [...H, `256,192,2000,12,0,${p}`] });
  add('spinners many', { h: [...H, ...Array.from({ length: 12 }, (_, i) => `256,192,${2000 + i * 400},12,0,${2300 + i * 400}`)] });
  const S = (n: string, pre: string[]) => add(`section ${n}`, { pre });
  S('unknown with object', ['[MadeUp]', '256,192,2000,1,0,0:0:0:0:']); S('unknown with mode 0', ['[MadeUp]', 'Mode: 0']); S('unknown with title', ['[MadeUp]', 'Title: other']); S('unknown with audio', ['[MadeUp]', 'AudioFilename: other.mp3']);
  S('lowercase', ['[hitobjects]', '256,192,2000,1,0,0:0:0:0:']); S('spaced', ['[ HitObjects ]', '256,192,2000,1,0,0:0:0:0:']); S('trailing', ['[HitObjects]  ', '256,192,2000,1,0,0:0:0:0:']); S('leading', [' [HitObjects]', '256,192,2000,1,0,0:0:0:0:']); S('number 7', ['[7]', '256,192,2000,1,0,0:0:0:0:']); S('number 99', ['[99]', '256,192,2000,1,0,0:0:0:0:', 'Mode: 0']); S('comment', ['[HitObjects] // x', '256,192,2000,1,0,0:0:0:0:']); S('empty', ['[]', 'Mode: 0']); S('list', ['[General,HitObjects]', '256,192,2000,1,0,0:0:0:0:']); S('twice', ['[HitObjects]', '256,192,2000,1,0,0:0:0:0:', '[TimingPoints]', '3000,-25,4,1,0,100,0,0']);
  for (const o of ['HGMDET', 'TGMDEXH', 'TMDEHG', 'GMDEHT', 'DGMETH', 'MDETH', 'GMETH', 'GMDEH', 'GMDET']) add(`order ${o}`, { order: o });
  for (const [n, e] of Object.entries({ comma: '0,0,"a,b.jpg",0,0', noquote: '0,0,bg.jpg', word: 'Background,0,"bg.jpg"', spaceword: ' Background,0,"bg.jpg"', low: 'background,0,"bg.jpg"', videoimg: '1,0,"bg.jpg"', video: 'Video,0,"v.mp4"', video2: 'Video,0,"v.mkv"', video3: '1,0,"v.MPG"', sprite: 'Sprite,Foreground,Centre,"sb/a.png",320,240', sprite4: '4,3,1,"sb/a.png",320,240', dbl: '0,0,"d\\\\bg.jpg"', back: '0,0,"d\\bg.jpg"', empty: '0,0,""', short: '0,0', space: '0,0, "bg.jpg" ', comment: '0,0,"http://x.jpg"', anim: 'Animation,Fail,TopCentre,"a.png",320,240,2,250', lower: '0,0,"BG.JPG"', five: '5,0,0,"x.wav"', zero: '00,0,"bg.jpg"', plus: '+0,0,"bg.jpg"', m1: '-1,0,"bg.jpg"', unders: '_0,0,"bg.jpg"', nested: '0,0,""x"".jpg"', v3: 'Video,0,""' })) { add(`event ${n}`, { ev: [e] }); add(`event ${n} after bg`, { ev: ['0,0,"first.jpg",0,0', e] }); add(`event ${n} before bg`, { ev: [e, '0,0,"last.jpg",0,0'] }); }
  for (const g of ['AudioFilename: "a.mp3"', 'AudioFilename: a\\b.mp3', 'AudioFilename: a\\\\b.mp3', 'AudioFilename:', 'AudioFilename : x.mp3', ' AudioFilename: x.mp3', '_AudioFilename: x.mp3', 'audiofilename: x.mp3', 'AudioFilename: http://x.mp3', 'AudioFilename: x.mp3//y', 'AudioFilename: x:y.mp3', 'AudioFilename: /x.mp3', 'AudioFilename: x.mp3\u00a0', 'Mode:3', 'Mode : 3', ' Mode: 3', 'Mode: 3 // mania', 'Mode: 3.0', 'Mode: 03', 'Mode: +3', 'mode: 3', 'Mode', 'Mode: 4', 'Mode: 5', 'Mode: -1', 'Mode: 1', 'Mode: 2', 'Mode: 0', 'Mode: mania', '\tMode: 0', '_Mode: 0']) { add(`general ${g}`, { gen: ['AudioFilename: first.mp3', 'Mode: 3', g] }); add(`general only ${g}`, { gen: [g] }); }
  for (const g of ['Title: a // b', 'Title:a:b', ' Title: x', '_Title: x', 'Title:', 'Title', '//Title: x', 'Title: \u00a0x\u00a0', 'Title: x\u0085', 'Title:\ufeffx', 'title: x', 'Title: [x]', '[Title]', 'BeatmapSetID:-1', 'BeatmapID:0', 'BeatmapID: 7 // x', 'TitleUnicode:', 'Version:x\ty']) add(`meta ${g}`, { meta: ['Title:first', 'BeatmapID:3', g] });
  for (const h of ['osu file format v14 ', ' osu file format v14', '\tosu file format v128', '\r\n\r\nosu file format v4', 'osu file format', 'osu file format v', 'garbage', '', '// x\r\nosu file format v4', 'osu file format v14\r\nosu file format v4', 'osu file format v14v4', 'osu file format 14', 'OSU file format v4', 'osu file format v14 // x', '[General]\r\nosu file format v4', '\ufeffosu file format v4', '\ufeff\ufeffosu file format v4', '\u200bosu file format v4', '\u00adosu file format v4', 'osu  file format v4', '_osu file format v4', '{}', '{', 'osu file format v2147483647', 'osu file format v0', 'osu file format v-5']) add(`head ${h}`, { head: h });
  const red = '1000,300,4,2,1,60,1,0', green = '1000,-50,4,2,1,60,0,0';
  const P = (n: string, t: string[]) => add(`points ${n}`, { t: ['0,500,4,2,1,60,1,0', ...t] });
  P('red green', [red, green]); P('green red', [green, red]); P('green red green2', [green, red, '1000,-200,4,2,1,60,0,0']); P('two red', [red, '1000,400,3,2,1,60,1,0']); P('two red split', [red, '1500,-50,4,2,1,60,0,0', '1000,400,3,2,1,60,1,0']); P('two green split', [green, '1500,-10,4,2,1,60,0,0', '1000,-200,4,2,1,60,0,0']); P('green then split red', [green, '1500,-10,4,2,1,60,0,0', red]);
  P('unsorted redundant', ['2000,-50,4,2,1,60,0,0', '1000,-50,4,2,1,60,0,0', '1500,-100,4,2,1,60,0,0']); P('unsorted redundant 2', ['3000,-50,4,2,1,60,0,0', '1000,-100,4,2,1,60,0,0', '500,-50,4,2,1,60,0,0']); P('unsorted redundant 3', ['3000,-100,4,2,1,60,0,0', '1000,-50,4,2,1,60,0,0']);
  P('negative red', ['1000,-50,4,2,1,60,1,0']); P('nan green', [green, '1500,NaN,4,2,1,60,0,0']); P('nan red', [green, '1500,NaN,4,2,1,60,1,0']); P('same nearly', [red, '1000.0000001,-50,4,2,1,60,0,0']); P('kiai same sv', [green, '1500,-50,4,2,1,60,0,1']); P('green before red', ['-500,-50,4,2,1,60,0,0']);
  add('no points', { t: [] }); add('only green', { t: ['0,-50,4,2,1,60,0,0'] }); add('no objects', { h: [] });
  out.push(['utf16le', new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(new TextDecoder().decode(file()), 'utf16le')]))]);
  out.push(['utf16be', new Uint8Array(Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(new TextDecoder().decode(file()), 'utf16le').swap16()]))]);
  const f = Buffer.from(file({ h: [...H, '256,192,2000,1,0,0:0:0:0:X.wav'], meta: ['Title:aXb', 'BeatmapSetID:2'] })); for (let i = 0; i < f.length; i++) if (f[i] === 88) f[i] = 0x82;
  out.push(['invalid utf8 bytes', new Uint8Array(f)]);
  out.push(['nul byte line', enc(new TextDecoder().decode(file()).replace('[HitObjects]', '\u0000\r\n[HitObjects]'))]);
  out.push(['empty file', new Uint8Array(0)]); out.push(['only blank', enc('\r\n \r\n')]); out.push(['cr only', enc(new TextDecoder().decode(file()).replaceAll('\r\n', '\r'))]); out.push(['crcrlf', enc(new TextDecoder().decode(file()).replaceAll('\r\n', '\r\r\n'))]);
  return out;
}
