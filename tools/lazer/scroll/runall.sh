#!/bin/bash
# runall.sh <prefix> <drawEvery> <listfile> [per] [jobs] : one process per <per> maps
export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_gcServer=0
p=$1; d=$2; per=${4:-120}; jobs=${5:-2}
rm -f out/$p.*.jsonl out/$p.done; split -l $per -d -a 3 $3 out/$p.list.
ls out/$p.list.* | xargs -P $jobs -I{} bash -c 'i={}; i=${i##*.}; mapfile -t F < {}; timeout 300 dotnet ${BIN:-bin/Debug/net10.0}/oracle.dll scroll out/'$p'.$i.jsonl '$d' "${F[@]}" > out/'$p'.$i.log 2>&1; echo "$i exit $?" >> out/'$p'.exits'
rm -f out/$p.list.*; echo done > out/$p.done
