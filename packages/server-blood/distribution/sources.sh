#!/bin/bash
# Distribution only. Each installed source file comes from one complete module.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(realpath -e "$1")
# Blood's own TLS and ciphers are not audited. TLS and everything about a secret goes
# through AWS-LC in domains/octls and domains/occrypt. Digests that only name a file,
# a cache entry or a revision may stay.
unaudited=$(grep -rnoE --include='*.blood' --exclude-dir=.blood '(tls|crypto)\.Unaudited|std\.crypto\.[A-Za-z0-9_]+|std\.hash\.blake3_(keyed|derive)[a-z_]*' \
  server domains integration distribution/{standalone,windows,macos,npm} |
  grep -vE ':std\.crypto\.(sha256|sha1|Sha256|Sha1|Wipe|SipKey)$|^domains/http/form' || true)
if [[ -n $unaudited ]]; then
  printf 'Use domains/octls or domains/occrypt here:\n%s\n' "$unaudited" >&2
  exit 1
fi
[[ ! -e $work/server && ! -e $work/domains && ! -e $work/integration ]]
inputs=(server domains integration/{linux-floor.h,darwin-channel/local.h,darwin-process/process.h,isolation-source,profile-handoff/ochandoff,trackers/octrackers,trackers/octrackerhost,linear/oclinear})
exclude=(--exclude=.blood --exclude=node_modules --exclude=__pycache__)
case "$2" in
  account)
    inputs+=(integration/{account-native/owner.h,launch-proof/{identity,managed}.h,managed-unlock/endpoint.h,trusted-launch/owner.h}
      integration/{profile-handoff/{*.h,supervisor.c,policy-*.c,guard,build-guard.sh,build-managed.sh},policy-owner/*.c}
      integration/{core-native/{native,build.sh,load.cjs,core-chunks.sha256},core-independent/registration.go,native-delivery/delivery.go})
    ;;
  standalone)
    # Integration tests exercise the paired server and live in the checkout.
    exclude+=('--exclude=*_tests.blood' --anchored --exclude-from=distribution/account-files.txt)
    if [[ ${3:-} == darwin ]]; then exclude+=(--exclude=server/automation_vm.c); fi
    ;;
  *) exit 2 ;;
esac
tar "${exclude[@]}" -cf - "${inputs[@]}" | tar -xf - -C "$work"
if [[ $2 == standalone ]]; then
  (cd distribution/standalone && find . ! -type d -print0) | while IFS= read -r -d '' name; do
    # Check the checkout too: an exclusion must never authorize an override.
    [[ ! -L distribution/standalone/$name && ! -e $name && ! -L $name && ! -e $work/$name && ! -L $work/$name ]] ||
      { echo "Standalone source collision: $name" >&2; exit 1; }
  done
  cp -R distribution/standalone/. "$work/"
  if [[ ${3:-} == darwin ]]; then
    cp distribution/macos/overlay/server/{automation_vm.c,clone_darwin.h,darwin_code.h,tunnel_guard.h} "$work/server/"
  fi
fi
