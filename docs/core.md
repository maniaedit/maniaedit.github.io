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
- For the list: `song.nameOf`, `keys`, `notesOf` (all notes of now), `isMania`, `stars`. The screens are in `src/app/forms.ts`; their fields (`src/view/fields.ts`) know no song, only a source with `get / set / reset`.
- `parseClock(text)` in `src/app/notes.ts` reads a typed time. An empty chart opens at its first red line.
- `song.difficulties` has the made ones too, `song.set.difficulties` only those of the file.
- Records on the phone are format 3; `upgraded()` in `store.ts` brings formats 1 and 2 up to it. `by` and `on` tell two pages with one record apart (`keyFor()`).

## Names and picture of a song (`src/app/song.ts`, `src/app/pictures.ts`, `src/app/store.ts`)
- `song.heading → {title, artist, creator}`: with the changes of the song info; TitleUnicode, else Title, else the name of the file; `artist` and `creator` may be ''.
- `app.pictures` holds the background of the open song: the first of the set that can be shown. `open(song, kept)` is called with the song; decoding starts after the list is on the screen, one picture at a time, and not at all when another song was opened meanwhile.
  - `sharp.canvas` is the one on the covers, at most 1080 px wide. There is one canvas; the screens hand it to each other (`Cover.hang` in `src/view/look.ts`). `canvas.dataset.picture`: missing = not known yet, `here`, or `none`. Behind it lies the small picture or the one drawn by `drawnCover(song)` (`src/view/cover.ts`), and it is hidden unless it is `here`.
  - `made -> Promise<{small, cover, fresh} | null>`: what is kept. `small` is a JPEG of at most 640 px wide (640 x 512 for a square or upright picture) as a data URL, `cover` a JPEG of at most 1080 px as a Blob, `fresh` = it was made anew (none was kept, or a broken one) and has to be stored.
  - `Backdrop.show(url)` blurs a small or drawn picture once into 96 x 54 pixels and puts it into the CSS variable `--backdrop` of its root (`#app`: the open song, `#home`: the newest one). The head of the editor has it too (`#work` in `src/style.css`).
- For the first screen without opening files: `store.list()` has `title` and `artist` ('' = a record of an earlier build that was not opened since: show `name`), `store.pictures() → Map<key, data URL>`. No entry = no picture, or not made yet. The practice song never has one.
- A picture that is missing, broken or over the limits (`PICTURE` in `config.ts`) is no error and only shows in the report as `picture -`.
- **Which file:** 49 kinds of background lines and files, imported into lazer: the same file is taken (`background.test.ts`). Lazer reads JPEG, PNG, WebP, GIF, BMP and TGA whatever the name says, shows what is there of a JPEG or WebP that was cut off, and looks neither at Exif rotation nor at colour profiles. Here TGA and cut-off files count as no picture; the Exif note is taken out before decoding, because browsers would turn the picture.
- **Kept:** the small picture lies in the object store `files` under `picture/<key>`, written once by `store.complete()`; the record that every edit writes has only the names. `complete()` also gives older records their names when the song is opened, without touching what they say about edits. Pictures whose record is gone are swept up with the next opened file. The spare copy has no picture.
- **The sharp one is kept too**, under `cover/<key>`, in a transaction of its own, so a full storage that has no room for it still keeps the small one and the names. It spares the large picture in the file the next time. It is only a convenience: when a write of edits or of a new song finds the storage full, all covers are dropped and the write is tried once more. For that it is stored as an `ArrayBuffer`, not as a Blob: in Chrome the room of a deleted Blob that the page has read stays taken until the next garbage collection, and the second try would fail too (measured with a real quota, which `e2e/pictures.mjs` also uses). A record of an earlier build has none: its row shows the small picture, large and soft on the first screen, until the song is opened again. A cover that cannot be decoded is made anew from the file and written over the broken one. The last build without covers (`dfc6d6a`) leaves `cover/` alone; tried both ways on one storage (`e2e/pictures.mjs`).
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
- `beatOf(tick)` and `beatAt(time)` count beats from the first red line on through all the others; `placeOf(beat)` is the way back, `{exact, time}`. A red line within 1/16 beat of a quarter counts as on it, one that is over at once counts for no beats.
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
- `setRate(rate, audioSec)`: 1 = as fast as the song is. `audioSec` may lie a moment ahead; until then the former rate counts, and the picture follows when the sound of that moment is heard. `songTime`, `viewTime` and `audioTimeOf` know the last 64 rates.
- `songTime` is the sound; `viewTime` is the picture and never goes back. `viewRate` is the rate the picture moves at.
- `audioTimeOf(songMs)`, `fileStart(fileOffsetMs)` → `{when, from}`

