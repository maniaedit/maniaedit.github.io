# 7K chart editor (file trial)

Phone web app for one mapper: open a .osz, play it with SV, edit notes, export a .osz. No server, no network at run time.

- `src/core/types.ts` shared types; `src/core/numbers.ts` the one table of numbers
- `src/core/osu/` .osu reading and byte-preserving writing (`parseOsu`, `writeOsu`)
- `src/core/zip/` zip reading and writing, `openOsz` / `exportOsz`
- `src/core/time/` timing, SV, scroll, snap, clock, editing with undo (`ChartDoc`); no DOM anywhere in `core`
- `src/app/` the file trial: `app.ts` screens, `work.ts` EDIT and PLAY, `song.ts` the open file and its edits, `keeper.ts` + `store.ts` autosave, `player.ts` + `audio.ts` sound, `export.ts`, `report.ts`, `demo.ts` the practice song
- `src/view/` drawing and touch: `edit-view.ts` geometry and hit rules, `gestures.ts` the touch model with pinch (no DOM), `edit-draw.ts`, `play-draw.ts`, `strip.ts`
- `src/data/config.ts` numbers of the screens; `src/data/text.ko.ts` every word on them
- `e2e/` browser tests: `npm run e2e` (needs Playwright and ffmpeg on the machine; pictures land in `e2e/shots/`), `npm run measure`
- on an ordinary web page export is a normal download; a page that hosts `dist/index.html` in a frame must declare the `downloads` capability, or export has no way out
- `src/app/lazer.test.ts` compares with what osu!lazer really made of made-up files (`src/core/testing/lazer-*.ts`)
- `docs/` decisions and the touch model; test files are made up (`src/core/testing/`), never real maps
- `npm install`, `npm run dev`, `npm test`, `npm run typecheck`, `npm run build` (one file: `dist/index.html`)
