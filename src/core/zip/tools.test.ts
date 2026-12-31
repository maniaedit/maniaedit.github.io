/** Checks against other programs: python's zipfile, zip and unzip. Skipped where they are missing. */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ChartEditor } from '../testing/editor';
import { sampleOsu, text } from '../testing/fixtures';
import { exportOsz, openOsz } from './osz';
import { readEntry } from './read';
import { writeZip } from './write';

const has = (command: string, ...args: string[]): boolean => spawnSync(command, args).status === 0;
const python = has('python3', '--version');
const unzip = has('unzip', '-v');
const zip = has('zip', '-v');
const dir = mkdtempSync(join(tmpdir(), 'chart-zip-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Writes a set the way the first argument says; the rest of the lines are the chart. */
const MAKE = `
import sys, zipfile
target, streamed = sys.argv[1], sys.argv[2] == 'streamed'
class Pipe:
    def __init__(self, f): self.f = f
    def write(self, b): return self.f.write(b)
    def flush(self): self.f.flush()
chart = sys.stdin.buffer.read()
with open(target, 'wb') as f:
    with zipfile.ZipFile(Pipe(f) if streamed else f, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('a.osu', chart)
        z.writestr('b.osu', chart)
        z.writestr('곡.mp3', bytes(range(256)) * 40)
        z.writestr(zipfile.ZipInfo('stored.bin'), b'stored')
`;
const LIST = `
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    print(json.dumps([z.testzip(), [[i.filename, i.CRC, i.file_size, i.compress_size, i.flag_bits] for i in z.infolist()]]))
`;

const list = (path: string): [string | null, [string, number, number, number, number][]] =>
  JSON.parse(execFileSync('python3', ['-I', '-c', LIST, path], { encoding: 'utf8' }));
const unzips = (path: string): void => {
  if (unzip) expect(execFileSync('unzip', ['-t', path], { encoding: 'utf8' })).toContain('No errors detected');
};

describe.runIf(python)('python zipfile', () => {
  it.each(['plain', 'streamed'])('reads what it writes (%s) and it reads what we write', (kind) => {
    const path = join(dir, `${kind}.osz`);
    execFileSync('python3', ['-I', '-c', MAKE, path, kind], { input: sampleOsu({ audio: '곡.mp3' }) });
    const set = openOsz(new Uint8Array(readFileSync(path)));
    if (kind === 'streamed') expect(set.zip.entries.every((e) => e.flags & 8)).toBe(true);
    expect(set.difficulties[0]!.audio?.name).toBe('곡.mp3');

    const editor = new ChartEditor(set.difficulties[0]!.doc!);
    editor.apply({ remove: [1], add: [{ col: 6, time: 777, end: 999 }] });
    const out = join(dir, `${kind}-out.osz`);
    writeFileSync(out, exportOsz(set, new Map([[0, editor.bytes()]])));
    const before = list(path)[1];
    const [bad, after] = list(out);
    expect(bad).toBeNull();
    expect(after.map((f) => f[0])).toEqual(['a.osu', 'b.osu', '곡.mp3', 'stored.bin']);
    expect(after.slice(1).map((f) => f.slice(0, 4))).toEqual(before.slice(1).map((f) => f.slice(0, 4)));
    unzips(out);
  });
});

describe.runIf(zip && python)('zip', () => {
  it('reads a streamed archive', () => {
    writeFileSync(join(dir, 'c.osu'), sampleOsu());
    const bytes = new Uint8Array(execFileSync('zip', ['-q', '-', 'c.osu'], { cwd: dir }));
    const set = openOsz(bytes);
    expect(text(readEntry(set.zip.entries[0]!))).toBe(sampleOsu());
    const out = join(dir, 'c-out.zip');
    writeFileSync(out, writeZip(set.zip, new Map(), [{ name: 'more.txt', data: new Uint8Array(0) }]));
    expect(list(out)[0]).toBeNull();
    unzips(out);
  });
});