**`AudioTimeSmoother.update(audioSec, frameMs)`** evens out a stepping audio clock. Call `reset()` after play, seek or resume.

**`TickScheduler`**
- `next(clock, audioSec, timesIn)` gives each sound of the next 0.5 s exactly once.
- After play or seek, cancel the sounds already handed over and call `restart(clock, audioSec)`.
- After `clock.setRate(rate, audioSec)`, cancel those due at `audioSec` or later and call `rateChanged(clock, audioSec)`: they come once more, at their new moments.

**`ChartDoc(chart)`** (undo and redo)
- `begin()` returns a gesture: `add`, `remove(id)`, `replace(id, change)`, `setPoints`, then `commit()` or `cancel()`.
- `edit(g => …)` groups several edits as one step. `undo()`, `redo()`, `canUndo`, `canRedo`, `revision` (for autosave), `notes`, `points`.
- A gesture with no net effect makes no undo step.
- `keys`, `notesBeyond(keys)` and `setKeys(keys)`: another key count is one step together with the notes it deletes. Going straight back to a count of a moment ago is an undo. Those notes wait in `beyond` (kept on the phone too) and return, in one step, when their lanes do. `add` throws and `replace` returns false for a lane that does not exist.
- Two thumbs may have gestures open together. An edit on a note the other thumb holds returns false.
- `undo()` returns null while a gesture is open.

**`retimeNote(note, oldGrid, newGrid)`** moves a note to the same tick after a BPM or offset change.

**`effectivePoints`, `svOf`, `mostCommonBeatLength`, `lastNoteTime`** are also exported.

## The song at another rate (`src/core/rate/`, no DOM, and `src/app/song-sound.ts`)
0.25x to 2.00x with the pitch kept. Rates are whole hundredths everywhere but in `SongClock` and `Stretch` (1 = as fast as the song is). At 1.00x the song is one native node, as it always was, and none of this runs.

**How.** The song is played at its own speed in pieces of some 20 to 400 ms. At a slow rate a little is repeated now and then, at a fast one a little is left out. Where two pieces meet they are mixed for 8 ms, at a place where both are the same wave as well as that can be. Attacks are looked for first. Each is played whole at its moment of the clock (or up to 1.5 ms beside it, if the wave fits better there), and everything else happens between them. So nothing adds up: after an hour the error is that of the last attack.

Below 1x an attack that is missed is struck twice, because a repeat goes back across it. So weaker ones count there (`ATTACK.slowShare`), and a repeat may wait up to 20 ms for a place where the wave really goes on (`RATE.repeatLateMs`), which it does not across the beginning of a note. Above 1x the stricter measure stays: with the weaker one dense 16ths push each other out.

**Ways that were weighed.**
- An `<audio>` element with `preservesPitch`: no exact start on the audio clock, and its own delay. Not measured.
- An AudioWorklet: tried, and it cannot be loaded from a blob in a page that is opened as a file. Its samples would have to come from the main thread as well.
- A Worker: needs a copy of the song (230 MB for 10 minutes in stereo) or slices of it, and the main thread still has to hand over the result.
- Chosen: the main thread makes pieces of 2048 samples and schedules each on the very sample after the one before, 1 s ahead. It takes 4 to 17 ms for a second of sound (30 to 125 ms on a CPU slowed 6 times), needs no second copy, and works offline and from a file. A page that stands still for 250 ms again and again is not heard.
- The code is our own. SoundTouch is LGPL and was not used.

