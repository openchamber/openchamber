# Build the direct Linux release with its bundled OpenCode server and UI.
# docker build -f Dockerfile --build-arg BLOOD_ARCHIVE=direct.tar.gz \
#   --build-arg BLOOD_SHA256=<release-sha256> -t openchamber:blood /path/to/archive-directory
# See docker-compose.yml for profile permissions and local port publishing.
ARG NODE_IMAGE=node:24-trixie
ARG BUN_IMAGE=oven/bun:1.5.0
ARG LESS_SOURCE=${TARGETARCH}
ARG CLOUDFLARED_IMAGE=cloudflare/cloudflared@sha256:6d91c121b803126f7a5344005d17a9324788fc09d305b6e2560ec6040a7ae283
FROM scratch AS less-amd64
ADD https://deb.debian.org/debian/pool/main/l/less/less_668-1_amd64.deb /less.deb
FROM scratch AS less-arm64
ADD https://deb.debian.org/debian/pool/main/l/less/less_668-1_arm64.deb /less.deb
# Offline builds can put the same Debian package next to the direct archive
# as less.deb and select it with --build-arg LESS_SOURCE=local.
FROM scratch AS less-local
COPY less.deb /less.deb
FROM less-${LESS_SOURCE} AS pager
FROM ${CLOUDFLARED_IMAGE} AS tunnel
FROM ${BUN_IMAGE} AS bun
FROM ${NODE_IMAGE}
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
COPY --from=tunnel /usr/local/bin/cloudflared /usr/local/bin/cloudflared
ARG BLOOD_ARCHIVE
ARG BLOOD_SHA256
ARG TARGETARCH
RUN --mount=from=pager,source=/less.deb,target=/tmp/less.deb \
    case "$TARGETARCH" in \
      amd64) digest=ba3c216e68298a2d375d4e386baa935e245f0f23ddb74502b12582f8de061d4f ;; \
      arm64) digest=dbce2dd7c649fc7a4273f173c8260fc595b05c56cc2ea859298fbb96d6749fed ;; \
      *) exit 1 ;; \
    esac \
    && echo "$digest  /tmp/less.deb" | sha256sum --strict -c - \
    && dpkg -i /tmp/less.deb && less --version
# The Linux process owner launches the bundled Core by absolute path.
RUN if [ ! -x /usr/bin/node ]; then ln -s "$(command -v node)" /usr/bin/node; fi \
    && ln -s bun /usr/local/bin/bunx \
    && bun --version \
    && /usr/bin/node --version
WORKDIR /opt/openchamber
RUN --mount=type=bind,source=${BLOOD_ARCHIVE},target=/tmp/release.tar.gz \
    test "${#BLOOD_SHA256}" = 64 \
    && test -z "$(printf %s "$BLOOD_SHA256" | tr -d 'a-f0-9')" \
    && printf '%s  /tmp/release.tar.gz\n' "$BLOOD_SHA256" | sha256sum --strict -c - \
    && tar -xzf /tmp/release.tar.gz --no-same-owner \
    && sha256sum --strict --quiet -c SHA256SUMS \
    && if [ -f ACCOUNT.sha256 ]; then sha256sum --strict --quiet -c ACCOUNT.sha256; fi \
    && test -x bin/openchamber-server && test -x libexec/server && test -s dist/index.html \
    && sha256sum --strict --quiet -c ui-server.sha256 \
    && test -s libexec/opencode-server/serve.mjs \
    && test ! -e packages/web \
    && LD_LIBRARY_PATH="$PWD/lib" ldd libexec/server > /tmp/server-libs 2>&1 \
    && ! grep 'not found' /tmp/server-libs \
    && chown -R 1000:1000 /opt/openchamber

COPY <<'SH' /usr/local/bin/start-blood
#!/bin/sh
set -eu
umask 077
rm -f /tmp/openchamber-instance
if [ "$#" -gt 0 ]; then exec "$@"; fi
export OPENCHAMBER_DOCKER=1
if [ -n "${OPENCODE_HOST:-}" ] || [ "${OPENCODE_SKIP_START:-}" = true ] || [ "${OPENCHAMBER_SKIP_OPENCODE_START:-}" = true ]; then
    # Explicit selection disables bundled executable discovery.
    export OPENCHAMBER_LOCAL_OPENCODE_BINARY=''
