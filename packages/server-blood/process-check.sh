#!/usr/bin/env bash
# Linux loopback checks for a single, already built server.
set -euo pipefail
binary=$(realpath -e "${1:?Usage: bash process-check.sh <server> [check ...]}")
[[ -f $binary && -x $binary ]] || { echo "Expected a server executable" >&2; exit 2; }
shift
cd "$(dirname "$0")"
if (($# == 0)); then set -- smoke; fi

# Give every child an offline network and a fresh profile. Preload the
# profile guard before any UI modules can cache home or settings paths.
namespace=(-Urn)
if [[ ${CHAT_WAIT:-} == retry || ${CHAT_QUOTA:-} == 1 || ${CHAT_PUSH:-} == 1 || " $* " == *" relay-wss "* || " $* " == *" pin-pages "* || " $* " == *" account "* || " $* " == *" extensions "* ]]; then namespace+=(-m); fi
exec unshare "${namespace[@]}" bash -eu -c '
  ip link set lo up
  if [[ " $* " == *" account "* ]]; then
    mount -t tmpfs -o mode=700 tmpfs /mnt
    mkdir -m 700 /mnt/account-home
  fi
  if [[ ${CHAT_QUOTA:-} == 1 || ${CHAT_PUSH:-} == 1 ]]; then
    # Keep production HTTPS, DNS and private-address checks in the path.
    # Both the test name and the trust root exist only inside this namespace.
    umask 077
    tls=$(mktemp -d /tmp/opencode/oc-chat-tls-XXXXXXXX)
    trap "rm -rf -- \"$tls\"" EXIT
    if [[ ${CHAT_QUOTA:-} == 1 ]]; then CHAT_QUOTA=$tls; fi
    if [[ ${CHAT_PUSH:-} == 1 ]]; then CHAT_PUSH=$tls; fi
    ip addr add 11.0.0.1/32 dev lo
    ip addr add 11.0.0.2/32 dev lo
    echo "127.0.0.1 localhost" > "$tls/hosts"
    echo "11.0.0.1 pass.wafer.ai" >> "$tls/hosts"
    echo "11.0.0.2 api.push.apple.com" >> "$tls/hosts"
    (
      cd "$tls"
      openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 1 -keyout ca.key -out ca.pem -subj /CN=Fixture
      openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout fixture.key -out fixture.csr -subj /CN=pass.wafer.ai
      openssl x509 -req -in fixture.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out fixture.pem -days 1 \
        -extfile <(echo "subjectAltName=DNS:pass.wafer.ai,DNS:api.push.apple.com")
      mount --bind hosts /etc/hosts
      mount --bind ca.pem /etc/ssl/certs/ca-certificates.crt
    )
  fi
  binary=$1
  shift
  c=../server-blood-checks/contracts
  run() ( source ./isolated.sh "$@" )
  for name in "$@"; do
    echo "Checking $name"
    if [[ $name == chat && -z ${OCPROCESS_TEST_BINARY:-} && $binary == */bin/openchamber-server &&
          -r ${binary%/bin/openchamber-server}/libexec/opencode-server/serve.mjs ]]; then
      OC_UI_DIST=${binary%/bin/openchamber-server}/dist run node chat.mjs "$binary"
      continue
    fi
    case "$name" in
      managed|account|credential|prompt|move|machine-move|chat|pin-pages)
        [[ ${OCPROCESS_TEST_BINARY:-} == /* && -f $OCPROCESS_TEST_BINARY &&
          ( -x $OCPROCESS_TEST_BINARY || ( $OCPROCESS_TEST_BINARY == */serve.mjs && -r $OCPROCESS_TEST_BINARY ) ) ]] ||
          { echo "Set OCPROCESS_TEST_BINARY to an absolute OpenCode executable or serve.mjs path" >&2; exit 2; } ;;
    esac
    case "$name" in
      smoke|proxy-smoke|managed) run bun "$name.ts" "$binary" ;;
      account) run bun managed.ts "$binary" --account-loopback ;;
      extensions) run bun startup.mjs "$binary" --extensions ;;
      machine-move) run node machines.mjs "$binary" --move-live ;;
      trust|startup|memory|passkey|events|children|credential|control) run bun "$name.mjs" "$binary" ;;
      relay|relay-recover) run bun events.mjs "$binary" --client "--$name" ;;
      relay-wss|pin-pages) (
        umask 077
        cert=$(mktemp -d /tmp/opencode/oc-wss-XXXXXXXX)
        trap "rm -rf -- \"$cert\"" EXIT
        openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 1 \
          -keyout "$cert/key" -out "$cert/cert" -subj /CN=Loopback -addext "subjectAltName=IP:127.0.0.1"
        mount --bind "$cert/cert" /etc/ssl/certs/ca-certificates.crt
        trap "umount /etc/ssl/certs/ca-certificates.crt; rm -rf -- \"$cert\"" EXIT
        if [[ $name == pin-pages ]]; then
          CHAT_RENDER=pin run node chat.mjs "$binary" "$cert"
        else
          run bun events.mjs "$binary" --client --relay-wss "$cert"
        fi
      ) ;;
      publication) run node browser.mjs "$binary" --publication ;;
      private-publication) run node browser.mjs "$binary" --private-publication ;;
      machine-transfer) run node machines.mjs "$binary" --transfer ;;
      admission) run bun "$c/trust.mjs" "$binary" ;;
      activity|unread|quiet) run bun --tsconfig-override "$c/tsconfig.json" "$c/$name.mjs" "$binary" ;;
      prompt) run bun --tsconfig-override "$c/tsconfig.json" prompt.mjs "$binary" ;;
      worker-drain|machines|search-feed|repo|git-index|git-budget|git-refs|git-tree|owner-fork|agents|warming|move|browser|browser-sessions|chat)
        run node "$name.mjs" "$binary" ;;
      *) echo "Unknown process check: $name" >&2; exit 2 ;;
    esac
  done
' bash "$binary" "$@"
