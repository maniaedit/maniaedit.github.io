#!/bin/bash
# usage: run.sh <work folder> <count> <seed> <songs> [list of other .osu files]   (dotnet 10 SDK, `npm install` done)
set -e; D=$(cd "$(dirname "$0")" && pwd); W=$1; mkdir -p "$W/run"; export DOTNET_CLI_TELEMETRY_OPTOUT=1
R="$D/../../../node_modules/.bin/rolldown"
cp "$D/Program.cs" "$D/stars.csproj" "$W/run/"; dotnet build -c Release "$W/run" -o "$W/bin" 2>&1 | grep -E " error " && exit 1
for f in gen compare; do "$R" "$D/$f.ts" --platform node --format esm -o "$W/$f.mjs" >/dev/null; done
L=$5; if [ -z "$L" ]; then node "$W/gen.mjs" "$W/cases" "$2" "$3" "$4"; L=$W/cases/list.txt; fi
dotnet "$W/bin/stars.dll" stars "$L" "$W/lazer.jsonl" notes
node "$W/compare.mjs" asks "$L" "$W/asks.txt"; dotnet "$W/bin/stars.dll" maths "$W/asks.txt" "$W/answers.txt"
node "$W/compare.mjs" stars "$W/lazer.jsonl" "$W/asks.txt" "$W/answers.txt"
node "$W/compare.mjs" lists "$W/lists.txt"; dotnet "$W/bin/stars.dll" sorts "$W/lists.txt" "$W/sorted.txt"; node "$W/compare.mjs" sorts "$W/lists.txt" "$W/sorted.txt"
node -e 'for (let i = 0; i <= 14000; i++) console.log(i / 1000); for (let i = 0; i < 20000; i++) console.log(Math.random() * 14); [6.4999999, 8.9999999, 100, 1234.5].forEach(x => console.log(x))' > "$W/ratings.txt"
dotnet "$W/bin/stars.dll" colours "$W/ratings.txt" "$W/colours.jsonl"; node "$W/compare.mjs" colours "$W/colours.jsonl"
