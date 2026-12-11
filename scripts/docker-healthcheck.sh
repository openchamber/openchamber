#!/bin/sh
# The container's main process is the log follower, so it stays Up after the
# server dies. Ask the CLI which instances it can reach instead: `status` always
# exits 0, so the state field decides.
if bun /home/openchamber/packages/web/build/bin/cli.js status --json 2>/dev/null \
  | tr -d ' \t\r\n' | grep -q '"state":"running"'; then
  exit 0
fi
exit 1