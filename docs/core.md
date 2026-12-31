# Core: files, zip, timing (for whoever changes src/core)

[files]
The project skeleton and the .osu and .osz core are done here. Typecheck and build pass, and so do the tests (`npm test`). The first version was written from memory of lazer. It has since been compared with osu!lazer 2026.1204.0 itself, run without a window; see the end of each part.

## Project
- `npm test`, `npm run typecheck`, `npm run build` (single file, `dist/index.html`). `npm run typecheck` also runs `tsconfig.core.json`, which checks `src/core` without DOM types.
- `app.html` holds the screens (`index.html` is the finished page for GitHub Pages), `src/main.ts` starts `src/app/app.ts`.
- `src/core/types.ts` is exactly as asked. `src/core/numbers.ts` is the one number table (mine: `OSU`, `ZIP`; the time agent added its own sections there).
- `src/core/testing/fixtures.ts` builds made-up charts and zips. No real maps.

## API: `src/core/osu`
- **`parseOsu(bytes) → OsuDoc`** gives:
  - `chart`: notes sorted by time, points in file order
  - `info`: title, artist, creator, difficulty, source, tags, IDs, audio, background, previewTime, `hp` and `od` as written
  - `fields`: `Section.Key` → the line that counts and its value; `sections`: the headers
  - `issues`: `{kind: slider | spinner | mixed-object | unreadable-object | unreadable-timing, line, text, time, col, end}`; sliders and spinners have the column, start and end lazer gives them
  - `readOnly`: empty means editable; otherwise `refused | not-mania | key-count (not 4 to 10) | fractional-time | old-version | encoding | rewrite`
  - `original`: the bytes as given
- **`writeOsu(doc, notes, {keys?, fields?}) → bytes`**
  - Untouched notes return the same `original` array.
  - Otherwise only affected lines change. The result is parsed again and compared before it is returned, and `OsuWriteError` is thrown on any difference.
  - `fields` changes the value in its own line; a value that reads the same is not written. A missing line goes to the end of its section, a missing section to the end of the file. Allowed in view-only charts and other modes (`canSetFields`), but not in files that are refused, UTF-16, or do not read back.
  - `keys` writes `CircleSize` and the x of every note for the new count. Notes without a lane there must be gone already.
  - A note keeps its `line`; new or copied notes have `line: null`.
  - On 8,000 notes, parsing takes about 20 ms and writing about 30 ms on this machine.
- **`setFields(bytes, [{section, key, value}])`** is the same for bytes.
- **`blankOsu(doc, keys) → bytes`** makes a v14 mania chart without notes from a chart of any mode.
- Also exported: `isUntouched`, `sameNote`, `byTime`, `columnOfX`, `xOfColumn`.

