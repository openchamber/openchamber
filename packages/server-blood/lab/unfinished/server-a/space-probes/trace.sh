#!/bin/bash
# Show what the package's OpenCode child says and which call fails first.
set -uo pipefail
img=node:24-trixie; tree=$1; n=spaces-probe-trace-$$
docker run -d --name $n --label spaces-probe=probe --init --user 1000:1000 --network none \
  --tmpfs /spaces/aaaaaaaaaaaa:rw,exec,uid=1000,gid=1000 --tmpfs /home/space:rw,exec,uid=1000,gid=1000,mode=700 \
  -v "$tree":/opt/openchamber-tools:ro -e HOME=/home/space \
  -e PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/opt/openchamber-tools/node_modules/.bin \
  -e OPENCHAMBER_UI_PASSWORD=fake-space-token-0123456789-0123456789-abc $img sleep 120 >/dev/null
docker exec $n sh -c 'cd /spaces/aaaaaaaaaaaa; openchamber serve --foreground --host 127.0.0.1 --port 27600; echo "exit $?"; find /home/space /tmp -type f | head -40; find /home/space -name "*.log" -size +0 | while read f; do echo "--- $f"; tail -15 "$f"; done' 2>&1 | tail -70
echo "== core alone"
docker exec $n sh -c 'c=/opt/openchamber-tools/node_modules/@openchamber/web-linux-x64/libexec; ls $c $c/opencode-server | head -40; ls -ld $c /opt/openchamber-tools; id' 2>&1
docker rm -f $n >/dev/null
