#!/usr/bin/env bash
set -Eeuo pipefail

ROOTFS_VERSION="24.04.5"
NODE_VERSION="26.15.1"
BUN_VERSION="1.4.5"
OPENCHAMBER_VERSION="2.11.0"
RUNTIME_REVISION="4"
UBUNTU_ARCHIVE="ubuntu-base-${ROOTFS_VERSION}-base-arm64.tar.gz"
UBUNTU_URL="https://cdimages.ubuntu.com/ubuntu-base/releases/24.04/release/${UBUNTU_ARCHIVE}"
UBUNTU_SHA256="a91d5a93010193712d346d761372b7c9db6dfcf093893161c64ca107f05914f2"
NODE_ARCHIVE="node-v${NODE_VERSION}-linux-arm64.tar.xz"
NODE_URL="https://nodejs.org/dist/v${NODE_VERSION}/${NODE_ARCHIVE}"
NODE_SHA256="47740c479c839dec174bfffccda8207540211c4d33031759fa168472f2fa6420"
BUN_ARCHIVE="bun-linux-aarch64.zip"
BUN_URL="https://github.com/oven-sh/bun/releases/download/bun-v${BUN_VERSION}/${BUN_ARCHIVE}"
BUN_SHA256="18656a3bf0ea5641f5796ae4213b75255579a70a0fded2f337933785568cdf84"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPOSITORY_ROOT="$(cd "${SCRIPT_DIR}/../../.." && pwd)"
WORK_ROOT="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/openchamber-offline-runtime"
DOWNLOADS="${WORK_ROOT}/downloads"
ROOTFS="${WORK_ROOT}/rootfs"
ASSET_DIR="${REPOSITORY_ROOT}/packages/mobile/android/app/src/main/assets/offline-runtime"
ARCHIVE_OUT="${ASSET_DIR}/openchamber-ubuntu-${ROOTFS_VERSION}-arm64.tar.gz"

fail() { echo "::error::$*" >&2; exit 1; }

[[ "$(uname -m)" == "aarch64" ]] || fail "Offline runtime must be built on a native ARM64 runner"
[[ "$(dpkg --print-architecture)" == "arm64" ]] || fail "Runner package architecture is not arm64"
for command in curl sha256sum tar unzip chroot mount umount setpriv bun; do
  command -v "${command}" >/dev/null 2>&1 || fail "Required build command is missing: ${command}"
done

rm -rf "${WORK_ROOT}" "${ASSET_DIR}"
mkdir -p "${DOWNLOADS}" "${ROOTFS}" "${ASSET_DIR}"


echo "Compiling the current branch health route for the offline server package"
HEALTH_ROUTE_OVERLAY="${WORK_ROOT}/health-route.js"
bun build "${REPOSITORY_ROOT}/packages/web/server/lib/server-frame/health-route.ts" \
  --target=node --format=esm --external zod --outfile="${HEALTH_ROUTE_OVERLAY}"
[[ -s "${HEALTH_ROUTE_OVERLAY}" ]] || fail "Could not compile the branch health route overlay"
grep -Fq 'X-OpenChamber-Runtime-Challenge' "${HEALTH_ROUTE_OVERLAY}" \
  || fail "Compiled health route does not include the local runtime challenge header"

download_verified() {
  local url="$1" output="$2" expected="$3"
  curl --fail --location --retry 4 --retry-all-errors --connect-timeout 20 \
    --output "${output}.part" "${url}"
  printf '%s  %s\n' "${expected}" "${output}.part" | sha256sum --check --status \
    || fail "SHA-256 verification failed for $(basename "${output}")"
  mv "${output}.part" "${output}"
}

echo "Downloading pinned Ubuntu Base, Node.js and Bun build inputs"
download_verified "${UBUNTU_URL}" "${DOWNLOADS}/${UBUNTU_ARCHIVE}" "${UBUNTU_SHA256}"
download_verified "${NODE_URL}" "${DOWNLOADS}/${NODE_ARCHIVE}" "${NODE_SHA256}"
download_verified "${BUN_URL}" "${DOWNLOADS}/${BUN_ARCHIVE}" "${BUN_SHA256}"

