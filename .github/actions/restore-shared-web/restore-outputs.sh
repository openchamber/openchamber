#!/usr/bin/env bash
set -euo pipefail

artifact_dir=$1
expected_digest=$2
source_sha=${3:?expected source revision}
runtime=web
manifest=./packages/web/package.json
if [[ ${OPENCHAMBER_RUNTIME:-} == blood || ! -f $manifest ]]; then
  runtime=blood
  manifest=./package.json
fi
version=$(node -p 'require(process.argv[1]).version' "$manifest")

if [[ $(tr -d '\r\n' < "$artifact_dir/source") != "$source_sha" ]]; then
  echo "Shared web artifact does not match checkout $source_sha" >&2
  exit 1
fi
if [[ $(tr -d '\r\n' < "$artifact_dir/version") != "$version" ]]; then
  echo "Shared web artifact does not match $runtime version $version" >&2
  exit 1
fi
node --input-type=module - "$artifact_dir" "$expected_digest" <<'NODE'
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import path from 'node:path';

const [artifactDir, expected] = process.argv.slice(2);
const [recorded] = readFileSync(path.join(artifactDir, 'web.sha256'), 'utf8').trim().split(/\s+/);
if (!/^[0-9a-f]{64}$/.test(expected) || recorded !== expected) {
  console.error('Shared web artifact digest does not match the producer output');
  process.exit(1);
}
const hash = createHash('sha256');
for await (const chunk of createReadStream(path.join(artifactDir, 'web.tar'))) hash.update(chunk);
if (hash.digest('hex') !== expected) {
  console.error('Shared web artifact checksum mismatch');
  process.exitCode = 1;
}
NODE

stage=$(mktemp -d .shared-assets.XXXXXXXX)
trap 'rm -rf "$stage"' EXIT
# GNU tar treats a Windows drive letter in the archive path as a remote host.
tar -xf - -C "$stage" < "$artifact_dir/web.tar"
if [[ $runtime == blood ]]; then
  files=(dist/{index,mobile,mini-chat}.html dist/{sw.js,share-document.js} ui-dist.sha256)
  outputs=(dist ui-dist.sha256)
else
  files=(packages/web/dist/{index,mobile}.html packages/web/build/server/index.js packages/web/build/bin/cli.js)
  outputs=(packages/web/build/server packages/web/build/bin packages/web/dist)
fi
for file in "${files[@]}"; do
  if [[ ! -s "$stage/$file" ]]; then
    echo "Shared web artifact is missing $file" >&2
    exit 1
  fi
done
if [[ $runtime == blood ]]; then
  # The producer digest covers the tar including its manifest. Check every
  # extracted file before replacing the previous UI.
  node --input-type=module - "$stage" <<'NODE'
import { checkBloodArtifact } from './scripts/blood-release-pair.mjs';
checkBloodArtifact(process.argv[2]);
NODE
else
  mkdir -p packages/web/build
fi
for output in "${outputs[@]}"; do
  rm -rf "$output"
  mv "$stage/$output" "$output"
done
