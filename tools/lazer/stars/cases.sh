#!/bin/bash
# usage: cases.sh <work folder of run.sh>   prints what lazer says of the frozen table
set -e; D=$(cd "$(dirname "$0")" && pwd); W=$1; export DOTNET_CLI_TELEMETRY_OPTOUT=1
"$D/../../../node_modules/.bin/rolldown" "$D/cases.ts" --platform node --format esm -o "$W/cases.mjs" >/dev/null
node "$W/cases.mjs" write "$W/table"
dotnet "$W/bin/stars.dll" stars "$W/table/list.txt" "$W/table/stars.jsonl"; dotnet "$W/bin/stars.dll" colours "$W/table/looks.txt" "$W/table/looks.jsonl"
node "$W/cases.mjs" read "$W/table"
