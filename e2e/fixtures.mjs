// Made-up files for the browser tests. Built from the core itself through vite; sounds are computed (ffmpeg only packs them).
import { createServer } from 'vite';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomFillSync } from 'node:crypto';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
/** of this process alone, so that the scripts can run at the same time */
export const TMP = path.join(ROOT, 'e2e', '.tmp', String(process.pid));
mkdirSync(TMP, { recursive: true });
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }));

let server;
export async function core() {
  server ??= await createServer({ root: ROOT, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
  const load = p => server.ssrLoadModule(p);
  const [osu, zip, time, fixtures, demo, look] = await Promise.all(
    ['/src/core/osu/index.ts', '/src/core/zip/index.ts', '/src/core/time/index.ts', '/src/core/testing/fixtures.ts', '/src/app/demo.ts', '/src/view/look.ts'].map(load),
  );
  return { osu, zip, time, fixtures, demo, look };
}
export const closeCore = () => server?.close();

/** Mono 16-bit WAV: one short click at each of the given ms. */
export function clickWav(times, seconds, rate = 44100) {
  const n = Math.round(seconds * rate), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (const ms of times) for (let i = 0; i < 400; i++) {
    const at = Math.round(ms / 1000 * rate) + i;
    if (at < n) b.writeInt16LE(Math.round(Math.sin(i / rate * 2 * Math.PI * 1200) * 24000 * Math.exp(-i / 90)), 44 + at * 2);
  }
  return b;
}
export function packed(wav, ext) {
  const from = path.join(TMP, `s${process.pid}.wav`), to = path.join(TMP, `s${process.pid}.${ext}`);
  writeFileSync(from, wav);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', from, ...(ext === 'mp3' ? ['-c:a', 'libmp3lame', '-b:a', '192k'] : ['-c:a', 'libvorbis', '-q:a', '5']), to]);
  return readFileSync(to);
}

const u8 = b => new Uint8Array(b);
export const TIMING = ['1000,400,4,2,0,60,1,0', '9000,-50,4,2,0,60,0,0', '12200,-100,4,2,0,60,0,0'];
/** 1/4 rows from 1000 ms on (100 ms apart), plus one note 7 ms off the grid and one 1/3 note. */
export const OBJECTS = [
  '36,192,1000,1,0,0:0:0:0:', '475,192,1000,5,8,2:3:1:70:clap.wav',
  '109,192,1200,1,0,0:0:0:0:', '256,192,1400,128,2,1800:0:1:0:0:',
  '182,192,2007,1,0,0:0:0:0:', '329,192,2133,1,0,0:0:0:0:',
  ...Array.from({ length: 60 }, (_, i) => `${[36, 109, 182, 256, 329, 402, 475][(i * 3) % 7]},192,${4000 + i * 200},1,0,0:0:0:0:`),
];
/** The set most tests use: an editable 7K, a 4K, a 7K with a fractional time, another mode; a hitsound and a picture that must survive. */
export async function sampleOsz(file = 'made-up set.osz', change = {}) {
  const { zip, fixtures: f } = await core();
  const one = o => f.utf8(f.sampleOsu({ timing: TIMING, objects: OBJECTS, audio: 'song.mp3', ...o }));
  const sound = change.sound ?? packed(clickWav([1000, 1400, 1800, 2200, 5000], 20), 'mp3');
  const files = [
    { name: 'a hard.osu', data: one({ difficulty: 'Hard' }) },
    { name: 'b easy.osu', data: one({ difficulty: 'Easy', objects: OBJECTS.slice(0, 20) }) },
    { name: 'c 4k.osu', data: one({ difficulty: '4K Normal', keys: 4 }) },
    { name: 'd lazer.osu', data: one({ difficulty: 'Fraction', version: 128, objects: ['36,192,1000.5,1,0,0:0:0:0:', '109,192,1400,1,0,0:0:0:0:'] }) },
    { name: 'e other.osu', data: one({ difficulty: 'Other mode', mode: 0, objects: ['100,100,1000,1,0'] }) },
    { name: 'song.mp3', data: u8(sound) },
    { name: 'bg.jpg', data: u8(randomFillSync(Buffer.alloc(30000))) },
    { name: 'clap.wav', data: u8(clickWav([0], 0.05)) },
    ...(change.more ?? []),
  ];
  const bytes = zip.writeZip(null, new Map(), files);
  const to = path.join(TMP, file);
  writeFileSync(to, bytes);
  return { path: to, bytes };
}
/** Long and Japanese names, one name twice, sliders, UTF-16, a view-only chart, song info that is not the same everywhere. */
export async function longOsz(file = 'made-up long.osz') {
  const { zip, fixtures: f } = await core();
  const one = (o, change = t => t) => f.utf8(change(f.sampleOsu({ timing: TIMING, objects: OBJECTS, audio: 'song.mp3', ...o }))
    .replace('TitleUnicode:지어낸 곡', 'TitleUnicode:どこにもない長い曲の名前 ~作り物のための第二楽章~ (Extended Mix)').replace('Tags:one two', 'Tags:made up words that nobody ever searches for 作り物 지어낸 곡'));
  const wide = one({ difficulty: 'UTF-16' });
  const files = [
    { name: '1.osu', data: one({ difficulty: "somebody else's Another Very Long Difficulty Name [Extra Stage] ~ Finale" }) },
    { name: '2.osu', data: one({ difficulty: '七鍵の果てしなく長い難易度の名前・終わりのない譜面' }, t => t.replace('PreviewTime: 1234', 'PreviewTime: -1')) },
    { name: '3.osu', data: one({ difficulty: 'Hard', objects: OBJECTS.slice(0, 20) }) },
    { name: '4.osu', data: one({ difficulty: 'hard', objects: OBJECTS.slice(0, 30) }) },
    { name: '5.osu', data: one({ difficulty: 'Lazer', version: 128, objects: ['36,192,1000.5,1,0,0:0:0:0:', '109,192,1400,1,0,0:0:0:0:'] }) },
    { name: '6.osu', data: one({ difficulty: 'Sliders', objects: [...OBJECTS, '100,192,17000,2,0,L|200:192,1,100'] }) },
    { name: '7.osu', data: one({ difficulty: 'Other mode', mode: 0, objects: ['100,100,1000,1,0'] }) },
    { name: '8.osu', data: Uint8Array.from([255, 254, ...Buffer.from(new TextDecoder().decode(wide), 'utf16le')]) },
    { name: 'song.mp3', data: u8(packed(clickWav([1000, 1400], 20), 'mp3')) },
  ];
  const bytes = zip.writeZip(null, new Map(), files);
  const to = path.join(TMP, file);
  writeFileSync(to, bytes);
  return { path: to, bytes };
}
/** 6,000 notes, five minutes of sound, and a 40 MB film nobody plays. */
export async function bigOsz() {
  const to = path.join(TMP, 'big.osz');
  if (existsSync(to)) return { path: to };
  const objects = Array.from({ length: 6000 }, (_, i) => `${[36, 256, 109, 402, 182, 475, 329][i % 7]},192,${1000 + Math.floor(i / 2) * 100},1,0,0:0:0:0:`);
  const sv = Array.from({ length: 600 }, (_, i) => `${1400 + i * 480},${-60 - (i % 9) * 15},4,2,0,60,0,0`);
  const { fixtures: f, zip } = await core();
  const osu = (difficulty) => f.utf8(f.sampleOsu({ timing: [TIMING[0], ...sv], objects, audio: 'song.mp3', difficulty }));
  const beats = Array.from({ length: 740 }, (_, i) => 1000 + i * 400);
  const bytes = zip.writeZip(null, new Map(), [
    { name: '1.osu', data: osu('Big') }, { name: '2.osu', data: osu('Big 2') },
    { name: 'song.mp3', data: u8(packed(clickWav(beats, 305), 'mp3')) },
    { name: 'film.mp4', data: u8(randomFillSync(Buffer.alloc(42 * 1048576))) },
  ]);
  writeFileSync(to, bytes);
  return { path: to };
}
