#!/bin/sh
set -eu
root="$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)"
deadline="$1"
first="${2:-1}"

require_quiet() {
    /bin/ps -axo pid=,ppid=,comm= | awk '
        /(^|\/)(nsh|cargo|rustc|Xvfb)$/ {print; foreign=1}
        END {if (foreign) exit 1}
    '
    /usr/sbin/sysctl -n vm.loadavg | awk '{if ($2 > 12) exit 1}'
    /bin/df -Pk /System/Volumes/Data | awk 'NR == 2 {if ($4 < 41943040) exit 1}'
}

require_quiet
/bin/sh "$root/prove-strict.sh" text-pinned "$deadline" "$first" 5
require_quiet
/bin/sh "$root/prove-strict.sh" base "$deadline" 1 2

for mode in electron-scroll-trace electron-wide-trace; do
    require_quiet
    log="$root/exclusive-$mode-$(date +%s).log"
    /bin/sh "$root/run-strict.sh" text-pinned "$mode" 1 1 "$deadline" > "$log" 2>&1
    echo "Diagnostic $mode: $log"
done