elif [ -e /opt/opencode-cli ]; then
    if ! test -f /opt/opencode-cli || ! test -x /opt/opencode-cli ||
        ! echo 'bf3ddd8cf109662af4653847461b6e557dc3cf5b1595af72bfea8dbc837f9f6a  /opt/opencode-cli' | sha256sum --strict --quiet -c -; then
        echo 'Expected the Linux amd64 OpenCode 2.7.0 executable at /opt/opencode-cli.' >&2
        exit 78
    fi
    export OPENCHAMBER_LOCAL_OPENCODE_BINARY=/opt/opencode-cli
fi
# The command reads the password, the address and OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN
# itself. Only the older name of the password is known here alone.
if [ -z "${OPENCHAMBER_UI_PASSWORD:-}" ] && [ "${UI_PASSWORD+x}" = x ]; then
    export OPENCHAMBER_UI_PASSWORD="$UI_PASSWORD"
fi
unset UI_PASSWORD
export OPENCHAMBER_HOST="${OPENCHAMBER_HOST:-0.0.0.0}"
mkdir -p "$HOME/workspaces" "$HOME/.config/openchamber" "$HOME/.ssh"
mkdir -p "$NPM_CONFIG_PREFIX/bin"
chmod 700 "$HOME/.config/openchamber"
chmod 700 "$HOME/.ssh" 2>/dev/null || echo 'Cannot change SSH directory permissions.' >&2
if [ -f "$HOME/.ssh/id_ed25519" ]; then
    chmod 600 "$HOME/.ssh/id_ed25519" 2>/dev/null || echo 'Cannot change SSH key permissions.' >&2
elif [ ! -e "$HOME/.ssh/id_ed25519.pub" ]; then
    ssh-keygen -q -t ed25519 -N '' -f "$HOME/.ssh/id_ed25519" || echo 'Cannot generate SSH key.' >&2
fi
instance=$(node -p "require('node:crypto').randomUUID()")
printf '%s' "$instance" > /tmp/openchamber-instance
export OPENCHAMBER_LOCAL_CONTAINER_INSTANCE_ID="$instance"
export OPENCHAMBER_LOCAL_DIRECTORY="$HOME/workspaces"
# Through the command, so that `openchamber status` in the container finds it.
exec /opt/openchamber/bin/openchamber serve --foreground --port "${OPENCHAMBER_PORT:-3000}"
SH

# Commands of people's compose files and scripts: `docker exec … bun packages/web/build/bin/cli.js status`.
COPY <<'JS' /home/openchamber/packages/web/build/bin/cli.js
let child;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => child.kill(signal));
child = require('node:child_process').spawn('/opt/openchamber/bin/openchamber', process.argv.slice(2), { stdio: 'inherit' });
child.on('error', error => { console.error(error.message); process.exit(1); });
child.on('exit', code => process.exit(code ?? 1));
JS

ENV HOME=/home/openchamber LANG=C.UTF-8 NODE_ENV=production
ENV NPM_CONFIG_PREFIX=/home/openchamber/.npm-global
ENV PATH=${NPM_CONFIG_PREFIX}/bin:${PATH}
WORKDIR /home/openchamber
RUN groupmod -n openchamber "$(id -ng 1000)" \
    && usermod -d /home/openchamber -s /bin/bash -l openchamber "$(id -nu 1000)" \
    && mkdir -p .npm-global/bin .config/openchamber .config/opencode .local/share/opencode .local/state/opencode .ssh workspaces \
    && chmod 700 .config/openchamber .ssh && chown -R 1000:1000 /home/openchamber
USER 1000:1000
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=45s --retries=3 \
    CMD node -e 'const id = require("node:fs").readFileSync("/tmp/openchamber-instance", "utf8"); \
      const ask = path => fetch(`http://127.0.0.1:${process.env.OPENCHAMBER_PORT || 3000}${path}`, {signal: AbortSignal.timeout(5000)}).then(r => r.json()); \
      Promise.all([ask("/health"), ask("/api/system/info")]) \
        .then(([h, info]) => {if (!id || info.containerInstanceId !== id || h.runtime !== "web" || h.status !== "ok" || !h.isOpenCodeReady) process.exit(1)})'
ENTRYPOINT ["sh", "/usr/local/bin/start-blood"]
