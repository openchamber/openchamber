# Android local Linux runtime

Status: implementation in progress. The Android APK still uses its existing remote-server connection flow until the native runtime manager, rootfs installer, and server launcher are integrated.

## Target architecture

The Android app will support two local Linux execution backends over one runtime contract:

- **Root Chroot**: on a device where the user explicitly grants Root and the kernel/SELinux policy permits the required operations, launch a Linux userland through a private mount namespace and the kernel `chroot(2)` syscall. This is the preferred performance path.
- **PRoot**: on devices without Root, run the same supported userland through PRoot. It is a compatibility path, not a kernel-isolated container.

The first supported root filesystem is Ubuntu 24.04 LTS on `arm64-v8a`. The bootstrap archive is pinned to Ubuntu Base 24.04.5:
- URL: `https://cdimages.ubuntu.com/ubuntu-base/releases/24.04/release/ubuntu-base-24.04.5-base-arm64.tar.gz`
- SHA-256: `a91d5a93010193712d346d761372b7c9db6dfcf093893161c64ca107f05914f2`
- Installed at `filesDir/local-linux/ubuntu-24.04.5/chroot/rootfs`

Ubuntu 26.04 LTS is a later compatibility target, not a floating `latest` dependency.

The OpenChamber web server, OpenCode engine, Node/Bun runtime, Agent shell tools, Git, ripgrep, and PTY processes must run inside the same Linux userland. Starting the HTTP server alone is not a successful runtime milestone: an Agent tool call must execute a real command and return its output.

## Android storage mount contract

The phone's shared internal storage is a first-class mount, not an optional convenience:

| Android host path | Ubuntu path | Purpose |
| --- | --- | --- |
| `/storage/emulated/0` | `/storage/emulated/0` | Main phone shared storage |
| `/storage/emulated/0` | `/sdcard` | Conventional Android/Linux compatibility path |
| App-owned `filesDir/openchamber-workspace` | `/workspace` | Current project/workspace, kept separate from the whole phone storage |

The Root Chroot launcher must fail with a distinct diagnostic if shared storage is not present or its bind mount fails. It must not silently start a session where the user expects phone files to be visible but they are not.

The initial mount does not expose Android's entire `/data`, credential stores, or the host root filesystem. Removable volumes can be added later as explicit, separately named mounts. Android's own storage/FUSE and SELinux policies still apply; mounting a path does not itself grant the app permission to read its contents.

On Android 11+ the app must explicitly obtain `MANAGE_EXTERNAL_STORAGE` ("Allow access to manage all files") before provisioning the full phone-storage runtime. The native plugin checks `Environment.isExternalStorageManager()` and opens the app-specific Settings page only after a user action. Android 7–9 use the legacy read/write storage permission; Android 10 scoped storage currently reports a limited/unsupported full-tree mode. A mount existing is not treated as proof that the unprivileged Agent UID can read files. The app must show this permission state and the scope before starting the Agent. Google Play distribution must also meet the Play policy for all-files access.

## Root Chroot launch contract

The Root launcher is responsible for:

1. Requesting Root only after an explicit user action and reporting unavailable, denied, timed-out, and granted states separately.
2. Locating a usable BusyBox and checking the exact applets used by the scripts: `unshare`, `mount`, `umount`, `chroot`, `mkdir`, `rm`, `mv`, `chmod`, `tar`, `gzip`, `sha256sum`, and `ash`. A visible `su` binary alone is not sufficient.
3. Verifying the installed rootfs marker and preparing the workspace before entering the namespace.
4. Creating a private mount namespace so per-session bind mounts do not leak into Android's global mount table.
5. Mounting `/proc`, `/dev`, and `/sys` only as required by the supported toolchain; keeping the phone-storage and workspace mounts explicit.
6. Entering the Ubuntu rootfs with `chroot`, setting a deterministic Linux environment, and starting the requested process.
7. Owning process groups, PTY resize/input/output, cancellation, logs, and cleanup for the complete process tree.