**`SongSound(ctx, out, buffer)`** is one playback
- `start(when, from, rate = 100)`: the song is at second `from` at second `when` of the audio clock.
- `setRate(rate)` returns the second from which the new rate counts: 50 ms from now, or later if the first of the new sound is not ready by then, and never before the last change. No gap, no click, and the song does not jump.
- `warmUp(buffer)` makes 1.4 s of sound in small turns and throws it away, once after a song was opened. Without it the first change held the page up for 30 ms (100 ms on a CPU slowed 4 times) while the browser compiled, and came 150 ms after the press; with it 8 ms (30 ms), and 50 ms after the press.
- `stop()` is silent at once. `ahead` = seconds of sound that are ready (Infinity at 1.00x).
- `Audio.start(buffer, when, from, rate)`, `Audio.setRate(rate)` and `Audio.cancelTicks(from)` are the way to it from the app.

**`Stretch(channels, sampleRate, at, start, rate, attacks?)`** is the calculation
- `render(out, from, frames)` writes any stretch of the output. The size of the pieces makes no difference.
- `change(rate, at)` from an output frame on, `songAt(frame)`, `copy()`, `end`.
- `straight()`: back at 1.00x, the frame from which on the song is simply played. `SongSound` hands over to one native node there.

**`Attacks(channels, sampleRate)`**: `next(from, to)`, `previous(to, from)`, in samples. It looks at 250 ms at a time, when asked, and remembers.

**Changing the rate while playing**
```ts
const at = audio.setRate(rate); // hundredths
clock.setRate(rate / 100, at);
audio.cancelTicks(at);
ticker.rateChanged(clock, at); // then hand over ticks as usual
```

**In the app** (`Player.setRate`, `Work.setRate`, `EditView`)
- `work.rate` is the rate of the buttons. `player.shownRate` is that of the picture: `SongClock.viewRate`, so the zoom changes in the very picture in which the speed does.
- `EditView.base` is the zoom at 1.00x and no rate touches it; `ppb`, what is shown, is always `base` divided by the rate, and nothing cuts it short. Only a pinch has limits, `zoomMin` and `zoomMax`, and they are such that `base` stays within 22 to 1056. Kept on the phone is `base`, and no rate.
- PLAY with SV gets SPEED divided by the rate, which is lazer's `TargetTimeRange * AggregateTempo`.
- Before the first sound a change begins the playback anew (`t < due`); while a finger holds the strip only the clock is told.
- At other rates the sound starts `RATE_SOUND.startLeadSec` (100 ms instead of 50) after PLAY. On a CPU slowed 6 times its first piece was ready 51 ms or more before its moment.
- In the report: the rate, how often it was changed while playing, and the longest the page stood still for it.
- `node e2e/play-rate.mjs`: px per real second read off the screen (within 0.4 % at 0.25x to 2x), EDIT beside PLAY, what goes out against the notes (ticks within 0.05 ms, clicks within 5 ms), the wait, the buttons. At 1.00x what goes out was compared once with the build before, 9 s of it: every sample of the song is the same, and the ticks are to within rounding (3e-8).

**Measured** (made-up sounds; `npm test` and `node e2e/rate.mjs` check the main ones). Distance of a stroke from its moment, real ms, 95 % / most:

| | 0.25x | 0.5x | 0.75x | 0.9x | 1.05x | 1.5x | 2x |
|---|---|---|---|---|---|---|---|
| drums, 16ths of 180 BPM | 2.5 / 2.8 | 1.7 / 1.7 | 1.5 / 1.5 | 1.5 / 1.6 | 1.5 / 1.5 | 1.4 / 1.4 | 0.2 / 0.2 |
| the same over chords and bass | 2.4 / 4.0 | 1.8 / 2.0 | 1.6 / 1.9 | 1.5 / 1.6 | 1.5 / 1.5 | 1.6 / 1.9 | 1.6 / 1.8 |
| practice song | 4.9 / 6.2 | 2.5 / 3.3 | 1.8 / 2.0 | 1.6 / 1.8 | 1.5 / 1.6 | 1.9 / 2.3 | 1.8 / 2.0 |
| 20 random songs, 1942 drums | 3.4 / 128 | 2.1 / 47 | 1.6 / 3.1 | 1.5 / 2.0 | 1.5 / 1.7 | 1.6 / 8.1 | 1.7 / 18 |
| the same, 948 soft notes alone | 123 / 229 | 44 / 54 | 15 / 28 | 8.2 / 13 | 4.1 / 8.7 | 4.2 / 19 | 8.5 / 26 |

