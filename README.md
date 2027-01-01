# 7K chart editor (file trial)

Phone web app for one mapper: open a .osz, play it with SV, edit notes (4K to 10K) and settings, add difficulties, export a .osz. No server, no network at run time.

- `src/core/types.ts` shared types; `src/core/numbers.ts` the one table of numbers
- `src/core/osu/` .osu reading and byte-preserving writing (`parseOsu`, `writeOsu`)
- `src/core/zip/` zip reading and writing, `openOsz` / `exportOsz`
- `src/core/time/` timing, SV, scroll, snap, clock, editing with undo (`ChartDoc`); no DOM anywhere in `core`
- `src/core/rate/` a song slower or faster with its pitch kept (how, numbers and limits: `docs/core.md`)
- `src/core/stars/` the star rating lazer gives a chart, its colours and text; it is lazer's code in TypeScript, see `THIRD-PARTY.md`
- `src/app/` the file trial: `app.ts` screens, `work.ts` EDIT and PLAY, `song.ts` the open file and its edits, `settings.ts` names, HP, OD, preview, `keeper.ts` + `store.ts` autosave, `pictures.ts` + `image-file.ts` the background pictures, `player.ts` + `audio.ts` + `song-sound.ts` + `levels.ts` sound, `sound-panel.ts` volumes and the wait for earphones, `rows.ts` the rows of the first screen and the list, `forms.ts` the screens for settings, song info and a new difficulty, `export.ts`, `report.ts`, `demo.ts` the practice song
- `src/view/` drawing and touch: `edit-view.ts` geometry and hit rules, `gestures.ts` the touch model with pinch (no DOM), `select.ts` what is selected and what the buttons of SELECT do and `clip.ts` copy, paste and mirror by beats (both no DOM), `edit-draw.ts` EDIT, and PLAY without SV; `play-draw.ts` PLAY with SV; `hit-light.ts` what lights up in both; `play-drag.ts` a finger on the chart in PLAY (no DOM); `frames.ts` when a picture is drawn (the page's frames, or a worker's where those are more), `paint.ts` the two canvases it is drawn on; `strip.ts`, `slider.ts`, `fields.ts` text fields, sliders with steps, key chips; `look.ts` icons, triangles and the picture of a song that has none, all drawn in code; `dom.ts` also swallows the second tap of a double tap when the screen changed under it
- `src/style.css` the page and the editor, `src/look.css` all screens around it and the sound panel
- `src/data/config.ts` numbers of the screens; `src/data/text.ko.ts` every word on them
- `e2e/` browser tests (`run.mjs` the page, `select.mjs` SELECT: holding and dragging, scrolling, copy, paste, mirror, delete, `play.mjs` PLAY beside EDIT, the wait and the volumes, `play-rate.mjs` PLAY at other rates, `rate.mjs` the sound of them, `play-drag.mjs` dragging the chart in PLAY, `frames.mjs` more pictures than the page's 60, `settings.mjs` settings and new difficulties, `pictures.mjs` background pictures and older records, `look.mjs` the screens around the editor: ratings, words, long names, places for the fingers, contrast, `shots.mjs` screenshots): `npm run e2e` (needs Playwright and ffmpeg on the machine; pictures land in `e2e/shots/`), `npm run measure`
- on an ordinary web page export is a normal download; a page that hosts `dist/index.html` in a frame must declare the `downloads` capability, or export has no way out
- `src/app/lazer.test.ts` compares with what osu!lazer really made of made-up files (`src/core/testing/lazer-*.ts`)
- `docs/` decisions and the touch model; test files are made up (`src/core/testing/`), never real maps
- `npm install`, `npm run dev`, `npm test`, `npm run typecheck`, `npm run build` (one file: `dist/index.html`)
- **The public page** https://maniaedit.github.io/ is `index.html` in the root of `main`, served as it is by GitHub Pages. It is a finished build: never edit it by hand. `npm run release` builds, tests and copies it there; then `npm run e2e:site` tries that very file over http. The page changes only when `index.html` is committed and pushed, about a minute later. The source of the page is `app.html`
