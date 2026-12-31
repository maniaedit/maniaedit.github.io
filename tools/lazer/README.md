# lazer 와 견주는 도구

앱이 읽고 쓰고 그리는 결과를 진짜 osu!lazer 부품(NuGet `ppy.osu.Game`, `ppy.osu.Game.Rulesets.Mania` 2026.1204.0)의 결과와 숫자로 견준다. 평소의 자동 시험(`npm test`)에는 들어 있지 않다. 규칙을 고칠 때 다시 돌린다.

- `scroll/` 스크롤 위치, 마디선, 노트가 그려지는 자리, 에디터가 놓는 시각
- `files/` .osu 읽기, 고친 파일을 lazer 가 다시 읽은 결과, 앱을 껐다 켠 뒤의 결과
- `settings/` 설정과 키 수를 바꾼 파일, 새 난이도. `gen.ts` 로 만들고, `files/dump` 가 읽은 결과를 `compare.mjs` 로 견준다. `sets.mjs` 는 내보낸 .osz 를 `import/runner` 로 lazer 에 넣고 그 에디터로 저장까지 해 본다
- `import/` 내보낸 .osz 를 lazer 의 가져오기로 넣은 결과. 스토리보드가 따라왔는지는 `story` 가 층마다 센 그림 수로 보고, 난이도마다 어느 배경 그림을 쓰고 읽을 수 있는지는 `bg` 로 본다
- `stars/` 난이도 별점과 그 색. `run.sh <작업 폴더> <채보 수> <시드> <곡 수>` 하나로 만들고, 고치고, 내보내고, 견준다. 다섯째로 .osu 목록 파일을 주면 그것들을 잰다. `cases.sh` 는 `src/core/testing/star-cases.ts` 의 표를 다시 잰다

쓰려면 dotnet 10 SDK 가 있어야 한다(`apt-get install dotnet-sdk-10.0`). 임시 폴더에서 쓰던 것을 그대로 옮긴 것이라 경로는 손봐야 할 수 있다. `.ts` 는 `node_modules/.bin/rolldown 파일.ts --platform node --format esm -o 결과.mjs` 로 묶어 node 로 돌린다. lazer 의 시험 맵은 남의 것이므로 이 저장소에 넣지 않고, 필요하면 `ppy/osu` 를 따로 내려받아 그 자리에서 읽는다.

lazer 가 새로 나오면 `.csproj` 의 버전을 올려 다시 돌린다.