Chroot supplies a Linux userland; it is not a security sandbox. It does not by itself provide PID/network namespaces, cgroups, seccomp policy, or protection from a privileged process escaping its filesystem view. The implementation must not describe it as Docker/LXC-equivalent isolation.

## Storage and lifecycle rules

- Root Chroot and PRoot use separate rootfs directories and separate readiness markers.
- A running session is pinned to the backend and workspace selected at session creation. Root authorization changes must not silently migrate or replay an existing command.
- Mounts are session-scoped in a private mount namespace and are released when the owning process tree exits.
- Shared phone storage and `/workspace` are separate mounts. The workspace must not be used as a substitute for the whole phone storage.
- Rootfs archives must be version-pinned, SHA-256 verified, path/link validated during extraction, and installed atomically from a temporary directory.
- The APK should contain the small bootstrap/runtime manager, not the full Ubuntu rootfs. Rootfs installation happens into app-managed storage with visible progress and free-space checks.
- The host workspace is created by the Android app at `filesDir/openchamber-workspace` before Root is invoked, so it remains app-owned and writable by the app. The Chroot sees it at `/workspace`; it must not be created as a root-owned child of the rootfs directory.

## Current implementation slices

The first code slice adds a pure Java Chroot command builder and unit tests for:

- private mount namespace setup before chroot;
- required shared-storage bind mounts at both `/storage/emulated/0` and `/sdcard`;
- the separate `/workspace` bind mount;
- absolute-path validation and nested shell quoting.

The second slice adds an Android Root capability probe:

- `inspectRoot()` only checks for a discoverable `su` executable; it never invokes `su` and never opens a Root authorization prompt.
- `requestRootCapabilities()` is the explicit authorization path. The UI must invoke it only after a user action.
- The probe checks the effective UID, discovers known Magisk / KernelSU / APatch and PATH BusyBox locations, validates required applets, executes a private mount namespace probe, and tests an actual bind mount plus unmount in a temporary directory.
- Result states distinguish missing `su`, Root denial, timeout, missing/incomplete BusyBox, unavailable mount namespaces, and bind-mount failure.
- A Capacitor plugin exposes these operations to the UI, with TypeScript schema validation at the boundary.

The third slice adds the pinned Ubuntu Base installer:
- Downloads the official ARM64 archive over HTTPS to a temporary cache file and enforces a 64 MiB cap.
- Verifies the pinned SHA-256 before invoking Root; an unverified archive is never extracted.
- Uses BusyBox `unshare -m --propagation private` and `tar -xzpf` to extract into `rootfs.installing`.
- Checks that `/bin/sh` exists, prepares mountpoints for `/proc`, `/dev`, `/sys`, `/storage/emulated/0`, `/sdcard`, and `/workspace`, then writes the readiness marker.
- Swaps the new rootfs into place only after extraction/validation; an existing rootfs is restored if the rename fails.
- Returns distinct ABI, free-space, download, checksum, Root, BusyBox, timeout, and extraction states.


The fourth slice adds an initial Chroot smoke check:
- It invokes the BusyBox-backed launcher inside the private mount namespace.
- It checks that the Ubuntu shell starts, the guest reports `aarch64`, and the guest can see `/storage/emulated/0`, `/sdcard`, and `/workspace`.
- It returns bounded output and distinct mount/Root/RootFS failure states instead of treating a successful `su` invocation as proof that Linux is usable.


