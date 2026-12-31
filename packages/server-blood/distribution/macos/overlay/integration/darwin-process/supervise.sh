#!/bin/bash
# Real supervisor, lease and registry with an inert Core and writer. Run from
# packages/server-blood in a disposable VM or a private namespace.
set -euo pipefail
umask 077
# A first launch of new code can take seconds on macOS. The product allows 30.
limit=10
[[ -f integration/profile-handoff/supervisor.c && $PWD =~ ^/[a-zA-Z0-9._/-]+$ ]]
case $(uname -s) in
  Darwin)
    tmp=/private/tmp/opencode
    guard=integration/darwin-process/noexec.c
    shared=(-dynamiclib) unguarded=("-DOC_UNGUARDED=$limit") libs=()
    registry=(-include integration/darwin-process/registry.h) ;;
  Linux)
    tmp=/tmp/opencode
    guard=live-noexec.c.in
    shared=(-shared -fPIC) unguarded=() libs=(-ldl)
    registry=() ;;
  *) exit 2 ;;
esac
mkdir -p "$tmp"
work=$(mktemp -d "$tmp/supervise.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cc=(clang -std=gnu11 -O2 -Wall -Wextra -Werror -Wno-string-concatenation)
test=integration/darwin-process/supervise.c
"${cc[@]}" "${shared[@]}" -x c "$guard" -o "$work/noexec"
"${cc[@]}" -DROLE_CORE "-DOC_NOEXEC=\"$work/noexec\"" "$test" ${libs[@]+"${libs[@]}"} -o "$work/core"
"${cc[@]}" -DROLE_NATIVE "$test" integration/profile-handoff/ochandoff/lease.c -o "$work/native"
"${cc[@]}" "$test" -o "$work/controller"
managed=("${cc[@]}" ${unguarded[@]+"${unguarded[@]}"} -Idomains/ocruntimebinding
    -DOC_MANAGED_OWNER -DOC_TRUSTED_LAUNCH -DOC_LAUNCH_PROOF -DOC_MANAGED_UNLOCK -DOC_MANAGED_DELIVERY
    -DOC_PAIRED_CORE -DOC_PROMPT_OWNER "-DOC_BUN=\"$work/core\"" "-DOC_RUNTIME=\"inert\"" "-DOC_NATIVE=\"$work/native\"")
"${managed[@]}" ${registry[@]+"${registry[@]}"} -c domains/ocruntimebinding/registry.c -o "$work/registry.o"
"${managed[@]}" integration/profile-handoff/{supervisor,policy-writer,policy-channel}.c \
    integration/policy-owner/policy-owner.c "$work/registry.o" -lsqlite3 -o "$work/managed"
"$work/controller" "$work/managed" "$limit"
echo "$(uname -sm): supervision passed"