Notes of a melody that are struck twice: the loudness of the note itself falls by 8 dB and rises again. In brackets: with the attacks and places of fast rates.

| | 0.25x | 0.5x | 0.75x | 0.9x |
|---|---|---|---|---|
| plucked 16ths, 174 BPM | 20 % (53) | 9 % (38) | 3 % (13) | 1 % (2) |
| detuned saw, the same 16ths | 24 % (73) | 18 % (46) | 10 % (13) | 1 % (3) |
| piano 8ths over held chords | 10 % (32) | 12 % (21) | 2 % (4) | 1 % (1) |
| slow voice with vibrato | 29 % (20) | 22 % (13) | 0 % (5) | 0 % (0) |

- In the first three rows no stroke is doubled or lost.
- The random songs and the melodies in these tables were made with new seeds after the numbers of the engine were fixed, and nothing was changed after they were measured. (An older set of ten songs was looked at while `RATE.repeatLateMs` was chosen, out of 10, 20 and 30 ms, and looked better.) The 95 % are the worse of two sets of ten songs.
- Of the 1942 drums 2 are struck twice at 0.25x and 2 at 0.5x, none at the other rates, and none is lost.
- Right after a change (250 ms) one stroke may be up to 34 ms off, because there is no time to go to its place. Still none is doubled or lost.

**Known limits**
- **Melodies below 1x.** A note as loud as the one before it, with no drum on the same moment, may be struck twice (table above), and the first of it then comes early: in the worst 5 % by some 30 ms at 0.5x and up to 18 ms at 0.75x. A slow voice became worse at 0.5x and slower by what made the rest better.
- A soft note that begins under louder sound is often not found. Such a note may be heard twice (30 % of the soft ones in the random songs at 0.25x, 15 % at 0.5x, 5 % at 0.75x, 3 % at 0.9x), and above 1x some are lost (0.4 % at 1.05x, 3 % at 1.5x, 2 % at 2x).
- At 2x a stroke of dense 16ths is dropped once in a long while (1 of 780).
- Drums are not stretched, only the time between them. So they sound drier at a slow rate, and the song as a whole is a little softer (drums alone: 4.6 dB at 0.25x; the practice song 2 dB, and 1 dB at 0.5x).
- At 0.5x and slower a hi-hat may leave a faint echo or a chopped decay.
- A tone keeps its pitch to 0.01 cents. Chords are a few cents off at the far rates (one partial by 11 at 2x).
- **Nobody has listened to it yet.** All of this is measured or seen in pictures of the sound.

## FOR THE INTEGRATOR
- **Existing notes:** find a note with `headsIn(col, grid.rowAt(t, div))`, never by equal time. The strict floor can differ by 1 ms from other tools: at 180 BPM written as 333.333333333333, beat 3 is 999, not 1000.
- **Same place, same ms:** n/div is reduced before computing, so a place in the music gets the same ms on every snap.
- **Overlaps:** `ChartDoc` does not block overlapping notes. Check `inColumn` or `nextHead` first.
- **Omitted measure lines:** pass the `line` numbers of red lines with effects bit 3 as `omitFirst`.
- **My own choices, in `numbers.ts`:** on grid = under 1 ms; rows thinned below 4 ms apart; tick sounds more than 20 ms late are skipped; play lead 50 ms; 2000 undo steps.

## Frames (`src/view/frames.ts`, `Paint` in `src/view/paint.ts`)

Since 145 Chrome for Android gives the main thread of a page 60 frames a second at most on a screen of about 108 Hz or more, unless the frame was asked for by touch input (`ThrottleMainFrameTo60Hz` in cc/base/features.cc, `GetMainFrameThrottledInterval` in cc/scheduler/scheduler_state_machine.cc). A worker's `requestAnimationFrame` and a canvas given away with `transferControlToOffscreen` have a frame source of their own (`BeginFrameProvider`, `CanvasResourceDispatcher`); a switch to hold them too exists and is off (`ThrottleOffscreenCanvasTo60Hz`).

