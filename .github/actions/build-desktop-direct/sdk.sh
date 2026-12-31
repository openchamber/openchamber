#!/usr/bin/env bash
set -euo pipefail
umask 077
case "$TARGET:$(uname -sm)" in
  darwin-*:Darwin\ arm64|win32-x64:Linux\ x86_64|win32-arm64:Linux\ x86_64) ;;
  *) exit 2 ;;
esac
pin=$(jq -ce --arg target "$TARGET" '.[$target] | objects' <<<"${SDK_PINS:?Set OPENCHAMBER_DESKTOP_SDK}")
url=$(jq -er '.url | strings | select(test("^https://[^[:space:]]+$"))' <<<"$pin")
digest() {
  jq -er --arg key "$1" '.[$key] | strings | select(test("^[a-f0-9]{64}$"))' <<<"$pin"
}
expected=$(digest sha256)
core=$(digest core_sha256)
if [[ $TARGET == darwin-* ]]; then
  native=$(digest native_sha256)
  test "$(/usr/bin/xcrun --sdk macosx --show-sdk-build-version)" = "$(jq -er .apple_sdk_build <<<"$pin")"
  echo "NATIVE_SHA256=$native" >> "$GITHUB_ENV"
elif [[ $TARGET == win32-arm64 ]] || jq -e 'has("checks_sha256")' <<<"$pin" >/dev/null; then
  checks=$(digest checks_sha256)
  arch=${TARGET#win32-}
  echo "OC_WINDOWS_${arch^^}_KIT_SHA256=$checks" >> "$GITHUB_ENV"
fi
kit="$RUNNER_TEMP/desktop-sdk"
mkdir "$kit"
curl -q -fsSL --proto '=https' --proto-redir '=https' --retry 3 -o "$kit.tar.gz" "$url"
actual=$(shasum -a 256 < "$kit.tar.gz")
[[ ${actual%% *} == "$expected" ]]
tar -xzf "$kit.tar.gz" --no-same-owner -C "$kit"
rm "$kit.tar.gz"
echo "CORE_SHA256=$core" >> "$GITHUB_ENV"
printf '%s\n' "$kit/bin" "$kit/go/bin" >> "$GITHUB_PATH"
