#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")"
base=$(mktemp -d /tmp/oc-ownership.XXXXXXXX)
trap 'rm -rf "$base"' EXIT
mkdir "$base"/home "$base"/cache "$base"/config "$base"/data "$base"/state "$base"/runtime
cp probe.c guardian.h guest.c ../../server/index_process.c ../../server/guest_remove.c ../../server/tree_git.h ../linux-floor.h "$base/"
cd "$base"
env -i HOME="$base/home" TMPDIR="$base" PATH=/usr/bin:/bin \
    XDG_CACHE_HOME="$base/cache" XDG_CONFIG_HOME="$base/config" \
    XDG_DATA_HOME="$base/data" XDG_STATE_HOME="$base/state" XDG_RUNTIME_DIR="$base/runtime" \
    /bin/sh -eu <<'SCRIPT'
case "$(uname -s)" in
    Darwin)
        sw_vers -productVersion
        uname -m
        xcrun --sdk macosx --show-sdk-version
        sdk=$(xcrun --sdk macosx --show-sdk-path)
        grep -E 'NOTE_(TRACK|FORK|CHILD)|not supported' "$sdk/usr/include/sys/event.h" || :
        grep -E 'WNOWAIT|waitid\(' "$sdk/usr/include/sys/wait.h" || :
        # Local manuals only. Do not register a job or contact launchd.
        export MANPATH="/usr/share/man:$sdk/usr/share/man"
        for page in launchd.plist kqueue; do
            echo "Local manual: $page"
            MANPAGER=cat man "$page" 2>/dev/null | col -b |
                grep -A 6 -E 'AbandonProcessGroup|NOTE_FORK|NOTE_TRACK|EVFILT_PROC' ||
                echo "No matching local manual excerpt"
        done
        export MACOSX_DEPLOYMENT_TARGET=13.0
        xcrun clang -arch arm64 -D_DARWIN_C_SOURCE -Wall -Wextra -Werror probe.c -o probe
        xcrun clang -arch arm64 -D_DARWIN_C_SOURCE -Wall -Wextra -Werror guest.c -o guest
        shasum -a 256 probe guest
        # A real second volume below the removed tree.
        mkdir -p mounted/guest-data/demo/volume
        hdiutil create -quiet -size 4m -fs HFS+ -volname oc-guest volume.dmg
        hdiutil attach -quiet -nobrowse -mountpoint "$PWD/mounted/guest-data/demo/volume" volume.dmg
        status=0
        touch mounted/guest-data/demo/volume/keep
        ./guest mounted || status=$?
        hdiutil detach -quiet -force "$PWD/mounted/guest-data/demo/volume"
        test "$status" = 0
        ;;
    Linux)
        echo "Linux control only. No Darwin verdict."
        cc -I. -Wall -Wextra -Werror probe.c -o probe
        cc -I. -Wall -Wextra -Werror guest.c -o guest
        ;;
    *) exit 2 ;;
esac
./guest
./probe
SCRIPT
