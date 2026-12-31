#!/bin/bash
# Which space restriction stops the package's OpenCode from starting?
set -uo pipefail
img=node:24-trixie
tree=$1
try() {
  local label=$1; shift
  local n=spaces-probe-relax-$$
  docker volume create --label spaces-probe=probe $n-work >/dev/null; docker volume create --label spaces-probe=probe $n-home >/dev/null
  docker run --rm --network none --user 0:0 -v $n-work:/spaces/aaaaaaaaaaaa -v $n-home:/home/space $img chown 1000:1000 /spaces/aaaaaaaaaaaa /home/space
  docker run -d --name $n --label spaces-probe=probe --init --user 1000:1000 \
    -v $n-work:/spaces/aaaaaaaaaaaa -v $n-home:/home/space -v "$tree":/opt/openchamber-tools:ro \
    -e HOME=/home/space -e PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/opt/openchamber-tools/node_modules/.bin \
    -e OPENCODE_DISABLE_MODELS_FETCH=1 -e OPENCODE_DISABLE_AUTOUPDATE=1 -e OPENCHAMBER_RELAY_HOST=off \
    -e OPENCHAMBER_UI_PASSWORD=fake-space-token-0123456789-0123456789-abc "$@" \
    $img /bin/sh -c "cd /spaces/aaaaaaaaaaaa; exec openchamber serve --foreground --host 127.0.0.1 --port 27600" >/dev/null
  local out= i
  for i in $(seq 1 30); do
    sleep 1; [ "$(docker inspect -f '{{.State.Running}}' $n)" = true ] || break
    out=$(docker exec $n curl -s -m 3 http://127.0.0.1:27600/health 2>/dev/null)
    [[ $out == *'"isOpenCodeReady":true'* ]] && break
  done
  echo "[$label] ${i}s running=$(docker inspect -f '{{.State.Running}}' $n) ready=$([[ $out == *'"isOpenCodeReady":true'* ]] && echo yes || echo no) :: $(docker logs $n 2>&1 | tail -2 | tr '\n' ' ')"
  if [ -n "${KEEP:-}" ]; then docker logs $n 2>&1 | tail -30; fi
  docker rm -f $n >/dev/null; docker volume rm $n-work $n-home >/dev/null
}
ro="--read-only --tmpfs /tmp:rw,exec,nosuid,size=256m"
sec="--security-opt no-new-privileges --cap-drop ALL"
mem="--pids-limit 512 --memory 4294967296 --memory-swap 4294967296 --shm-size 64m"
try none
try network-none --network none
try readonly $ro
try caps $sec
try limits $mem
try all $ro $sec $mem --network none
