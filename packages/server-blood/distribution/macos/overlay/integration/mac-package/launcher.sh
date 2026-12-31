#!/bin/sh
set -eu
case "$0" in */*) bindir=${0%/*} ;; *) bindir=. ;; esac
base=$(CDPATH= cd -P -- "$bindir/.." && pwd -P)
# Perl reports an unknown locale on stderr, where the owner reads one line.
(cd "$base" && LC_ALL=C /usr/bin/shasum -a 256 -c SHA256SUMS >/dev/null)
(cd "$base/data" && LC_ALL=C /usr/bin/shasum -a 256 -c SHA256SUMS >/dev/null)
read -r version < "$base/libexec/version"
export OPENCHAMBER_VERSION="${OPENCHAMBER_VERSION:-$version}"
# The bundled OpenSSL would otherwise read a configuration from its build host.
export OPENSSL_CONF=/dev/null
unset DYLD_LIBRARY_PATH DYLD_INSERT_LIBRARIES DYLD_FRAMEWORK_PATH
# An npm release belongs to its owner, which checks and starts this script
# again as its child.
if [ -z "${OPENCHAMBER_UPDATE_OWNER:-}" ] && [ -z "${OPENCHAMBER_HANDOFF:-}" ]; then
  case "$base" in
    */release-*/lib/node_modules/@openchamber/native)
      if [ -f "$base/../../../../../owner.json" ]; then
        exec "$base/libexec/npm-owner" "$base" "$@"
      fi
      ;;
  esac
fi
machine_policy='/Library/Application Support/OpenChamber/policy.json'
. "$base/libexec/discover.sh"
exec "$base/libexec/server" "$@"
