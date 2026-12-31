# The launcher sets machine_policy after npm owner selection. Blood validates
# the profile and project trust before starting the selected executable.
discover_opencode() {
  for candidate in "${OPENCODE_BINARY:-}" "${OPENCODE_PATH:-}" \
    "${OPENCHAMBER_OPENCODE_PATH:-}" "${OPENCHAMBER_OPENCODE_BIN:-}"; do
    case "$candidate" in
      /*) if [ -f "$candidate" ] && [ -x "$candidate" ]; then
            export OPENCHAMBER_LOCAL_OPENCODE_BINARY="$candidate"
            return
          fi ;;
    esac
  done
  if [ -f "$base/libexec/opencode-server/serve.mjs" ]; then
    export OPENCHAMBER_LOCAL_OPENCODE_BINARY="$base/libexec/opencode-server/serve.mjs"
    return
  fi
  # Never search the project via an empty or relative PATH component.
  remaining=${PATH:-}:
  while [ -n "$remaining" ]; do
    dir=${remaining%%:*}
    remaining=${remaining#*:}
    case "$dir" in
      /*) if [ -f "$dir/opencode" ] && [ -x "$dir/opencode" ]; then
            export OPENCHAMBER_LOCAL_OPENCODE_BINARY="$dir/opencode"
            return
          fi ;;
    esac
  done
}

# Leave supervised, explicit and external launches to their owners. Machine
# policy may pin a CLI, so never select a PATH fallback under a policy file.
if [ -n "${OPENCHAMBER_LOCAL_DIRECTORY:-}" ] && [ -n "${OPENCHAMBER_LOCAL_PROFILE:-}${OPENCHAMBER_LOCAL_PERSISTENT:-}" ] &&
   [ -n "${OPENCHAMBER_LOCAL_TOKEN:-}" ] && [ "${#OPENCHAMBER_LOCAL_TOKEN}" -ge 32 ] &&
   [ -z "${OPENCHAMBER_HANDOFF+x}${OPENCHAMBER_LOCAL_OPENCODE_BINARY+x}" ] &&
   [ -z "${OPENCHAMBER_LOCAL_OPENCODE_PORT+x}${OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION+x}" ] &&
   [ -z "${OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE+x}${OPENCHAMBER_LOCAL_GIT_EMPTY_SESSIONS+x}" ] &&
   [ ! -e "$machine_policy" ] && [ ! -L "$machine_policy" ]; then
  discover_opencode
fi