tar --extract --gzip --file "${DOWNLOADS}/${UBUNTU_ARCHIVE}" --directory "${ROOTFS}" --numeric-owner
[[ -x "${ROOTFS}/bin/sh" ]] || fail "Ubuntu Base archive did not produce /bin/sh"
mkdir -p "${ROOTFS}/proc" "${ROOTFS}/dev" "${ROOTFS}/sys" "${ROOTFS}/tmp" \
  "${ROOTFS}/etc/apt/sources.list.d" "${ROOTFS}/opt" \
  "${ROOTFS}/usr/local/bin" "${ROOTFS}/opt/openchamber" \
  "${ROOTFS}/home/openchamber" "${ROOTFS}/workspace" \
  "${ROOTFS}/storage/emulated/0" "${ROOTFS}/sdcard"
chmod 1777 "${ROOTFS}/tmp"
cp --dereference /etc/resolv.conf "${ROOTFS}/etc/resolv.conf"

mount --rbind /dev "${ROOTFS}/dev"
mount --make-rslave "${ROOTFS}/dev"
mount -t proc proc "${ROOTFS}/proc"
mount --rbind /sys "${ROOTFS}/sys"
mount --make-rslave "${ROOTFS}/sys"
cleanup_mounts() {
  set +e
  umount -R "${ROOTFS}/sys" 2>/dev/null
  umount "${ROOTFS}/proc" 2>/dev/null
  umount -R "${ROOTFS}/dev" 2>/dev/null
}
trap cleanup_mounts EXIT

tar --extract --xz --file "${DOWNLOADS}/${NODE_ARCHIVE}" --directory "${ROOTFS}/opt"
mv "${ROOTFS}/opt/node-v${NODE_VERSION}-linux-arm64" "${ROOTFS}/opt/node"
mkdir -p "${ROOTFS}/opt/bun-unpack" "${ROOTFS}/opt/bun"
unzip -q "${DOWNLOADS}/${BUN_ARCHIVE}" -d "${ROOTFS}/opt/bun-unpack"
if [[ -f "${ROOTFS}/opt/bun-unpack/bun" ]]; then
  mv "${ROOTFS}/opt/bun-unpack/bun" "${ROOTFS}/opt/bun/bun"
elif [[ -f "${ROOTFS}/opt/bun-unpack/bun-linux-aarch64/bun" ]]; then
  mv "${ROOTFS}/opt/bun-unpack/bun-linux-aarch64/bun" "${ROOTFS}/opt/bun/bun"
else
  fail "Bun archive did not contain the expected ARM64 binary"
fi
rm -rf "${ROOTFS}/opt/bun-unpack"
chmod 0755 "${ROOTFS}/opt/node/bin/node" "${ROOTFS}/opt/bun/bun"
ln -sfn /opt/node/bin/node "${ROOTFS}/usr/local/bin/node"
ln -sfn /opt/node/bin/npm "${ROOTFS}/usr/local/bin/npm"
ln -sfn /opt/node/bin/npx "${ROOTFS}/usr/local/bin/npx"
ln -sfn /opt/bun/bun "${ROOTFS}/usr/local/bin/bun"

cat > "${ROOTFS}/etc/apt/sources.list.d/openchamber.sources" <<'SOURCES'
Types: deb
URIs: http://ports.ubuntu.com/ubuntu-ports/
Suites: noble noble-updates noble-backports
Components: main
Architectures: arm64
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg

Types: deb
URIs: http://ports.ubuntu.com/ubuntu-ports/
Suites: noble-security
Components: main
Architectures: arm64
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg
SOURCES

echo "Installing Ubuntu runtime packages inside the ARM64 rootfs"
chroot "${ROOTFS}" /bin/sh -eu <<'CHROOT'
export DEBIAN_FRONTEND=noninteractive
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
printf '#!/bin/sh\nexit 101\n' > /usr/sbin/policy-rc.d
chmod 0755 /usr/sbin/policy-rc.d
apt-get -o Acquire::Retries=3 -o Acquire::Languages=none update
apt-get install -y --no-install-recommends --no-install-suggests \
  bash ca-certificates curl git less libatomic1 libstdc++6 libgcc-s1 \
  openssh-client xz-utils unzip util-linux passwd build-essential python3