The fifth slice adds runtime provisioning inside that Ubuntu RootFS:
- Pins Node `26.15.1` ARM64 and Bun `1.4.5` ARM64, verifies both SHA-256 hashes before extraction, and checks the resulting executable versions.
- Installs the published `@openchamber/web@2.11.0` package (the package already contains the built web server, OpenCode server bundle and CLI) instead of building the full monorepo on the phone.
- Installs the required Ubuntu system toolchain and native runtime libraries through apt, using DNS servers from Android's active `LinkProperties` rather than hard-coded public DNS.
- Runs npm installation and package lifecycle scripts through `setpriv --reuid <Android-app-uid> --regid <Android-app-gid> --groups <Android-app-supplementary-groups> --no-new-privs`. The supplementary groups are read from `/proc/self/status` in the Android app process, validated as non-root numeric IDs, and passed explicitly. This preserves only the storage/access groups already assigned to the app; the Agent is not given Android Root. Root is used for namespace/mount and OS-package setup, not for npm's third-party install scripts.
- Verifies the installed server entry, CLI and bundled OpenCode server, then loads `node-pty`, allocates a real 80×24 PTY and runs a short shell command before writing `/opt/openchamber/.openchamber-runtime-ready`. The readiness marker includes `runtime_revision=2` so environments installed before PTY verification are re-provisioned.
- Requires 1.5 GiB free storage and the actual Android shared-storage permission. The server and Agent still have not been started by this slice.

The sixth slice connects the local runtime to the mobile app:
- `LocalServerCredentialStore` creates a random local UI password in app-private no-backup storage. The password is not embedded in the `su` command line.
- `LocalServerCommandBuilder` mounts phone storage and `/workspace` in a private mount namespace, enters Ubuntu, then drops the server to the Android app UID/GID and its exact supplementary groups using `setpriv --no-new-privs`. It starts the Chroot tree in a dedicated BusyBox `setsid` process group so the server and Agent descendants can be stopped together.
- The generated `mobile-server.mjs` calls the same `startWebUiServer` entry used by the desktop service, binds only to `127.0.0.1:43821`, and supplies the random UI password. The normal mobile `/auth/session` flow then signs in and stores the issued client token.
- `LocalLinuxRuntimeService` owns the process from an Android `specialUse` foreground service, checks `GET /health`, tracks start/running/failure states, exposes a notification Stop action after the server is running, and terminates the dedicated Chroot process group on stop/service destruction. The launcher is started with BusyBox `setsid`, writes its PGID to app-private no-backup storage, and shutdown sends TERM followed by KILL from a background thread; the Android main thread does not wait for process cleanup.
- `prepareAndStartLocalUbuntuServer()` coordinates Root probe → storage permission → Ubuntu install → Chroot mount smoke test → Node/Bun/OpenChamber provisioning → local server start. It first starts the same `specialUse` foreground service in a setup/keep-alive mode, so long downloads and apt/npm work have a visible ongoing notification; on success the service transitions into the local server process, and on a paused/failed setup the foreground service is stopped. The first-run connection screen exposes the action and shows the current setup stage. If Android Settings is opened for all-files access, the user grants it and taps the action again to resume.
- The app does not offer PRoot fallback yet. On devices without Root, this local backend path reports Root unavailable; the existing remote-server connection option remains available.

Focused Java and Bun tests cover command construction, Root/BusyBox probe and installer result classification, supplementary-group handling, provisioning script contracts, local server command construction, setup-stage ordering, and TypeScript result parsing. These tests have been authored but **have not been executed** in a local Android/Gradle environment. No Android APK build, emulator run, or Root-device run has been completed. The native PTY dependency is now smoke-tested during provisioning, but the full OpenCode Agent tool loop (a real model request that invokes a shell/file tool and returns its result) has not yet been demonstrated on an Android device. Android `specialUse` foreground-service eligibility and the `MANAGE_EXTERNAL_STORAGE` Play policy also require release-channel review.

## Reference and licensing

Eta is a useful architectural reference for its Root/PRoot capability split, private mount namespace, chroot userland, storage/workspace mounts, and native PTY design: https://github.com/Mangi-11/Eta

Eta is GPL-3.0 while OpenChamber is MIT-licensed. Use the architecture and public Linux interfaces as reference, but do not copy or port Eta source files into OpenChamber without a deliberate license review. This implementation is being written independently.