- **Drawing stays on the main thread.** The worker only sends ticks, one at a time: the next one goes when the last one was drawn, and a page that was late gets the newest. An OffscreenCanvas drawn on the main thread is pushed at its own next begin-frame (`OffscreenCanvas::DidDraw` -> `SetNeedsBeginFrame` -> `BeginFrame`), not with the page's commit. An ordinary canvas drawn at the same ticks shows no more than before.
- **Two canvases in one place.** `#cv` is the page's, `#cvBelow` is given away at the first tick that is used. A picture goes to the lower one if it moves by itself, else to the upper one. On the way down the first 3 pictures are drawn on both, then the upper one becomes transparent (`opacity: 0`, so it still feels the fingers); on the way up it is drawn and seen again in the same frame. When the movement ends, one more picture goes to the upper one: what stays is the page's. One canvas alone would be simpler, but costs a finger one refresh of delay and some pictures, and could never be taken back.
- **Only where it helps**: when what moves by itself begins, the worker counts its frames beside the page's; its ticks are taken when their gap is less than 0.6 of the page's. On a 60 Hz screen, and where the page is not held back, everything is as it was. PLAY counts anew each time. No tick for 0.2 s: back to the page's frames, until the worker counts again.
- **Not on a phone that is late itself.** A page with fewer than about 55 frames a second is not held back but overloaded: it gets no ticks. Chrome leaves ticks out when the GPU cannot follow; when more than one in six is missing, the page's frames are taken again, and the ticks are not tried for 2 s, then 4, 8 and so on up to a minute. Without this an overloaded emulated GPU showed 25 uneven pictures a second instead of 30 even ones, up to 0.1 s later.
- **Ready-made pictures can be lost**: when the browser's GPU process dies or takes its memory back, which Android does to a page out of sight, every canvas comes back empty, the small ones with the notes of PLAY with SV and the lights too. At `contextrestored` all of them are made anew (`Paint.lost`) and the chart is drawn.
- **Measured** on a made-up 120 Hz screen (Xorg dummy, Chromium 159 with the two features above switched on, no GPU), different pictures that reached the screen in a second: PLAY 60 -> 108 to 111, glide 61 -> 117, finger about 115 before and after. From the time of a frame to the screen: 5 ms for the page's canvas, 12 ms for the other one, always one refresh later. Shown for 8 instead of 17 ms each, a picture is on average 3 ms older than before.

**The even clock** (`AudioTimeSmoother`): the audio clock moves in steps, the screen's does not. The error is corrected by the time that went by, with a time constant that grows from 0.15 to 0.5 s after a start: an average of what was read so far. Simulated at 120 frames a second, unevenness of a frame (95 %) for steps of 3 / 10 / 20 / 40 / 100 ms: 0.04 / 0.07 / 0.15 / 0.32 / 0.78 ms; before, 0.24 / 0.47 / 0.96 / 1.85 / 8.33. The price: after a stop of the audio clock of 50 ms the picture is ahead by about 30 ms after 0.3 s and 8 ms after 1 s; before, it was there at once. With a time constant of 1 s it would be 20 ms after 1 s.

Picture against sound after PLAY, after a drag, after another rate and back from the background, waits of 0 and 165 ms, 120 ticks a second, audio clock in steps of up to 12 ms: median within 3 ms in the first 0.1 s and within 1 ms after it, 5 to 95 % within about 5 ms, which is the step of the audio clock itself.

**Sound at other rates** is made in turns of 5 ms (`RATE_SOUND.turnMs`; 12 before), because a turn takes its time from the pictures. One piece cannot be cut: on a CPU 6 times slower than a desktop's a turn is still 12 to 13 ms at worst (95 %), and that picture comes late.

**In the report**: `gap` is the median and 95 % of the time between two pictures, `late` the share of gaps above 1.5 medians, `worker` / `page` how many pictures each of them asked for, `uneven` how far the song moved otherwise than the clock from one picture to the next (95 %). `screen page 16.7 worker 8.3` = Chrome holds the page back, `16.7` twice = the screen itself runs at 60.