apt-get clean
rm -f /usr/sbin/policy-rc.d
rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/* /var/tmp/* /tmp/*
if ! getent group 10000 >/dev/null 2>&1; then groupadd --gid 10000 openchamber; fi
if ! id openchamber >/dev/null 2>&1; then
  useradd --uid 10000 --gid 10000 --home-dir /home/openchamber \
    --create-home --shell /bin/bash openchamber
fi
mkdir -p /opt/openchamber /home/openchamber/.npm-cache \
  /home/openchamber/.openchamber /workspace
chown -R 10000:10000 /opt/openchamber /home/openchamber
chmod 0755 /opt/node /opt/node/bin /opt/bun /opt/openchamber
CHROOT

cat > "${ROOTFS}/opt/openchamber/package.json" <<'PACKAGE'
{"private":true,"type":"module","allowScripts":{"node-pty@1.2.0-beta.19":true,"@parcel/watcher@2.5.1":true}}
PACKAGE
cat > "${ROOTFS}/opt/openchamber/.npmrc" <<'NPMRC'
strict-allow-scripts=true
NPMRC
chown 10000:10000 "${ROOTFS}/opt/openchamber/package.json" "${ROOTFS}/opt/openchamber/.npmrc"

echo "Installing pinned OpenChamber server and production dependencies"
chroot "${ROOTFS}" /usr/bin/setpriv --reuid 10000 --regid 10000 --clear-groups --no-new-privs \
  /usr/bin/env -i HOME=/home/openchamber USER=openchamber LOGNAME=openchamber \
  SHELL=/bin/bash TERM=dumb LANG=C.UTF-8 LC_ALL=C.UTF-8 \
  NPM_CONFIG_CACHE=/home/openchamber/.npm-cache \
  PATH=/opt/node/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
  /bin/bash -lc "cd /opt/openchamber && npm install --omit=dev --no-audit --no-fund --prefer-offline --foreground-scripts @openchamber/web@${OPENCHAMBER_VERSION}"


echo "Overlaying the current branch health route over the pinned npm package"
HEALTH_ROUTE_TARGET="${ROOTFS}/opt/openchamber/node_modules/@openchamber/web/build/server/lib/server-frame/health-route.js"
[[ -f "${HEALTH_ROUTE_TARGET}" ]] || fail "Pinned OpenChamber package has no expected server health route"
cp "${HEALTH_ROUTE_OVERLAY}" "${HEALTH_ROUTE_TARGET}"
chown 10000:10000 "${HEALTH_ROUTE_TARGET}"
grep -Fq 'X-OpenChamber-Runtime-Challenge' "${HEALTH_ROUTE_TARGET}" \
  || fail "Offline server package did not receive the branch health route"

cat > "${ROOTFS}/opt/openchamber/verify-health-route.mjs" <<'VERIFY'
import { createServer } from 'node:http';
import { registerHealthRoute } from './node_modules/@openchamber/web/build/server/lib/server-frame/health-route.js';

const challenge = 'a'.repeat(64);
process.env.OPENCHAMBER_HEALTH_CHALLENGE = challenge;
let healthHandler;
registerHealthRoute({
  app: { get(path, handler) {
    if (path !== '/health') throw new Error('Unexpected route: ' + path);
    healthHandler = handler;
  } },
  getHealthSnapshot: () => ({}),
  resolveServerId: async () => null,
  openchamberVersion: 'offline-build-test',
  runtimeName: 'mobile',
  isLocalPeer: () => true,
});
if (typeof healthHandler !== 'function') throw new Error('Health route was not registered');

const server = createServer((request, response) => {
  response.json = (value) => {
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(value));
  };
  void Promise.resolve(healthHandler(request, response)).catch((error) => {
    response.statusCode = 500;
    response.end(error instanceof Error ? error.message : String(error));
  });
});
await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
try {
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Health test server did not bind a TCP port');
  const result = await fetch('http://127.0.0.1:' + address.port + '/health', {
    signal: AbortSignal.timeout(3000),
  });
  await result.text();
  if (result.status !== 200) throw new Error('Health route returned HTTP ' + result.status);
  if (result.headers.get('X-OpenChamber-Runtime-Challenge') !== challenge) {
    throw new Error('Health route did not return the per-launch challenge header');
  }
  console.log('OPENCHAMBER_HEALTH_CHALLENGE_OK');
} finally {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
VERIFY
chown 10000:10000 "${ROOTFS}/opt/openchamber/verify-health-route.mjs"
chroot "${ROOTFS}" /usr/bin/setpriv --reuid 10000 --regid 10000 --clear-groups --no-new-privs \
  /usr/bin/env -i HOME=/home/openchamber USER=openchamber \
  PATH=/opt/node/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
  /opt/node/bin/node /opt/openchamber/verify-health-route.mjs
rm -f "${ROOTFS}/opt/openchamber/verify-health-route.mjs"

echo "Removing build-only toolchain after native modules have been built"
chroot "${ROOTFS}" /bin/sh -eu -c '
  export DEBIAN_FRONTEND=noninteractive
  apt-get purge -y build-essential python3
  apt-get autoremove -y --purge
  apt-get clean
  rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/*
'

cat > "${ROOTFS}/opt/openchamber/mobile-server.mjs" <<'SERVER'
console.error('OPENCHAMBER_SERVER_STAGE:node_entry');
const port = Number(process.env.OPENCHAMBER_PORT || '43821');
const password = process.env.OPENCHAMBER_UI_PASSWORD;
delete process.env.OPENCHAMBER_UI_PASSWORD;
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid local server port');
if (!password) throw new Error('Missing local UI password');
process.chdir('/workspace');
const { startWebUiServer } = await import('@openchamber/web/server/index.js');
console.error('OPENCHAMBER_SERVER_STAGE:module_loaded');
const handle = await startWebUiServer({
  port,
  host: '127.0.0.1',
  uiPassword: password,
  attachSignals: false,
  exitOnShutdown: false,
});
console.error('OPENCHAMBER_SERVER_STAGE:server_started');
let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  try { await handle.stop({ exitProcess: false }); } finally { process.exit(0); }
};
process.once('SIGTERM', () => { void stop(); });
process.once('SIGINT', () => { void stop(); });
console.log('OPENCHAMBER_LOCAL_SERVER_READY');
SERVER
chown 10000:10000 "${ROOTFS}/opt/openchamber/mobile-server.mjs"
chmod 0644 "${ROOTFS}/opt/openchamber/mobile-server.mjs"
chmod -R a+rX "${ROOTFS}/opt/openchamber"

echo "Verifying Node, Bun, module resolution and native PTY"
chroot "${ROOTFS}" /usr/bin/env -i HOME=/home/openchamber USER=openchamber \
  PATH=/opt/node/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
  /opt/node/bin/node --version | grep -Fx "v${NODE_VERSION}"
chroot "${ROOTFS}" /usr/bin/env -i HOME=/home/openchamber USER=openchamber \
  PATH=/opt/node/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
  /opt/bun/bun --version | grep -Fx "${BUN_VERSION}"
chroot "${ROOTFS}" /usr/bin/setpriv --reuid 10000 --regid 10000 --clear-groups --no-new-privs \
  /usr/bin/env -i HOME=/home/openchamber USER=openchamber \
  PATH=/opt/node/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
  /bin/bash -lc 'cd /opt/openchamber && node --input-type=module -e '"'"'import { existsSync } from "node:fs"; for (const specifier of ["@openchamber/web/server/index.js", "@openchamber/web/server/lib/opencode/bundled-opencode-server.js"]) { const resolved = import.meta.resolve(specifier); if (!resolved.startsWith("file://") || !existsSync(new URL(resolved))) throw new Error("Unresolvable module: " + specifier); }'"'"''
chroot "${ROOTFS}" /usr/bin/setpriv --reuid 10000 --regid 10000 --clear-groups --no-new-privs \
  /usr/bin/env -i HOME=/home/openchamber USER=openchamber \
  PATH=/opt/node/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
  /bin/bash -lc 'cd /opt/openchamber && node -e '"'"'const pty=require("node-pty"); const child=pty.spawn("/bin/sh",["-lc","printf OPENCHAMBER_PTY_OK"],{name:"xterm-256color",cols:80,rows:24,cwd:"/workspace",env:process.env}); let output=""; let done=false; const timer=setTimeout(()=>{if(!done){child.kill();process.exit(1)}},10000); timer.unref(); child.onData(value=>output+=value); child.onExit(({exitCode})=>{done=true;clearTimeout(timer);if(exitCode!==0||!output.includes("OPENCHAMBER_PTY_OK"))process.exit(1)});'"'"''

cat > "${ROOTFS}/.openchamber-rootfs-ready" <<MARKER
version=${ROOTFS_VERSION}
distribution=ubuntu
sha256=${UBUNTU_SHA256}
runtime_revision=${RUNTIME_REVISION}
offline_bundle=1
MARKER
cat > "${ROOTFS}/opt/openchamber/.openchamber-runtime-ready" <<MARKER
node=${NODE_VERSION}
bun=${BUN_VERSION}
openchamber=${OPENCHAMBER_VERSION}
runtime_revision=${RUNTIME_REVISION}
offline_bundle=1
MARKER
chmod 0644 "${ROOTFS}/.openchamber-rootfs-ready" \
  "${ROOTFS}/opt/openchamber/.openchamber-runtime-ready"

rm -f "${ROOTFS}/etc/resolv.conf"
printf '%s\n' '# OpenChamber writes the active Android DNS servers before starting the local server.' > "${ROOTFS}/etc/resolv.conf"
rm -rf "${ROOTFS}/var/lib/apt/lists/"* "${ROOTFS}/var/cache/apt/archives/"* \
  "${ROOTFS}/home/openchamber/.npm-cache/"* "${ROOTFS}/root/.cache/"* \
  "${ROOTFS}/tmp/"* "${ROOTFS}/var/tmp/"*

cleanup_mounts
trap - EXIT

expanded_size_bytes="$(du -sb "${ROOTFS}" | awk '{print $1}')"
[[ "${expanded_size_bytes}" =~ ^[0-9]+$ ]] || fail "Could not determine expanded RootFS size"
tar --create --gzip --file "${ARCHIVE_OUT}.part" --directory "${ROOTFS}" \
  --numeric-owner --xattrs --acls .
mv "${ARCHIVE_OUT}.part" "${ARCHIVE_OUT}"
chmod 0644 "${ARCHIVE_OUT}"

archive_size_bytes="$(stat --format='%s' "${ARCHIVE_OUT}")"
archive_sha256="$(sha256sum "${ARCHIVE_OUT}" | awk '{print $1}')"
cat > "${ASSET_DIR}/runtime-manifest.properties" <<MANIFEST
schema_version=1
ubuntu_version=${ROOTFS_VERSION}
node_version=${NODE_VERSION}
bun_version=${BUN_VERSION}
openchamber_version=${OPENCHAMBER_VERSION}
runtime_revision=${RUNTIME_REVISION}
health_route_overlay=1
archive_sha256=${archive_sha256}
archive_size_bytes=${archive_size_bytes}
expanded_size_bytes=${expanded_size_bytes}
upstream_ubuntu_sha256=${UBUNTU_SHA256}
MANIFEST
chmod 0644 "${ASSET_DIR}/runtime-manifest.properties"

echo "Offline runtime bundle generated:"
echo "  archive_size_bytes=${archive_size_bytes}"
echo "  expanded_size_bytes=${expanded_size_bytes}"
echo "  archive_sha256=${archive_sha256}"
echo "  asset=${ARCHIVE_OUT}"
