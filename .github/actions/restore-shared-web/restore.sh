#!/usr/bin/env bash
set -euo pipefail

artifact_dir=$1
expected_digest=$2
source_sha=$(git rev-parse HEAD)
web_version=$(node -p "require('./packages/web/package.json').version")

if [[ $(tr -d '\r\n' < "$artifact_dir/source") != "$source_sha" ]]; then
  echo "Shared web artifact does not match checkout $source_sha" >&2
  exit 1
fi
if [[ $(tr -d '\r\n' < "$artifact_dir/version") != "$web_version" ]]; then
  echo "Shared web artifact does not match web version $web_version" >&2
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

rm -rf packages/web/build/server packages/web/build/bin packages/web/dist
# GNU tar treats a Windows drive letter in the archive path as a remote host.
tar -xf - < "$artifact_dir/web.tar"
for file in packages/web/dist/{index,mobile}.html packages/web/build/server/index.js packages/web/build/bin/cli.js; do
  if [[ ! -s "$file" ]]; then
    echo "Shared web artifact is missing $file" >&2
    exit 1
  fi
done
