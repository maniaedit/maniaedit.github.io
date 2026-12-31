#!/bin/bash
# reruns everything against the current ../app (about 2 minutes). Read-only on ../app and ../src.
cd "$(dirname "$0")"; export DOTNET_CLI_TELEMETRY_OPTOUT=1; P=$PWD; R=../app/node_modules/.bin/rolldown; D="dotnet dump/bin/Release/net10.0/oracle.dll"
dotnet build -c Release dump 2>&1 | grep -E " error |Error"
$R src/driver.ts -o driver.mjs --platform node >/dev/null 2>&1; $R src/reload.ts -o reload.mjs --platform node >/dev/null 2>&1
node driver.mjs probes gen/probes; node driver.mjs gen gen/a 2000 1; SOLO=1 node driver.mjs gen gen/b 3000 2
for x in probes a b; do ls -d $P/gen/$x/* > out/$x.txt; done
for x in real real7 r7k arch resave probes a b; do $D out/$x.txt out/$x.lazer.jsonl 2>/dev/null & done; wait
for x in real real7 r7k arch resave probes a b; do node driver.mjs ours out/$x.txt out/$x.ours.jsonl; echo "######## READ $x"; node compare.mjs out/$x.lazer.jsonl out/$x.ours.jsonl ${SHOW:-3} | cut -c1-300; done
rm -rf edited; for x in "k7 60" "r7k 60" "real7 25" "resave 1" "a 1" "b 1"; do set -- $x; node driver.mjs edit out/$1.txt $P/edited/$1 $2 out/$1.edits.jsonl; ls -d $P/edited/$1/* > out/$1.e.txt; $D out/$1.e.txt out/$1.e.lazer.jsonl 2>/dev/null & done; wait
$D out/k7.txt out/k7.lazer.jsonl 2>/dev/null
for x in k7 r7k real7 resave a b; do echo "######## EDIT $x"; node compare-edit.mjs out/$x.lazer.jsonl out/$x.e.lazer.jsonl out/$x.edits.jsonl ${SHOW:-3} | cut -c1-400; done
node reload.mjs out/r7k.txt $P/edited/reload out/reload.jsonl 40; ls -d $P/edited/reload/* > out/reload.txt; $D out/reload.txt out/reload.lazer.jsonl 2>/dev/null
echo "######## RELOAD"; node compare-reload.mjs
