#!/usr/bin/env sh
set -eu

HOME="/home/openchamber"

OPENCODE_CONFIG_DIR="${OPENCODE_CONFIG_DIR:-${HOME}/.config/opencode}"
export OPENCODE_CONFIG_DIR

SSH_DIR="${HOME}/.ssh"
SSH_PRIVATE_KEY_PATH="${SSH_DIR}/id_ed25519"
SSH_PUBLIC_KEY_PATH="${SSH_PRIVATE_KEY_PATH}.pub"

mkdir -p "${SSH_DIR}"
if ! chmod 700 "${SSH_DIR}" 2>/dev/null; then
  echo "[entrypoint] warning: cannot chmod ${SSH_DIR}, continuing with existing permissions"
fi

if [ ! -f "${SSH_PRIVATE_KEY_PATH}" ] || [ ! -f "${SSH_PUBLIC_KEY_PATH}" ]; then
  if [ ! -w "${SSH_DIR}" ]; then
    echo "[entrypoint] warning: ssh key missing and ${SSH_DIR} is not writable, continuing without SSH key" >&2
  else
    echo "[entrypoint] generating SSH key..."
    if ! ssh-keygen -t ed25519 -N "" -f "${SSH_PRIVATE_KEY_PATH}" >/dev/null 2>&1; then
      echo "[entrypoint] warning: failed to generate SSH key, continuing without SSH key" >&2
    fi
  fi
fi

if ! chmod 600 "${SSH_PRIVATE_KEY_PATH}" 2>/dev/null; then
  echo "[entrypoint] warning: cannot chmod ${SSH_PRIVATE_KEY_PATH}, continuing"
fi

if ! chmod 644 "${SSH_PUBLIC_KEY_PATH}" 2>/dev/null; then
  echo "[entrypoint] warning: cannot chmod ${SSH_PUBLIC_KEY_PATH}, continuing"
fi

if [ -f "${SSH_PUBLIC_KEY_PATH}" ]; then
  echo "[entrypoint] SSH public key:"
  cat "${SSH_PUBLIC_KEY_PATH}"
fi

# The server reads mounted credentials. Only forward the legacy env alias.
if [ -z "${OPENCHAMBER_UI_PASSWORD:-}" ] && [ "${UI_PASSWORD+x}" = x ]; then
  OPENCHAMBER_UI_PASSWORD="$UI_PASSWORD"
  export OPENCHAMBER_UI_PASSWORD
fi

if [ "${OPENCHAMBER_UI_PASSWORD_FILE+x}" != x ] && [ -n "${OPENCHAMBER_UI_PASSWORD:-}" ]; then
  echo "[entrypoint] UI password set, enabling authentication"
fi

# Docker containers need to listen on all interfaces for port mapping to work.
OPENCHAMBER_HOST="${OPENCHAMBER_HOST:-0.0.0.0}"
export OPENCHAMBER_HOST

echo "[entrypoint] starting..."

OPENCHAMBER_DOCKER_HEALTH_TARGET="${HOME}/.openchamber-container-server"
export OPENCHAMBER_DOCKER_HEALTH_TARGET
rm -f "$OPENCHAMBER_DOCKER_HEALTH_TARGET"
if [ "$#" -gt 0 ]; then
  exec "$@"
fi

# Only this shell receives the container's stop signal, and the kernel kills
# every other process as soon as it exits. It passes the signal to the server
# and waits, so the server can save its state and stop OpenCode.
stop_server() {
  trap '' TERM INT
  # `openchamber restart` replaces the server and records the new PID here.
  pid_file="${OPENCHAMBER_DATA_DIR:-${HOME}/.config/openchamber}/run/openchamber-${port}.pid"
  if [ -r "$pid_file" ]; then
    read -r server_pid < "$pid_file" || true
  fi
  if [ -n "$server_pid" ] && kill -TERM "$server_pid" 2>/dev/null; then
    while kill -0 "$server_pid" 2>/dev/null; do
      sleep 0.1
    done
    # The log follower reads the file every 0.4 s.
    sleep 0.5
  fi
  kill "$logs_pid" 2>/dev/null || true
  exit 0
}

stop_requested=
trap 'stop_requested=1' TERM INT

set -- bun packages/web/build/bin/cli.js
if [ -n "${OPENCHAMBER_PORT:-}" ]; then
  set -- "$@" --port "$OPENCHAMBER_PORT"
fi

if startup=$("$@" --json); then
  server=$(printf '%s\n' "$startup" | node -e '
    const { port, pid, messages } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    for (const { message } of messages) console.error(message);
    console.log(`${port} ${pid ?? ""}`);
  ')
  port=${server%% *}
  server_pid=${server#* }
else
  status=$?
  printf '%s\n' "$startup" >&2
  exit "$status"
fi

bun packages/web/build/bin/cli.js logs --port "$port" &
logs_pid=$!
trap stop_server TERM INT
if [ -n "$stop_requested" ]; then
  stop_server
fi
wait "$logs_pid"
