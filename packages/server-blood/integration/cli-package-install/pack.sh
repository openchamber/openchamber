#!/usr/bin/env bash
# Input is a trusted standalone Linux OFF tree. Only write a private archive.
set -euo pipefail
umask 077
here=$(realpath "$(dirname "$0")")
source=$(realpath -e "${1:?unpacked OFF}")
version=${2:?release version}
output=$(realpath -m "${3:?new archive path}")
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+(-canary\.[0-9]+\.[0-9]+)?$ ]]
[[ ! -e $output && ! -L $output ]]
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
cp -a --reflink=auto "$source" package
cd package
[[ -x bin/openchamber-server && -x libexec/npm-owner && -x libexec/server ]]
[[ ! -e package.json ]]
sha256sum --strict --quiet -c SHA256SUMS
bash "$here/../cli-native-package/add.sh" .
cat > package.json <<EOF
{
  "name": "@openchamber/native",
  "version": "$version",
  "private": true,
  "os": ["linux"],
  "cpu": ["x64"],
  "bin": {"openchamber": "bin/openchamber", "openchamber-native": "bin/openchamber-native"}
}
EOF
sha256sum package.json >> SHA256SUMS
cd ..
tar cf - package | gzip -1 > release.tgz
mv -T release.tgz "$output"
sha256sum "$output"
