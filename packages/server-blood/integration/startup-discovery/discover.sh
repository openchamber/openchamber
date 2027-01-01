# The server chooses the OpenCode program itself: the pinned one, the one of the
# settings, the environment, the bundled one, then a search. Supervised, explicit
# and external launches stay with their owners.
if [ -n "${OPENCHAMBER_LOCAL_DIRECTORY:-}" ] && [ -n "${OPENCHAMBER_LOCAL_PROFILE:-}${OPENCHAMBER_LOCAL_PERSISTENT:-}" ] &&
   [ -n "${OPENCHAMBER_LOCAL_TOKEN:-}" ] && [ "${#OPENCHAMBER_LOCAL_TOKEN}" -ge 32 ] &&
   [ -z "${OPENCHAMBER_HANDOFF+x}${OPENCHAMBER_LOCAL_OPENCODE_BINARY+x}" ] &&
   [ -z "${OPENCHAMBER_LOCAL_OPENCODE_PORT+x}${OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION+x}" ] &&
   [ -z "${OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE+x}${OPENCHAMBER_LOCAL_GIT_EMPTY_SESSIONS+x}" ]; then
  export OPENCHAMBER_LOCAL_OPENCODE_DISCOVER=1
  if [ -z "${OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR:-}" ] && [ -f "$base/libexec/opencode-server/serve.mjs" ]; then
    export OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR="$base/libexec/opencode-server"
  fi
fi
