D=$(cd "$(dirname "$0")" && pwd); n=$1; m=$2; shift 2
export DOTNET_CLI_TELEMETRY_OPTOUT=1 HOME=$D/home TMPDIR=$D/tmp; rm -rf $D/st/$n
cd $D/cases; timeout 100 dotnet $D/runner/bin/Debug/net10.0/runner.dll $D/st/$n $m "$@" > $D/runs/$n.txt 2>&1; echo "exit $?" >> $D/runs/$n.txt
