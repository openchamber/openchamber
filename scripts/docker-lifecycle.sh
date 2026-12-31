#!/usr/bin/env bash
# Run against local release images only. The optional second image exercises rollback.
set -euo pipefail
umask 077
legacy=false
if [[ ${1:-} == --legacy ]]; then
  legacy=true
  shift
  [[ $# == 2 ]]
fi
base=${1:?Usage: docker-lifecycle.sh IMAGE [UPDATE_IMAGE]}
update=${2:-$base}
root=$(cd "$(dirname "$0")/.." && pwd)
fixture=$(mktemp -d)
project="oc-test-$(openssl rand -hex 8)"
export OPENCHAMBER_PORT=3177 OPENCHAMBER_IMAGE="$base"
unset OPENCODE_HOST OPENCODE_SKIP_START OPENCODE_PORT OPENCHAMBER_DOCKER_OPENCODE_PASSWORD \
  OPENCHAMBER_HOST OPENCHAMBER_OPENCODE_HOSTNAME OPENCHAMBER_ENTERPRISE_MODE \
  OPENCHAMBER_ALLOW_NETWORK_ACCESS OPENCHAMBER_TUNNEL_PROVIDER OPENCHAMBER_TUNNEL_MODE \
  OPENCHAMBER_TUNNEL_HOSTNAME OPENCHAMBER_TUNNEL_TOKEN OPENCHAMBER_TUNNEL_CONFIG
export OPENCHAMBER_UI_PASSWORD
OPENCHAMBER_UI_PASSWORD=$(openssl rand -hex 32)
cp "$root/docker-compose.yml" "$fixture/"
cd "$fixture"
cat >private.yml <<EOF
services:
  openchamber:
    container_name: $project
    network_mode: none
    ports: !reset []
    extra_hosts: !reset []
    restart: "no"
EOF
compose() {
  docker compose -p "$project" -f docker-compose.yml -f private.yml "$@"
}
cleanup() {
  compose down
  rm -rf "$fixture"
}
trap cleanup EXIT
mkdir -p data/openchamber data/opencode/{share,state,config} data/ssh workspaces
# CI runners need not share the image user's UID. Keep ownership changes
# inside the disposable fixture, including cleanup of files written by Core.
if [[ $(id -u) != 1000 ]]; then
  own() {
    docker run --rm --pull never --network none --user 0:0 --entrypoint chown \
      -v "$fixture/data:/data" -v "$fixture/workspaces:/workspaces" "$base" -R "$1" /data /workspaces
  }
  trap 'compose down; own "$(id -u):$(id -g)"; rm -rf "$fixture"' EXIT
  own 1000:1000
fi

start() {
  export OPENCHAMBER_IMAGE="$1"
  compose up --pull never --force-recreate -d --wait --wait-timeout 90
  [[ $(docker inspect -f '{{.Image}}' "$project") == "$(docker image inspect -f '{{.Id}}' "$1")" ]]
}
check() {
  docker exec -i "$project" node --input-type=module - "$1" "$legacy" <<'JS'
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
const origin = `http://127.0.0.1:${process.env.OPENCHAMBER_PORT}`;
const directory = '/home/openchamber/workspaces';
const headers = {origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json',
  'x-opencode-directory': directory};
async function request(path, body) {
  const response = await fetch(origin + path, {headers, method: body ? 'POST' : 'GET',
    body: JSON.stringify(body), signal: AbortSignal.timeout(10000)});
  assert.equal(response.status, 200, path);
  if (response.headers.has('set-cookie')) headers.cookie = response.headers.get('set-cookie').split(';')[0];
  return response.json();
}
const phase = process.argv[2];
const historical = process.argv[3] === 'true' && phase !== 'recreate';
const health = await request(historical ? '/api/system/info' : '/health');
assert.equal(health.runtime, historical ? 'web' : 'blood');
const launch = historical ? health.containerInstanceId : health.serverId;
assert.ok(launch);
if (historical) {
  // The old image's healthcheck only waits for the UI listener.
  const deadline = Date.now() + 60000;
  while (!(await request('/health')).isOpenCodeReady) {
    assert.ok(Date.now() < deadline, 'Historical Core did not start');
    await delay(500);
  }
} else {
  assert.equal(health.isOpenCodeReady, true);
  assert.equal(launch, readFileSync('/tmp/openchamber-instance', 'utf8'));
}
const key = createHash('sha256').update(readFileSync('.ssh/id_ed25519.pub')).digest('hex');
const title = 'Docker lifecycle';
const state = '.config/openchamber/.docker-test';
async function createSession(title) {
  const {data} = await request('/api/session', {title, location: {directory}});
  assert.equal(data.location.directory, directory);
  assert.ok(data.id);
  return data.id;
}
if (phase === 'create') {
  await request('/auth/session', {password: process.env.OPENCHAMBER_UI_PASSWORD});
  const id = await createSession(title);
  assert.ok(headers.cookie);
  writeFileSync(state, JSON.stringify({id, key, cookie:headers.cookie, server:launch}), {mode:0o600});
} else {
  const saved = JSON.parse(readFileSync(state, 'utf8'));
  assert.notEqual(saved.server, launch);
  assert.equal(saved.key, key);
  headers.cookie = saved.cookie;
  assert.equal((await request('/auth/session')).authenticated, true);
  assert.equal((await request(`/api/session/${saved.id}`)).data.title, title);
  const added = 'Created after update';
  if (phase === 'recreate') {
    saved.added = await createSession(added);
    writeFileSync(state, JSON.stringify(saved));
  } else {
    assert.equal((await request(`/api/session/${saved.added}`)).data.title, added);
  }
}
console.log(health.runtime, health.openchamberVersion, phase);
JS
}
# A mounted file takes precedence even when it contains only Unicode whitespace.
printf '\302\240\n' >blank
chmod 444 blank
status=0
timeout 20 docker run --rm --pull never --network none -e OPENCHAMBER_UI_PASSWORD \
  -e OPENCHAMBER_UI_PASSWORD_FILE=/blank -v "$fixture/blank:/blank:ro" "$update" || status=$?
[[ $status == 78 ]]
start "$base"
check create
start "$update"
check recreate
docker exec "$project" less --version >/dev/null
probe=$(docker inspect -f '{{index .Config.Healthcheck.Test 1}}' "$project")
docker exec "$project" sh -c "$probe"
docker exec "$project" sh -c 'echo stale > /tmp/openchamber-instance'
if docker exec "$project" sh -c "$probe"; then
  echo 'The healthcheck accepted a different launch ID.' >&2
  exit 1
fi
if [[ $update != "$base" ]]; then
  start "$base"
  check rollback
fi