## API: `src/core/zip`
- **`openOsz(bytes) → OszSet`** works for .osz and .olz. Each difficulty has `{entry, doc, error, audio, background}`. One damaged .osu does not block the others.
- **`exportOsz(set, Map<entry.index, osuBytes>)`** returns the original bytes if nothing changed. Exception: names destroyed by lazer's "For compatibility" export (`renamed`) are always put right.
- `exportOsz` also takes files to add and names to change. Names that are not ASCII are marked as UTF-8.
- Also exported: `fileNameOf(info)` (osu!'s name for a .osu), `storyboardNameOf(doc)`, `findStoryboard(set)`, `nameKey(name)` (the same for two names that lazer takes for one), `findFile`, `readZip`, `readEntry`, `writeZip(archive | null, replace, add, rename)`.
- **`ZipError.code`** is one of `not-zip | corrupt | zip64 | encrypted | multi-disk | bad-path | too-big | bomb | method | bad-data`.

## For the screens agent
- **Undo:** use `ChartDoc` from `src/core/time/history.ts`, then `writeOsu(doc, chartDoc.notes.sorted)`. A 40-seed random test covers this pair. I left no second editor in the product; the simple one in `testing/` is for tests only.
- **Timing changes are not written.** `writeOsu` ignores `ChartDoc.setPoints`, so keep imported timing read-only.
- **The screen must prevent** two notes on the same column and time, and zero-length long notes. The core writes both as given.
- **Pasted notes** get the default hitsound, because `Note` has no hitsound field. Moving, mirroring or resizing a note keeps its own hitsounds.
- **Limits** are in the `ZIP` table: archive 512 MiB, one file 384 MiB, 1 GiB unpacked.

## What is tested
- **Unchanged files stay byte-identical:** versions 3, 4, 5, 14 and 128 with CRLF, LF or CR, with and without BOM and final newline; plus mixed endings, invalid bytes, unknown sections and comments.
- **Edits:** one edit changes one line. Hitsounds, new-combo bits, trailing comments and non-UTF-8 bytes are kept, and unsorted files are not sorted.
- **Reading rules:** type bits, hold ends, default timing fields, the 24 ms shift, columns, and every read-only reason except `rewrite`, which no input I tried triggers. The check inside `writeOsu` has its own test.
- **Random editing:** 200 random charts of 25 edits each with undo and redo. Undoing everything returns the original bytes.
- **Zip:** descriptors, UTF-8 flag, Unicode name field, Shift-JIS (including a backslash as second byte), every refusal, and 3,000 randomly damaged archives. Packed bytes and name bytes of untouched files are preserved.
- **Other programs:** python `zipfile` (plain and streamed), `zip` and `unzip -t`. All were present and ran.

## Compared with lazer (measured)
- `src/core/testing/lazer-cases.ts` holds made-up files, `lazer-answers.ts` what lazer made of them, `src/app/lazer.test.ts` compares.
- About 9,200 other files, made up or used in place, were compared outside of this folder: notes, columns, long note ends, timing, SV, sliders with a written length and spinners are the same.
- Known differences: a slider whose line has no length and which is a curve gets an estimated end; times beyond 24 days.
- Lazer reads names without the UTF-8 flag as Shift-JIS. It refuses a set with two names that differ only in letter case as .NET sees it (µ and μ, σ and ς are one, ſ and s are not; `nameKey`), ignores .osu files in sub-folders, and ignores .zip.
- A set with a BeatmapSetID above 0 replaces the installed one with that ID; with 0 or less it is added beside it.
- A set may hold two difficulties of one name, but lazer's editor cannot save a difficulty while another file has the name it wants. So new names must differ (without regard to capitals and to signs a file name cannot have), and a difficulty takes its file name along with its name, Title, Artist and Creator if that was osu!'s own, as in that editor. A file that has a name another difficulty needs gets its own.
- The storyboard of a set (.osb) is only found under `Artist - Title (Creator).osb` of the first difficulty in the archive, so it is renamed with them. A difficulty without a Version line is called Normal.
- A new difficulty of lazer keeps red lines, kiai, picture, video, storyboard and bookmarks, SV only when made from mania, no breaks; it sets HP, OD and all volumes back to their defaults, which `blankOsu` does not.
- Settings, key counts and new difficulties: `tools/lazer/settings/` (README there).
- Not measured: whether the file reaches lazer from the phone's download folder.

## Settings and new difficulties (`src/app/song.ts`, `src/app/settings.ts`, no DOM)
- Values of the file stay in the file; `Song` keeps only what differs from it, writes it on export, reads the new file back and compares.
- `song.info`: Title, Artist, ... and preview of all difficulties at once. `song.settings(index)`: name, HP, OD; null where they cannot be changed. Both have `get → {value, original, changed, mixed}`, `check`, `set` (null, or why not), `reset`, `changes`.
- `song.keys / canSetKeys / notesLost / setKeys`: on the undo stack of the chart.
- `song.suggestName / checkName / canCopy / canBlank / copy / blank / isMade / remove`. A made difficulty is a text of its own (`made`) under an index from `SAVE.madeFrom` on; edits to it are kept like those of any other.
- For the list: `song.nameOf`, `keys`, `notesOf` (all notes of now), `isMania`, `sharesName`. The screens are in `src/app/forms.ts`; their fields (`src/view/fields.ts`) know no song, only a source with `get / set / reset`.
- `parseClock(text)` in `src/app/notes.ts` reads a typed time. An empty chart opens at its first red line.
- `song.difficulties` has the made ones too, `song.set.difficulties` only those of the file.
- Records on the phone are format 3; `upgraded()` in `store.ts` brings formats 1 and 2 up to it. `by` and `on` tell two pages with one record apart (`keyFor()`).

## Names and picture of a song (`src/app/song.ts`, `src/app/pictures.ts`, `src/app/store.ts`)
- `song.heading → {title, artist, creator}`: with the changes of the song info; TitleUnicode, else Title, else the name of the file; `artist` and `creator` may be ''.
- `app.pictures` holds the backgrounds of the open song. App opens it with the song; decoding starts after the list is on the screen.
  - `show(canvas, index?)` puts the picture of a difficulty on a canvas, without `index` the first of the set that can be shown. `canvas.dataset.picture` is the answer: missing = not known yet, `here`, or `none` = the screen shows its own. What was on the canvas stays until then, the last call for a canvas counts, and the same picture is not decoded again. Pictures are decoded one at a time, and not at all when a later call has come meanwhile, so it may be called while a finger flips through difficulties. The canvas is the middle of the picture, at most square and 2 megapixels, for `object-fit: cover`. Use a few lasting canvases: another song empties them (`dataset.picture` is gone too), so show again when its list opens.
  - `small → Promise<string | null>`: a JPEG of 640 x 360 or less as a data URL, for a row.
- For the first screen without opening files: `store.list()` has `title` and `artist` ('' = a record of an earlier build that was not opened since: show `name`), `store.pictures() → Map<key, data URL>`. No entry = no picture, or not made yet. The practice song never has one.
- A picture that is missing, broken or over the limits (`PICTURE` in `config.ts`) is no error and only shows in the report as `picture -`.
- **Which file:** 49 kinds of background lines and files, imported into lazer: the same file is taken (`background.test.ts`). Lazer reads JPEG, PNG, WebP, GIF, BMP and TGA whatever the name says, shows what is there of a JPEG or WebP that was cut off, and looks neither at Exif rotation nor at colour profiles. Here TGA and cut-off files count as no picture; the Exif note is taken out before decoding, because browsers would turn the picture.
- **Kept:** the small picture lies in the object store `files` under `picture/<key>`, written once by `store.complete()`; the record that every edit writes has only the names. `complete()` also gives older records their names when the song is opened, without touching what they say about edits. Pictures whose record is gone are swept up with the next opened file. The spare copy has no picture.
- **Other builds:** the database is still version 1. A build does not list records of a later format and leaves them and their files alone; if it still has the same song open, its edits go to the record it began with, or beside it as with any two pages. Builds up to format 2 have a spare copy under a key of its own, so neither overwrites the other's. Tried with the build of format 2 on one storage. So going back to a build of format 2 hides the songs opened since, but loses none.

## Star rating (`src/core/stars/`, no DOM)
- `song.stars(index) → number | null` is the rating lazer gives the difficulty **as it would be exported now**. null: other modes, and files that lazer or this app cannot open. View-only mania charts and 1 to 18 keys have one; 0 and 1 notes give 0.
- It is kept per chart and computed again only after an edit of its notes or key count (or of HP and OD where there are spinners, whose lanes hang on them). A list may ask on every drawing. Cost with 7K on this machine, without what is kept: 2,000 notes 1.4 ms, 5,000 notes 3.5 ms, 10,000 notes 8 ms, the first time up to 17 ms. Not measured on a phone. While a finger is moving a note, ask after the gesture.
- `starText(stars)`: two decimals, rounded **down** (6.999 is 6.99). `starColour(stars) → {background, text}`: lazer's spectrum, mixed as light, taken at the rating rounded to the **nearest** hundredth; text on it is black at 75 % below 6.5, yellow from 6.5, a spectrum of its own from 9.
- Below that: `starRating(notes, keys)` with notes in the order of their lines, and `exportedNotes(doc, notes)`, which gives them in the order `writeOsu` would: a note that kept its time kept its line, moved and new ones stand behind all others of the same time. This matters: lazer sorts by time with an unstable sort, and a chord with crossing long notes is worth more or less by its order. The order in `chart.notes` is another one.
- Sliders count as long notes, spinners as a note or a long note in the lane drawn for them, an end before its start as length 0.

**Compared with lazer** (2026.1204.0, calculator version 20241007, `tools/lazer/stars/`): lazer's own 30 mania test maps, 4,800 files made up here (chords, walls, jacks, 1K to 18K, mixed-up lines, more than 10,000 notes, pauses of hours, fractions, old versions, sliders, spinners), 5,067 difficulties edited, copied and exported by the app, and 14,132 of `files/`.
- Every rating is the same double when `Math.pow` and `Math.exp` answer as .NET's do. With those of the JS engine 83 % are the same double and the rest are off by at most 1e-15 of the rating; text and colour were the same every time. lazer's own last digit hangs on the C library of its system in the same way, so there is no single right one.
- Different: curves without a written length, as said above (91 of the 14,132); and a second note at 5e-324 ms or the like, on which lazer's calculator fails.
- The old sort was compared by itself too, also with lists that drive it into its heapsort. A chart hardly can: its notes come sorted by time.
- After an update of lazer: compare `Version` in `ManiaDifficultyCalculator.cs`, run the tool again.

[time]
STATUS: `src/core/time/` is done.
- 76 Vitest tests pass in about 1.3 s. Both tsconfigs type-check. The code has no DOM and no Web Audio.
- I broke 13 rules on purpose to check the tests. 12 were caught. The 13th (a red line after the last note counts for nothing) was not, so I strengthened that test. I did not re-run the break against it.
- Cost on this machine with 20,000 notes and 20,000 points: load 8 ms, scroll rebuild 7 ms, one edit 0.02 ms, visible range plus notes 0.004 ms per frame. Not measured on a phone.
- I changed one file outside `time/`: I appended the sections GRID, SCROLL, CLOCK and HISTORY to `src/core/numbers.ts`, because its header invites this. If someone overwrites that file, those sections must stay.

## Compared with lazer (measured)
2,000 made-up maps, 800,000 positions, and measure lines, common beats and drawn notes, against lazer's own drawables: none is 1 px off. What that taught, where memory was wrong:
1. A line that changes neither SV nor kiai from what is in force at its time is dropped while reading, among the lines read so far. It matters where lines are out of order, and before the first point.
2. The first SV point also rules what is before it; the first red line rules the beat before it only for sliders.
3. The most common beat never leaves the range of the red lines.
4. A chart without any timing point runs at SliderMultiplier.
5. Without a red line the play view has no measure lines. A red line before the start leaves out its first line from there on.
6. A timing line above `Mode: 3` has no SV.
7. A note's bottom edge is on the judgement line when it is due; the tail of a long note is one note high above its end.
8. Default scroll speed 8.0, in steps of 0.1.
Not copied: the 2.3 % longer time range of the Argon and Triangles skins (this app is like Classic), and the fade of measure lines below the judgement line.

**Placing a note.** Alone in its row it gets floor(tick), as before; lazer itself does this but for about 0.13 % of 1/3, 1/6 and 1/12 places, where floating point puts it 1 ms off. If a head or an end is in the row already, the new one takes its time (`EditView.timesFor`), unless that one is more than 2 ms from the tick (`GRID.chordMs`).

## API (import from `src/core/time`)
**`SnapGrid(points)`**
- `ticks(from, to, div)`, `nearest(time, div)`, `step(tick, ±rows)`, `sectionAt`, `tick(section, n, div)`
- `rowAt(time, div)` and `rowOf(tick)` give `{tick, from, to}`. Rows leave no gaps, so an off-grid note is always in exactly one row.
- `measures(from, to)` and `playMeasures(firstHead, lastTime, omitFirst?)`
- `snapOf(time)` gives the coarsest snap a time sits on, or null.
- A `Tick` has `exact` (ms, for drawing and metronome), `time` (integer, for the note), `role` and `measure`. Colour is `tickColor(role)`.

**`ScrollModel(points, lastTime, pointless)`** (positions are in "ms at speed 1")
- `positionAt`, `timeAt`, `speedAt`, `visibleRange(now, ahead, behind)`, `commonBeatLength`
- Pixels from the judgement line = (position(t) − position(now)) / `scrollTimeRange(speed)` × length.
- `ScrollCache.get(doc.points, doc.notes.lastTime())` rebuilds only when an edit changes scrolling.

**`NoteIndex`**
- `visible(from, to)` (includes long notes that only pass through), `headsIn(col, row)`, `inColumn`, `nextHead(col, after)`, `headTimes(from, to)`, `lastTime()`, `sorted`, `get(id)`

**`SongClock`** (every call takes the audio time in seconds)
- `play` returns the audio time at which the sound is due.
- `pause` stops where the picture is. `seek`, `setRate`, `setVisualOffset(ms)` (positive = the picture waits).
- `songTime` is the sound; `viewTime` is the picture and never goes back.
- `audioTimeOf(songMs)`, `fileStart(fileOffsetMs)` → `{when, from}`

**`AudioTimeSmoother.update(audioSec, frameMs)`** evens out a stepping audio clock. Call `reset()` after play, seek or resume.

**`TickScheduler`**
- `next(clock, audioSec, timesIn)` gives each sound of the next 0.2 s exactly once.
- After play, seek or a rate change, cancel the sounds already handed over and call `restart(clock, audioSec)`.

**`ChartDoc(chart)`** (undo and redo)
- `begin()` returns a gesture: `add`, `remove(id)`, `replace(id, change)`, `setPoints`, then `commit()` or `cancel()`.
- `edit(g => …)` groups several edits as one step. `undo()`, `redo()`, `canUndo`, `canRedo`, `revision` (for autosave), `notes`, `points`.
- A gesture with no net effect makes no undo step.
- `keys`, `notesBeyond(keys)` and `setKeys(keys)`: another key count is one step together with the notes it deletes. Going straight back to a count of a moment ago is an undo. Those notes wait in `beyond` (kept on the phone too) and return, in one step, when their lanes do. `add` throws and `replace` returns false for a lane that does not exist.
- Two thumbs may have gestures open together. An edit on a note the other thumb holds returns false.
- `undo()` returns null while a gesture is open.

**`retimeNote(note, oldGrid, newGrid)`** moves a note to the same tick after a BPM or offset change.

**`effectivePoints`, `svOf`, `mostCommonBeatLength`, `lastNoteTime`** are also exported.

## FOR THE INTEGRATOR
- **Existing notes:** find a note with `headsIn(col, grid.rowAt(t, div))`, never by equal time. The strict floor can differ by 1 ms from other tools: at 180 BPM written as 333.333333333333, beat 3 is 999, not 1000.
- **Same place, same ms:** n/div is reduced before computing, so a place in the music gets the same ms on every snap.
- **Overlaps:** `ChartDoc` does not block overlapping notes. Check `inColumn` or `nextHead` first.
- **Omitted measure lines:** pass the `line` numbers of red lines with effects bit 3 as `omitFirst`.
- **My own choices, in `numbers.ts`:** on grid = under 1 ms; rows thinned below 4 ms apart; tick sounds more than 20 ms late are skipped; play lead 50 ms; 2000 undo steps.
