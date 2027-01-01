/** One screen of facts about this visit, to be copied. No titles, names or file names in it. */
import { TEXT } from '../data/text.ko';
import { $ } from '../view/dom';
import { reword } from '../view/look';
import { envLine, type FrameStats, log } from './log';
import { rateText } from './notes';
import { prefs } from './prefs';
import type { Song } from './song';
import type { Work } from './work';

const START = new Date().toISOString().slice(0, 16);
const frames = (s: FrameStats): string => {
  const f = s.summary();
  return f.frames ? `${f.frames} · draw ${f.costMid}/${f.cost95}/${f.costMax} ms · gap ${f.gapMid}/${f.gap95} ms · late ${f.late} % · worker ${f.ticks} page ${f.frames - f.ticks}` : '-';
};

export function reportText(song: Song | null, work: Work, storage: string): string {
  work.collect();
  const t = work.totals;
  const out = [`maniaedit · ${START}`, envLine()];
  if (song) {
    out.push(`file ${(song.bytes.length / 1048576).toFixed(1)} MB · open ${log.openMs} ms · ${song.set.zip.entries.length} entries`);
    song.set.difficulties.slice(0, 12).forEach((d, i) => {
      const { doc } = d;
      if (!doc) {
        out.push(` ${i + 1}: ${d.error}`);
        return;
      }
      const c = doc.chart;
      const crs = doc.source.includes(13) ? 'crlf' : 'lf';
      out.push(
        ` ${i + 1}: v${c.version} ${doc.bodyStart ? 'bom ' : ''}${crs} m${c.mode} ${c.keys}K · notes ${c.notes.length} · red ${c.points.filter(p => p.uninherited).length} green ${c.points.filter(p => !p.uninherited).length}` +
          `${doc.issues.length ? ` · issues ${doc.issues.length}` : ''}${doc.readOnly.length ? ` · ${doc.readOnly.join(' ')}` : ''}`,
      );
    });
    if (song.set.difficulties.length > 12) out.push(` +${song.set.difficulties.length - 12}`);
    const all = song.summary();
    const own = all.reduce((n, c) => n + c.changes.length, 0);
    out.push(`settings ${own} · song ${song.info.changes().length} · new ${all.filter(c => c.made).length}`);
  } else out.push(`file - ${log.openError}`);
  const d = log.decode;
  out.push(d ? `decode ${d.ok ? 'ok' : 'FAILED'} ${d.type} ${(d.bytes / 1048576).toFixed(1)} MB · ${d.ms} ms · ${d.seconds} s · ${d.rate} Hz` : 'decode -');
  out.push(`picture ${log.picture}`);
  const a = log.audio;
  out.push(a ? `audio ${a.state} · start ${a.startMs} ms · peak ${a.peak.toFixed(3)} · latency ${a.output} later ${a.later ?? '-'} buffer ${a.base} ms` : 'audio -');
  if (a) out.push(`output ${a.awakeMs ? `awake for ${(a.awakeMs / 1000).toFixed(1)} s` : 'ASLEEP'} at PLAY · settled in ${a.coldMs} ms`);
  out.push(`rate ${rateText(work.rate)} · changes ${log.rate.changes} · longest ${Math.round(log.rate.ms)} ms`);
  out.push(`wait ${prefs.wait} ms · volume ${prefs.master} ${prefs.music} ${prefs.effect} · SV ${prefs.sv ? prefs.speed : 'off'}`);
  out.push(`edit frames ${frames(log.edit)}`, `play frames ${frames(log.play)} · uneven ${log.play.summary().off95} ms`);
  const ms = (v: number): string => (v ? v.toFixed(1) : '-');
  out.push(`screen page ${ms(log.screen.page)} worker ${ms(log.screen.worker)} ms · plays ${log.plays} · seeks ${log.seeks}`);
  out.push(`edits +${t.added} (LN ${t.long}) -${t.deleted} · undo ${t.undos} redo ${t.redos} · touches ${t.touches}`);
  out.push(`scroll ${t.scrolls} · pinch ${t.pinches} · smear ${t.smears} · kept ${t.keptTaps} · refused ${t.refused}`);
  out.push(`storage ${storage} · writes ${log.save.ok} ok ${log.save.failed} failed · max ${log.save.ms} ms (build ${log.save.buildMs}) · stays ${log.persisted}`);
  out.push(`downloads ${log.downloads} · export ${log.export}`);
  out.push(...(log.errors.length ? ['errors', ...log.errors.map(e => ` ${e}`)] : ['errors 0']));
  return out.join('\n');
}

/** Tries both ways to copy, claims nothing, and leaves the text selected so it can be copied by hand. */
export function copyReport(): void {
  const box = $<HTMLTextAreaElement>('reportText');
  const button = $('reportCopy');
  const text = box.value;
  try {
    // A frame that forbids it would only write an error to the console.
    const policy = (document as { featurePolicy?: { allowsFeature(name: string): boolean } }).featurePolicy;
    if (!policy || policy.allowsFeature('clipboard-write')) navigator.clipboard?.writeText(text).catch(() => {});
  } catch { /* refused */ }
  try {
    box.focus({ preventScroll: true });
    box.setSelectionRange(0, text.length);
    document.execCommand('copy');
  } catch { /* the text stays selected */ }
  reword(button, TEXT.copyTried);
  setTimeout(() => reword(button, TEXT.copy), 2500);
}
