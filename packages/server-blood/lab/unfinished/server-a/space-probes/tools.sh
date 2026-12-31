#!/bin/bash
# Build a tools tree as main's filler does, then serve from it under the space restrictions.
set -uo pipefail
img=node:24-trixie; t=${TOOLS:?Folder for the built tools tree}; pair=${PACKAGE:?Folder where the packed openchamber package is installed}
if [ ! -e $t/ok ]; then
  mkdir -p $t; cp -a $pair/node_modules $t/ 2>/dev/null
  echo '{"name":"t","private":true}' > $t/package.json
  docker network create --label spaces-probe=probe spaces-probe-npm >/dev/null
  docker run --rm --label spaces-probe=probe --network spaces-probe-npm --user 1000:1000 -e HOME=/tmp -v $t:/t $img sh -c \
    'mkdir /tmp/x && cd /tmp/x && echo "{\"private\":true}" > package.json && npm install --ignore-scripts --no-audit --no-fund @opencode/cli@2.6.7 @opencode/plugin@2.6.7 2>&1 | tail -3 && (cd node_modules/@opencode/cli && node postinstall.mjs) && cp -a node_modules/. /t/node_modules/' && touch $t/ok
  docker network rm spaces-probe-npm >/dev/null
fi
ls -la $t/node_modules/.bin | grep -E 'open'
n=spaces-probe-full-$$
docker volume create --label spaces-probe=probe $n-work >/dev/null; docker volume create --label spaces-probe=probe $n-home >/dev/null
trap 'docker rm -f $n >/dev/null 2>&1; docker volume rm $n-work $n-home >/dev/null 2>&1' EXIT
docker run --rm --network none --user 0:0 -v $n-work:/spaces/aaaaaaaaaaaa -v $n-home:/home/space $img chown 1000:1000 /spaces/aaaaaaaaaaaa /home/space
docker run -d --name $n --label spaces-probe=probe --init --user 1000:1000 --read-only --tmpfs /tmp:rw,exec,nosuid,size=256m \
  --security-opt no-new-privileges --cap-drop ALL --pids-limit 512 --memory 4294967296 --memory-swap 4294967296 --shm-size 64m \
  --network none -v $n-work:/spaces/aaaaaaaaaaaa -v $n-home:/home/space -v $t:/opt/openchamber-tools:ro \
  -e HOME=/home/space -e PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/opt/openchamber-tools/node_modules/.bin \
  -e OPENCODE_DISABLE_MODELS_FETCH=1 -e OPENCODE_DISABLE_AUTOUPDATE=1 -e OPENCHAMBER_RELAY_HOST=off \
  -e OPENCHAMBER_UI_PASSWORD=fake-space-token-0123456789-0123456789-abc \
  $img /bin/sh -c 'cd /spaces/aaaaaaaaaaaa; OPENCODE_BINARY=/opt/openchamber-tools/node_modules/.bin/opencode; export OPENCODE_BINARY; exec openchamber serve --foreground --host 127.0.0.1 --port 27600' >/dev/null
for i in $(seq 1 60); do sleep 1; o=$(docker exec $n curl -s -m 3 http://127.0.0.1:27600/health 2>/dev/null); [[ $o == *'"isOpenCodeReady":true'* ]] && break; done
echo "full: ${i}s ${o:0:260}"; docker logs $n 2>&1 | tail -6
docker exec $n sh -c 'mkdir -p /spaces/aaaaaaaaaaaa/proj; cd /spaces/aaaaaaaaaaaa/proj; git init -q; echo hi > a; B=http://127.0.0.1:27600; O="-H origin:$B -H sec-fetch-site:same-origin"
curl -s -m 5 -c /tmp/c $O -H "content-type: application/json" -d "{\"password\":\"fake-space-token-0123456789-0123456789-abc\"}" -w " login %{http_code}\n" $B/auth/session
D=/spaces/aaaaaaaaaaaa/proj
for p in "/api/session?limit=5" "/api/session?directory=$D" "/api/fs/list?path=$D&directory=$D" "/api/git/status?directory=$D" "/api/openchamber/spaces/switch" "/api/openchamber/space-task-title" "/api/info" "/api/provider?directory=$D"; do printf "%s " "$p"; curl -s -m 8 $O -b /tmp/c -o /tmp/o -w "%{http_code} " "$B$p"; head -c 170 /tmp/o; echo; done
printf "create session: "; curl -s -m 10 $O -b /tmp/c -H "content-type: application/json" -d "{\"location\":{\"directory\":\"$D\"}}" -w " %{http_code}\n" $B/api/session | cut -c1-300' 2>&1
