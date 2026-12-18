#!/bin/bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd -P)
[[ $# == 3 && $1 == /* && $2 == /* && $3 == /* ]] || exit 2
donor=$(realpath -e "$1")
rust=$(realpath -e "$2")
root=$(realpath -m "$3")
[[ "$root/" != "$donor/"* && "$root/" != "$here/"* ]]
mkdir "$root"
work=$root/build-private
[[ ! -e $work ]]
free_kb=$(df -Pk "$root" | awk 'END {print $4}')
((free_kb >= 22*1024*1024)) || { echo "Need 22 GiB free; found $free_kb KiB" >&2; exit 2; }
avail_kb=$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)
((avail_kb >= 12*1024*1024)) || { echo "Need 12 GiB available RAM; found $avail_kb KiB" >&2; exit 2; }
printf 'preflight_free_kib=%s available_ram_kib=%s\n' "$free_kb" "$avail_kb"
printf '%s  %s\n' ed378075699305722c539c3c3ebd05b02f6f4168c740b1aa2c2d809736e2de43 "$donor/source.tar.gz" 9ba300b61d0ce6e7ded021c8e5eaf00fa2664fae95278c66f45860efc6ccb969 "$here/live_bundle.rs" | sha256sum -c
mkdir "$work"
systemd-run --user --quiet --wait --pipe --collect -p CPUQuota=180% -p MemoryMax=8G -p MemorySwapMax=0 -p Nice=15 -p RuntimeMaxSec=2700 \
  /usr/bin/bwrap --ro-bind / / --bind "$work" "$work" --unshare-net --proc /proc --dev /dev --tmpfs /tmp --die-with-parent \
  /usr/bin/env -i PATH="$rust/bin:/usr/bin:/bin" HOME="$work" TMPDIR=/tmp CARGO_HOME="$work/cargo" CARGO_TARGET_DIR="$work/target" \
  CARGO_INCREMENTAL=0 CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=64 CARGO_PROFILE_RELEASE_DEBUG=0 \
  /bin/bash -euc '
    work=$1; donor=$2; example=$3
    p=$(sed -n "s/^0:://p" /proc/self/cgroup)
    c=/sys/fs/cgroup$p
    printf "cpu.max=%s memory.max=%s memory.swap.max=%s\n" "$(cat "$c/cpu.max")" "$(cat "$c/memory.max")" "$(cat "$c/memory.swap.max")"
    [[ $(cat "$c/memory.swap.max") = 0 && $(cat "$c/cpu.max") = "180000 100000" && $(cat "$c/memory.max") = 8589934592 ]]
    rustc -vV
    [[ $(rustc --version) == "rustc 1.100.1 "* && $(rustc -vV) == *"host: x86_64-unknown-linux-gnu"* ]]
    mkdir "$work/engine" "$CARGO_HOME"
    cp -a "$donor/cargo/registry" "$CARGO_HOME/registry"
    tar -xzf "$donor/source.tar.gz" -C "$work/engine"
    cd "$work/engine"
    printf "%s  Cargo.lock\n" 7727806ca4b7068fa8762efe2b30a6e4bde9986e142aee5b8ae6e138138eb031 | sha256sum -c
    cp "$example" crates/nsh-bundler/examples/live_bundle.rs
    cargo build --release --offline --locked --jobs 2 -p nsh-bundler --example live_bundle
    sha256sum "$CARGO_TARGET_DIR/release/examples/live_bundle"
  ' build "$work" "$donor" "$here/live_bundle.rs"
