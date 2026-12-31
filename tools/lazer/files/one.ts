import { readFileSync } from 'node:fs';
import { openOsz } from '../../../app/src/core/zip';
import { parseOsu } from '../../../app/src/core/osu';
import { renderNotes } from '../../../app/src/core/osu/render';
for (const f of process.argv.slice(2)) { const s = openOsz(new Uint8Array(readFileSync(f))); console.log(f.split('/').pop(), s.difficulties.map(d => [d.entry.name, d.error ?? d.doc?.readOnly.join()])); }
