#!/bin/bash
# Does the installed npm package serve inside a space-shaped container?
set -uo pipefail
img=node@sha256:3d27e5c11e5786e309ec3e03f93ae536eb36e6e5eb3714d5eb3300a36157add0
tree=$1; flags=${2:-}; dir=${3:-/spaces/aaaaaaaaaaaa}
n=spaces-probe-inner-$$
docker volume create --label spaces-probe=probe $n-work >/dev/null
docker volume create --label spaces-probe=probe $n-home >/dev/null
trap 'docker rm -f $n >/dev/null 2>&1; docker volume rm $n-work $n-home >/dev/null 2>&1' EXIT
docker run --rm --network none --user 0:0 -v $n-work:/spaces/aaaaaaaaaaaa -v $n-home:/home/space $img chown 1000:1000 /spaces/aaaaaaaaaaaa /home/space
docker run -d --name $n --label spaces-probe=probe --init --user 1000:1000 --read-only --tmpfs /tmp:rw,exec,nosuid,size=256m \
  --security-opt no-new-privileges --cap-drop ALL --pids-limit 512 --memory 4294967296 --memory-swap 4294967296 --shm-size 64m \
  --network none -v $n-work:/spaces/aaaaaaaaaaaa -v $n-home:/home/space -v "$tree":/opt/openchamber-tools:ro \
  -e HOME=/home/space -e PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/opt/openchamber-tools/node_modules/.bin \
  -e OPENCODE_DISABLE_MODELS_FETCH=1 -e OPENCODE_DISABLE_AUTOUPDATE=1 -e OPENCHAMBER_RELAY_HOST=off \
  -e OPENCHAMBER_UI_PASSWORD=fake-space-token-0123456789-0123456789-abc \
  $img /bin/sh -c "cd $dir; exec openchamber serve --foreground $flags --host 127.0.0.1 --port 27600" >/dev/null
for i in $(seq 1 40); do
  sleep 1
  out=$(docker exec $n curl -s -m 3 http://127.0.0.1:27600/health 2>/dev/null) && [[ $out == *'"isOpenCodeReady":true'* ]] && break
done
echo "after ${i}s health: ${out:0:300}"
docker logs $n 2>&1 | tail -15
docker exec $n sh -c 'curl -s -m 5 -c /tmp/c -H "content-type: application/json" -H "origin: http://127.0.0.1:27600" -H "sec-fetch-site: same-origin" -d "{\"password\":\"fake-space-token-0123456789-0123456789-abc\"}" -w " %{http_code}\n" http://127.0.0.1:27600/auth/session; mkdir -p /spaces/aaaaaaaaaaaa/proj; for p in /api/session?limit=5 "/api/session?directory=/spaces/aaaaaaaaaaaa/proj" "/api/fs/list?path=/spaces/aaaaaaaaaaaa/proj&directory=/spaces/aaaaaaaaaaaa/proj" "/api/git/status?directory=/spaces/aaaaaaaaaaaa/proj" /api/openchamber/spaces/switch /api/openchamber/space-task-title; do curl -s -m 8 -b /tmp/c -o /tmp/o -w "$p %{http_code} " "http://127.0.0.1:27600$p"; head -c 160 /tmp/o; echo; done' 2>&1
